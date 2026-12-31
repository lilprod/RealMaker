/** Toutes les opérations offertes au rendu, sans Electron : le système est passé en paramètre. */
import { basename } from "node:path";
import { AppError, type MediaAsset } from "@realmaker/contracts";
import type { CHANNELS, MediaRef } from "../ipc.ts";
import { createMediaRegistry, EXTENSIONS } from "./media.ts";
import { type ChooseOutput, createOutputs } from "./outputs.ts";
import { createProjectStore } from "./projects.ts";

export type System = {
  dataDirectory: string;
  /** Lu à chaque usage. */
  projectDirectory: () => string;
  chooseMedia(extensions: string[]): Promise<string[]>;
  chooseOutput: ChooseOutput;
  showFile(path: string): void;
  preventSleep(): number;
  allowSleep(id: number): void;
};

/** `fillInput` a besoin de la fenêtre : il est traité à part. */
export type Handlers = Record<Exclude<keyof typeof CHANNELS, "fillInput">, (...args: unknown[]) => Promise<unknown>>;

export function createService(system: System) {
  const media = createMediaRegistry(system.dataDirectory);
  const projects = createProjectStore(system.projectDirectory);
  const outputs = createOutputs(system.chooseOutput, system.showFile);
  const awake = new Set<number>();

  const handlers: Handlers = {
    async pickMedia(kinds) {
      if (!Array.isArray(kinds)) throw new AppError("INTERNAL", "Types refusés");
      const extensions = kinds.flatMap((kind) => EXTENSIONS[kind as MediaAsset["kind"]] ?? []);
      const refs: MediaRef[] = [];
      for (const path of await system.chooseMedia(extensions))
        refs.push({ storageKey: await media.register(path), name: basename(path) });
      return refs;
    },
    registerPath: (path) => media.register(path),
    createMedia: (name) => media.create(name),
    appendMedia: (id, data) => media.append(id, data),
    commitMedia: (id) => media.commit(id),
    cancelMedia: (id) => media.cancel(id),
    outputCreate: (name, mimeType) => outputs.create(name, mimeType),
    outputWrite: (id, position, data) => outputs.write(id, position, data),
    outputClose: (id) => outputs.close(id),
    outputReveal: (id) => outputs.reveal(id),
    outputDiscard: (id) => outputs.discard(id),
    async awakeStart() {
      const id = system.preventSleep();
      awake.add(id);
      return id;
    },
    async awakeStop(id) {
      if (typeof id === "number" && awake.delete(id)) system.allowSleep(id);
    },
    projectList: () => projects.list(),
    projectLoad: (id) => projects.load(id),
    projectSave: (json) => projects.save(json),
    projectRemove: (id) => projects.remove(id),
  };

  return {
    handlers,
    mediaPath: media.path,
    /** Termine les écritures en cours et retire ce qui est resté inachevé. */
    async dispose() {
      for (const id of awake) system.allowSleep(id);
      awake.clear();
      await outputs.dispose();
      await media.dispose();
      await projects.idle();
    },
    /** La page a disparu : ses exports et copies inachevés n'ont plus d'auteur. */
    async release() {
      for (const id of awake) system.allowSleep(id);
      awake.clear();
      await outputs.dispose();
    },
  };
}
export type Service = ReturnType<typeof createService>;
