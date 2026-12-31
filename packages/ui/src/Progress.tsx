import { useId } from "react";
import { Button } from "./Button.tsx";
import { cx } from "./cx.ts";
import "./Progress.css";

export type ProgressProps = {
  label: string;
  /** De 0 à 1 ; absent tant que l'avancement réel est inconnu. */
  value?: number | undefined;
  /** Valeur lisible, par exemple « 42 % » selon la langue. */
  valueText?: string | undefined;
  cancelLabel?: string;
  onCancel?: () => void;
};

export function Progress({ label, value, valueText, cancelLabel, onCancel }: ProgressProps) {
  const id = useId();
  const ratio = value === undefined ? undefined : Math.min(1, Math.max(0, value));
  return (
    <div className="rm-progress">
      <span id={id} className="rm-progress-label">
        {label}
      </span>
      <span className="rm-progress-value">{valueText}</span>
      <div
        role="progressbar"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ratio === undefined ? undefined : Math.round(ratio * 100)}
        aria-valuetext={valueText}
        className={cx("rm-progress-track", ratio === undefined && "rm-progress-indeterminate")}
        style={{ "--rm-ratio": ratio ?? 0 } as object}
      >
        <span />
      </div>
      {onCancel ? (
        <Button className="rm-progress-cancel" variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
      ) : null}
    </div>
  );
}
