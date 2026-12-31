import { cloneElement, type ReactElement, useEffect, useId, useRef, useState } from "react";
import { place } from "./place.ts";
import "./Tooltip.css";

export type TooltipProps = {
  /** Complément d'information : le nom accessible reste porté par le contrôle lui-même. */
  content: string;
  shortcut?: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
};

const SHOW_DELAY = 500;
const HIDE_DELAY = 100;

export function Tooltip({ content, shortcut, children }: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(undefined);
  const [open, setOpen] = useState(false);

  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  // Délai à la sortie : le pointeur doit pouvoir rejoindre la bulle (WCAG 1.4.13).
  const hide = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), delay);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const element = tip.current;
    if (!open || !element || !anchor.current) return;
    element.showPopover();
    place(element, anchor.current, "above");
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // La première pression ne ferme que la bulle, pas le dialogue ou la feuille qui la contient.
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      element.hidePopover();
    };
  }, [open]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: conteneur passif, le contrôle enfant reste l'élément interactif
    <span
      ref={anchor}
      className="rm-tooltip-anchor"
      // Au toucher, pas de bulle : elle resterait collée après la tape.
      onPointerEnter={(event) => event.pointerType !== "touch" && show(SHOW_DELAY)}
      onPointerLeave={() => hide(HIDE_DELAY)}
      onPointerDown={() => hide(0)}
      onFocus={(event) => event.target.matches(":focus-visible") && show(0)}
      onBlur={() => hide(0)}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span
        ref={tip}
        id={id}
        role="tooltip"
        popover="manual"
        className="rm-floating rm-tooltip"
        onPointerEnter={() => window.clearTimeout(timer.current)}
      >
        {content}
        {shortcut ? <kbd>{shortcut}</kbd> : null}
      </span>
    </span>
  );
}
