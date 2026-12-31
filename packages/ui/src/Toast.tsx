import { CircleAlert, Undo2, X } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { Button, IconButton } from "./Button.tsx";
import { cx } from "./cx.ts";
import "./Toast.css";

/** Zone d'annonce : à monter en permanence, les notifications y apparaissent ensuite. */
export function ToastRegion({ label, className, ...props }: ComponentProps<"section"> & { label: string }) {
  return <section {...props} className={cx("rm-toast-region", className)} aria-label={label} aria-live="polite" />;
}

export type ToastProps = {
  message: string;
  tone?: "neutral" | "error";
  undoLabel?: string;
  onUndo?: () => void;
  closeLabel: string;
  onDismiss: () => void;
  /** En millisecondes ; `null` pour rester jusqu'à fermeture. Les erreurs restent toujours. */
  duration?: number | null;
};

export function Toast({
  message,
  tone = "neutral",
  undoLabel,
  onUndo,
  closeLabel,
  onDismiss,
  duration = 8000,
}: ToastProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  // Le compte à rebours s'arrête tant qu'on survole ou qu'on a le focus.
  const paused = hovered || focused || duration === null || tone === "error";

  useEffect(() => {
    if (paused || duration === null) return;
    const timer = window.setTimeout(() => dismiss.current(), duration);
    return () => window.clearTimeout(timer);
  }, [paused, duration]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ne fait que suspendre le délai
    <div
      className="rm-toast rm-floating"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => setFocused(event.currentTarget.contains(event.relatedTarget))}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onDismiss();
      }}
    >
      {tone === "error" ? <CircleAlert className="rm-toast-alert" aria-hidden="true" /> : null}
      <span className="rm-toast-message">{message}</span>
      {onUndo ? (
        <Button
          variant="ghost"
          icon={<Undo2 />}
          onClick={() => {
            onUndo();
            onDismiss();
          }}
        >
          {undoLabel}
        </Button>
      ) : null}
      <IconButton label={closeLabel} icon={<X />} onClick={onDismiss} />
    </div>
  );
}
