import { AppError, type Command, type EditorStore, type Project } from "@realmaker/contracts";
import { applyCommand } from "./apply.ts";
import { loadProject, validationErrors } from "./load.ts";

export type EditorStoreOptions = {
  /** Étapes d'annulation conservées ; les plus anciennes sont oubliées. */
  historyLimit?: number;
  now?: () => Date;
};

/** S'arrête aux parties déjà gelées, partagées avec la version précédente : coût limité à ce qui change. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** Compare des données JSON. Les parties partagées sont égales d'office. */
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameData(a[key as never], b[key as never]))
  );
}

/** Lève INVALID_PROJECT si le projet de départ est invalide. */
export function createEditorStore(initial: Project, options: EditorStoreOptions = {}): EditorStore {
  const { historyLimit = 1000, now = () => new Date() } = options;
  const past: Project[] = [];
  const future: Project[] = [];
  const subscriptions = new Set<{ listener: (project: Project) => void }>();
  // loadProject renvoie une copie : personne d'autre ne peut modifier l'état.
  let project = deepFreeze(loadProject(initial));
  /** Étape d'historique encore ouverte à la fusion. */
  let openMergeKey: string | undefined;

  function publish(next: Project): void {
    project = next;
    for (const { listener } of [...subscriptions]) {
      try {
        listener(project);
      } catch (error) {
        // La modification a réussi : l'erreur d'un abonné ne doit ni la faire passer pour refusée,
        // ni priver les autres abonnés. Elle est signalée comme erreur non interceptée.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  function compute(command: Command): Project {
    try {
      // Copie : l'appelant peut réutiliser ses objets sans altérer l'historique.
      return applyCommand(project, structuredClone(command));
    } catch (error) {
      if (error instanceof AppError) throw error;
      // Commande mal formée. Cause omise : elle pourrait citer le contenu du projet.
      throw new AppError("INVALID_COMMAND", "Commande mal formée");
    }
  }

  return {
    getProject: () => project,
    dispatch(command, { mergeKey } = {}) {
      const next = compute(command);
      const merging = mergeKey !== undefined && mergeKey === openMergeKey;
      if (sameData(next, project)) {
        if (!merging) openMergeKey = undefined;
        return;
      }
      const stamped = { ...next, updatedAt: now().toISOString() };
      const errors = validationErrors(stamped);
      if (errors) throw new AppError("INVALID_COMMAND", errors);

      if (!merging) past.push(project);
      if (past.length > historyLimit) past.shift();
      future.length = 0;
      openMergeKey = mergeKey;
      publish(deepFreeze(stamped));
    },
    undo() {
      const previous = past.pop();
      if (!previous) return;
      future.push(project);
      openMergeKey = undefined;
      publish(previous);
    },
    redo() {
      const next = future.pop();
      if (!next) return;
      past.push(project);
      openMergeKey = undefined;
      publish(next);
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    subscribe(listener) {
      const subscription = { listener };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },
  };
}
