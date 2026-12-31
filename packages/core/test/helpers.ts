import {
  AppError,
  type AppErrorCode,
  type Clip,
  type Command,
  type EditorStore,
  type Project,
  type Track,
} from "@realmaker/contracts";
import { emptyProject, syntheticAssets } from "@realmaker/fixtures";
import { expect } from "vitest";
import { createEditorStore } from "../src/index.ts";

export const S = 1_000_000;

export const projectWith = (...tracks: Track[]): Project => ({ ...emptyProject(), media: syntheticAssets(), tracks });
export const storeWith = (...tracks: Track[]) => createEditorStore(projectWith(...tracks));

export function clipOf(store: EditorStore, id: string): Clip {
  for (const track of store.getProject().tracks) for (const clip of track.clips) if (clip.id === id) return clip;
  throw new Error(`Clip absent : ${id}`);
}
export const ids = (store: EditorStore, track = 0) => store.getProject().tracks[track]?.clips.map((c) => c.id);

export function codeOf(action: () => unknown): AppErrorCode | null {
  try {
    action();
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

/** La commande est refusée et rien n'a bougé. */
export function expectRefused(store: EditorStore, command: Command): void {
  const before = store.getProject();
  const couldUndo = store.canUndo();
  expect(codeOf(() => store.dispatch(command))).toBe("INVALID_COMMAND");
  expect(store.getProject()).toBe(before);
  expect(store.canUndo()).toBe(couldUndo);
}
