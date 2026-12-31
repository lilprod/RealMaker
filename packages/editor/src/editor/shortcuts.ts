/** Raccourcis de DESIGN §4. Inactifs pendant la saisie, dans un menu ou un dialogue. */
import { useEffect, useRef } from "react";
import { SECOND_US } from "../timeline/ops.ts";

export type ShortcutActions = {
  toggle: () => void;
  play: () => void;
  pause: () => void;
  split: () => void;
  remove: () => void;
  undo: () => void;
  redo: () => void;
  deselect: () => void;
  /** Images ou microsecondes relatives à la position actuelle. */
  stepFrames: (frames: number) => void;
  seekBy: (deltaUs: number) => void;
  seekTo: (where: "start" | "end") => void;
};

const TYPING = "input, textarea, select, [contenteditable]:not([contenteditable=false])";

export function useShortcuts(actions: ShortcutActions) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(`${TYPING}, [role=menu]`)) return;
      const run = latest.current;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const done = (action: () => void) => {
        event.preventDefault();
        action();
      };
      if (event.ctrlKey || event.metaKey) {
        if (key === "z") done(event.shiftKey ? run.redo : run.undo);
        else if (key === "y") done(run.redo);
        return;
      }
      if (event.altKey) return;
      if (key === " ") {
        // Espace garde son rôle sur les boutons, sauf sur un clip où l'on attend la lecture.
        if (target?.closest("button, a, summary") && !target.closest("[data-clip-button]")) return;
        done(event.repeat ? () => {} : run.toggle);
      } else if (key === "k") done(run.pause);
      else if (key === "l") done(run.play);
      // Le lecteur ne lit pas à l'envers : J recule d'une seconde.
      else if (key === "j") done(() => run.seekBy(-SECOND_US));
      else if (key === "s") done(run.split);
      else if (key === "Delete" || key === "Backspace") done(run.remove);
      else if (key === "ArrowLeft" || key === "ArrowRight") {
        const sign = key === "ArrowLeft" ? -1 : 1;
        done(() => (event.shiftKey ? run.seekBy(sign * SECOND_US) : run.stepFrames(sign)));
      } else if (key === "Home") done(() => run.seekTo("start"));
      else if (key === "End") done(() => run.seekTo("end"));
      else if (key === "Escape") run.deselect();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
