import { type ReactNode, useEffect, useId, useRef } from "react";
import { useVisualViewport, viewportStyle } from "./visual-viewport.ts";
import "./Dialog.css";

export type DialogProps = {
  open: boolean;
  title: string;
  description?: string;
  /** Boutons, l'action principale en dernier. */
  actions: ReactNode;
  children?: ReactNode;
  /** Échap ou clic hors du dialogue. */
  onClose: () => void;
};

export function Dialog({ open, title, description, actions, children, onClose }: DialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const box = useVisualViewport();

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const opener = document.activeElement as HTMLElement | null;
    element.showModal();
    return () => {
      element.close();
      opener?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: le clic sur le voile a son équivalent clavier, Échap
    <dialog
      ref={dialog}
      className="rm-dialog rm-floating"
      style={viewportStyle(box)}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Le navigateur peut fermer sans « cancel » après des Échap répétés.
      onClose={() => {
        if (dialog.current && !dialog.current.open) onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === dialog.current;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === dialog.current) onClose();
      }}
    >
      <div className="rm-dialog-content">
        <h2 id={`${id}-title`}>{title}</h2>
        {description ? <p id={`${id}-description`}>{description}</p> : null}
        {children}
        <div className="rm-dialog-actions">{actions}</div>
      </div>
    </dialog>
  );
}
