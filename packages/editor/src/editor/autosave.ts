/**
 * Sauvegarde automatique simple : au plus `delayMs` après la première modification non enregistrée.
 * Le délai n'est pas relancé par les modifications suivantes, pour qu'un long geste soit tout de même
 * enregistré. Les écritures se suivent, jamais en parallèle.
 */
import type { Project } from "@realmaker/contracts";

export type SaveStatus = "saved" | "saving" | "error";

export function createAutosave(
  save: (project: Project) => Promise<void>,
  onStatus: (status: SaveStatus, error?: unknown) => void,
  delayMs = 1000,
) {
  let pending: Project | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<boolean> = Promise.resolve(true);

  const write = async () => {
    const project = pending;
    if (!project) return true;
    pending = undefined;
    try {
      await save(project);
      if (!pending) onStatus("saved");
      return true;
    } catch (error) {
      // Gardé pour le prochain essai, sauf si une version plus récente attend déjà.
      pending ??= project;
      onStatus("error", error);
      return false;
    }
  };
  /** Enregistre sans attendre. Faux si l'écriture a échoué. */
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    chain = chain.then(write);
    return chain;
  };
  return {
    flush,
    schedule(project: Project) {
      pending = project;
      onStatus("saving");
      timer ??= setTimeout(() => void flush(), delayMs);
    },
  };
}
