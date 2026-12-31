/**
 * Ce qui passe entre le rendu et le processus principal. Le rendu ne reçoit et n'envoie jamais de chemin, à une
 * exception près : celui d'un fichier déposé, que seul le preload peut lire (`webUtils.getPathForFile`).
 */
import type { AppErrorCode, MediaAsset } from "@realmaker/contracts";

export const CHANNELS = {
  pickMedia: "media:pick",
  registerPath: "media:register",
  createMedia: "media:create",
  appendMedia: "media:append",
  commitMedia: "media:commit",
  cancelMedia: "media:cancel",
  fillInput: "media:fill",
  outputCreate: "output:create",
  outputWrite: "output:write",
  outputClose: "output:close",
  outputReveal: "output:reveal",
  outputDiscard: "output:discard",
  awakeStart: "awake:start",
  awakeStop: "awake:stop",
  projectList: "project:list",
  projectLoad: "project:load",
  projectSave: "project:save",
  projectRemove: "project:remove",
} as const;

/** Les erreurs perdent leur nature en traversant : elles voyagent comme des données. Jamais de chemin dedans. */
export type Result<T> = { ok: true; value: T } | { ok: false; code: AppErrorCode };

export type MediaRef = { storageKey: string; name: string };
export type ProjectSummary = { id: string; name: string; updatedAt: string };

type Operations = {
  pickMedia(kinds: MediaAsset["kind"][]): MediaRef[];
  createMedia(name: string): string;
  appendMedia(id: string, data: Uint8Array): void;
  commitMedia(id: string): string;
  cancelMedia(id: string): void;
  outputCreate(suggestedName: string, mimeType: string): string | null;
  outputWrite(id: string, position: number, data: Uint8Array): void;
  outputClose(id: string): void;
  outputReveal(id: string): void;
  outputDiscard(id: string): void;
  awakeStart(): number;
  awakeStop(id: number): void;
  projectList(): ProjectSummary[];
  projectLoad(id: string): string;
  projectSave(json: string): void;
  projectRemove(id: string): void;
};

type Wrapped<Wrap> = {
  [K in keyof Operations]: (...args: Parameters<Operations[K]>) => Promise<Wrap & ReturnType<Operations[K]>>;
};

/** Vu par l'adaptateur du rendu : valeurs directes, erreurs levées. */
export type DesktopBridge = Wrapped<unknown> & {
  /** null si le contenu ne vient pas d'un fichier du disque. */
  registerFile(file: File): Promise<string | null>;
  /** Fichier lu à la demande sur le disque, jamais chargé entier. */
  openMedia(storageKey: string): Promise<Blob>;
};

/** Exposé par le preload sous `window.realmaker`. */
export type PreloadApi = {
  [K in keyof Operations]: (...args: Parameters<Operations[K]>) => Promise<Result<ReturnType<Operations[K]>>>;
} & {
  registerFile(file: File): Promise<Result<string | null>>;
  /** Remplit le champ de fichier marqué `data-rm-bridge="token"` avec le média demandé. */
  fillInput(token: string, storageKey: string): Promise<Result<void>>;
};
