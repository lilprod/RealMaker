/** Ce que fait le worker : composer les images de l'aperçu, sonder les encodeurs, exporter. */
import type { ExportSettings, PcmChunk, Project } from "@realmaker/contracts";
import { aborted } from "../errors.ts";
import { probeSettings } from "../export/probe.ts";
import { type OutputChunk, runExport } from "../export/run.ts";
import { SceneRenderer } from "../render/scene.ts";
import { type Connection, connect, type Endpoint, transfer } from "./rpc.ts";

/** Offert par le worker. */
export type HostApi = {
  setProject(project: Project): void;
  render(timeUs: number): Promise<{ image: ImageBitmap }>;
  probe(candidate: { settings: ExportSettings; fps: number }): Promise<boolean>;
  export(job: { project: Project; settings: ExportSettings }): Promise<void>;
  abort(_: null): void;
};

/** Offert au worker par le fil principal, seul à connaître la plateforme et le module audio. */
export type ClientApi = {
  openMedia(storageKey: string): Promise<Blob>;
  nextAudio(_: null): Promise<PcmChunk | null>;
  write(chunk: OutputChunk): Promise<void>;
  progress(value: number): void;
};

/** Renvoie la fonction de fermeture, inutile dans un worker : l'arrêter libère tout. */
export function serve(endpoint: Endpoint): () => void {
  let scene: SceneRenderer | null = null;
  const abort = new AbortController();
  const openMedia = (storageKey: string): Promise<Blob> => client.call("openMedia", storageKey);

  const client: Connection<ClientApi> = connect<ClientApi, HostApi>(endpoint, {
    setProject(project) {
      if (scene) scene.setProject(project);
      else scene = new SceneRenderer(project, openMedia);
    },
    async render(timeUs) {
      if (!scene) throw aborted();
      await scene.render(timeUs);
      const image = scene.canvas.transferToImageBitmap();
      return transfer({ image }, [image]);
    },
    probe: ({ settings, fps }) => probeSettings(settings, fps),
    export: ({ project, settings }) =>
      runExport(project, settings, {
        openMedia,
        nextAudio: () => client.call("nextAudio", null),
        write: ({ position, data }) => {
          // Copie : mediabunny peut réutiliser son tampon, qui ne doit donc pas être cédé.
          const copy = data.slice();
          return client.call("write", transfer({ position, data: copy }, [copy.buffer]));
        },
        onProgress: (value) => void client.call("progress", value).catch(() => {}),
        signal: abort.signal,
      }),
    abort: () => abort.abort(),
  });
  return () => {
    abort.abort();
    scene?.dispose();
    scene = null;
    client.close();
  };
}
