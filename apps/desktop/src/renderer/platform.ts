/** `PlatformAdapter` de l'ordinateur : médias lus à leur emplacement, projets en fichiers. */
import type { PlatformAdapter } from "@realmaker/contracts";
import { parseProject, serializeProject } from "@realmaker/core";
import type { DesktopBridge } from "../ipc.ts";

const CHUNK_BYTES = 4 * 1024 * 1024;

export function createDesktopPlatform(bridge: DesktopBridge): PlatformAdapter {
  return {
    kind: "desktop",

    async pickMedia(accept) {
      const refs = await bridge.pickMedia(accept);
      return Promise.all(refs.map(async (ref) => ({ ...ref, file: await bridge.openMedia(ref.storageKey) })));
    },

    openMedia: (storageKey) => bridge.openMedia(storageKey),

    async storeMedia(name, data) {
      // Un fichier déposé garde son emplacement : rien n'est copié.
      const known = data instanceof File ? await bridge.registerFile(data) : null;
      if (known) return known;
      const id = await bridge.createMedia(name);
      try {
        for (let at = 0; at < data.size; at += CHUNK_BYTES)
          await bridge.appendMedia(id, new Uint8Array(await data.slice(at, at + CHUNK_BYTES).arrayBuffer()));
        return await bridge.commitMedia(id);
      } catch (error) {
        await bridge.cancelMedia(id).catch(() => {});
        throw error;
      }
    },

    async createOutput(suggestedName, mimeType) {
      const id = await bridge.outputCreate(suggestedName, mimeType);
      if (!id) return null;
      return {
        stream: new WritableStream<{ position: number; data: Uint8Array }>({
          write: ({ position, data }) => bridge.outputWrite(id, position, data),
          close: () => bridge.outputClose(id),
          abort: () => bridge.outputDiscard(id),
        }),
        reveal: () => bridge.outputReveal(id),
        discard: () => bridge.outputDiscard(id),
      };
    },

    async keepAwake() {
      const id = await bridge.awakeStart();
      return () => void bridge.awakeStop(id).catch(() => {});
    },

    projects: {
      list: () => bridge.projectList(),
      load: async (id) => parseProject(await bridge.projectLoad(id)),
      // `serializeProject` refuse d'envoyer un projet invalide ; le processus principal le vérifie aussi.
      save: async (project) => bridge.projectSave(serializeProject(project)),
      remove: (id) => bridge.projectRemove(id),
    },
  };
}
