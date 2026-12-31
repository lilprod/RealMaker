import { X } from "lucide-react";
import { type ComponentProps, type KeyboardEvent, useEffect, useId, useRef } from "react";
import { IconButton } from "./Button.tsx";
import { cx } from "./cx.ts";
import { useVisualViewport, viewportStyle } from "./visual-viewport.ts";
import "./Sheet.css";

export type MobileViewportProps = ComponentProps<"div"> & {
  /** Reste dans son parent au lieu de couvrir l'écran (maquettes, tests). */
  contained?: boolean;
};

/**
 * Colonne plein écran qui suit la zone visible et évite l'encoche.
 * Enfants : l'aperçu (classe `rm-mobile-preview`), puis le reste, puis la feuille.
 * La page hôte doit déclarer `viewport-fit=cover`.
 */
export function MobileViewport({ contained, className, style, ...props }: MobileViewportProps) {
  const box = useVisualViewport();
  return (
    <div
      {...props}
      className={cx("rm-mobile", contained && "rm-mobile-contained", className)}
      data-rm-keyboard={(!contained && box?.keyboard) || undefined}
      style={{ ...(contained ? {} : viewportStyle(box)), ...style }}
    />
  );
}

export type SheetProps = {
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  /** `false` pour une feuille déjà présente au chargement. */
  autoFocus?: boolean;
  children: ComponentProps<"div">["children"];
};

/**
 * Feuille non modale placée dans le flux, sous l'aperçu : elle ne peut pas le recouvrir,
 * et l'aperçu reste utilisable pendant le réglage.
 */
export function Sheet({ open, title, closeLabel, onClose, autoFocus = true, children }: SheetProps) {
  const id = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    const element = sheet.current;
    opener.current = document.activeElement;
    if (autoFocus) element?.focus({ preventScroll: true });
    return () => {
      // Ne reprend le focus que s'il était dans la feuille (ou perdu avec elle).
      const active = document.activeElement;
      if (active === document.body || element?.contains(active)) (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open, autoFocus]);

  // Quand le clavier réduit la feuille, le champ saisi reste visible. On observe la feuille elle-même :
  // sa nouvelle taille n'est connue qu'après le rendu qui suit le changement de zone visible.
  useEffect(() => {
    const element = sheet.current;
    if (!open || !element) return;
    const observer = new ResizeObserver(() => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && element.contains(active)) active.scrollIntoView({ block: "nearest" });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.stopPropagation();
    onClose();
  };

  if (!open) return null;
  return (
    <div ref={sheet} role="dialog" aria-labelledby={id} tabIndex={-1} className="rm-sheet" onKeyDown={onKeyDown}>
      <header className="rm-sheet-header">
        <h2 id={id}>{title}</h2>
        <IconButton label={closeLabel} icon={<X />} onClick={onClose} />
      </header>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: une zone qui défile doit être focalisable */}
      <div className="rm-sheet-body" tabIndex={0}>
        {children}
      </div>
    </div>
  );
}
