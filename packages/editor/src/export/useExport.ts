/**
 * Déroulement d'un export. L'état vit dans l'éditeur, pas dans le dialogue : fermer celui-ci ne
 * l'interrompt pas. Seul le bouton « Annuler » le fait.
 */
import type { AppErrorCode, EditorStore, Services } from "@realmaker/contracts";
import { useEffect, useRef, useState } from "react";
import { errorCode } from "../i18n/index.tsx";
import { projectDurationUs } from "../timeline/ops.ts";
import { type Preset, type PresetId, presets } from "./presets.ts";

export type ExportState =
  | { phase: "loading" }
  | { phase: "empty" }
  | { phase: "ready"; presets: Preset[] }
  | { phase: "running"; presets: Preset[]; progress: number }
  | { phase: "done"; reveal: () => Promise<void> }
  | { phase: "error"; code: AppErrorCode };

/** Nom proposé : celui du projet, sans les caractères refusés par les systèmes de fichiers. */
const fileName = (name: string, extension: string) => `${name.replace(/[\\/:*?"<>|]+/g, "-").trim()}.${extension}`;

export function useExport(services: Services, store: EditorStore) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ExportState>({ phase: "loading" });
  const [chosen, choose] = useState<PresetId>("social");
  const running = useRef<AbortController | null>(null);
  const starting = useRef(false);
  const request = useRef(0);

  useEffect(() => () => running.current?.abort(), []);

  const load = async () => {
    const id = ++request.current;
    const project = store.getProject();
    if (projectDurationUs(project) === 0) return setState({ phase: "empty" });
    setState({ phase: "loading" });
    try {
      const list = presets(await services.exporter.supported(project));
      if (id !== request.current) return;
      setState(list.length ? { phase: "ready", presets: list } : { phase: "error", code: "CODEC_UNAVAILABLE" });
    } catch (error) {
      if (id === request.current) setState({ phase: "error", code: errorCode(error) });
    }
  };

  const start = async () => {
    if (state.phase !== "ready" || starting.current) return;
    const preset = state.presets.find((p) => p.id === chosen) ?? state.presets[0];
    if (!preset) return;
    const { settings } = preset;
    const project = store.getProject();
    starting.current = true;
    let release: (() => void) | undefined;
    let output: Awaited<ReturnType<Services["platform"]["createOutput"]>> = null;
    try {
      // Appelé sans attente préalable : le navigateur exige le geste de l'utilisateur.
      output = await services.platform.createOutput(
        fileName(project.name, settings.container),
        `video/${settings.container}`,
      );
      if (!output) return;
      const controller = new AbortController();
      running.current = controller;
      setState({ phase: "running", presets: state.presets, progress: 0 });
      // Sans maintien en éveil, l'export reste possible.
      release = await services.platform.keepAwake().catch(() => undefined);
      await services.exporter.export(project, settings, output.stream, {
        signal: controller.signal,
        onProgress: (progress) =>
          setState((previous) =>
            previous.phase === "running" && Math.floor(progress * 100) > Math.floor(previous.progress * 100)
              ? { ...previous, progress }
              : previous,
          ),
      });
      setState({ phase: "done", reveal: output.reveal });
      setOpen(true);
    } catch (error) {
      await output?.discard().catch(() => {});
      const code = errorCode(error);
      if (code === "ABORTED") setState({ phase: "ready", presets: state.presets });
      else {
        setState({ phase: "error", code });
        setOpen(true);
      }
    } finally {
      starting.current = false;
      running.current = null;
      release?.();
    }
  };

  return {
    open,
    state,
    chosen,
    choose,
    start,
    show() {
      setOpen(true);
      if (!running.current) void load();
    },
    hide: () => setOpen(false),
    cancel: () => running.current?.abort(),
    retry: () => void load(),
  };
}

export type ExportJob = ReturnType<typeof useExport>;
