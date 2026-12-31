import { CircleAlert } from "lucide-react";
import { type ComponentProps, useId } from "react";
import { cx } from "./cx.ts";
import "./TextField.css";

export type TextFieldProps = ComponentProps<"input"> & {
  label: string;
  hint?: string | undefined;
  /** Ce qui s'est passé, puis quoi faire. */
  error?: string | undefined;
};

export function TextField({ label, hint, error, id, className, ...props }: TextFieldProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const noteId = `${inputId}-note`;
  const note = error ?? hint;
  return (
    <div className={cx("rm-field", className)}>
      <label htmlFor={inputId}>{label}</label>
      <input
        type="text"
        {...props}
        id={inputId}
        className="rm-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
      />
      {note ? (
        <p id={noteId} className={cx("rm-field-note", !!error && "rm-field-error")}>
          {error ? <CircleAlert aria-hidden="true" /> : null}
          {note}
        </p>
      ) : null}
    </div>
  );
}
