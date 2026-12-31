import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx.ts";
import "./Button.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export type ButtonProps = ComponentProps<"button"> & {
  /** `primary` : une seule par écran. */
  variant?: ButtonVariant;
  icon?: ReactNode;
  /** Action en cours : le bouton reste focalisable mais n'agit plus. */
  busy?: boolean;
};

export function Button({ variant = "secondary", icon, busy, className, children, onClick, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cx("rm-button", `rm-button-${variant}`, className)}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={(event) => (busy ? event.preventDefault() : onClick?.(event))}
    >
      {busy ? <span className="rm-spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export type IconButtonProps = Omit<ComponentProps<"button">, "children" | "aria-label"> & {
  /** Nom accessible, obligatoire puisque seule l'icône est visible. */
  label: string;
  icon: ReactNode;
  /** Définit un bouton à bascule ; l'accent signale la sélection. */
  pressed?: boolean | undefined;
  variant?: ButtonVariant;
};

export function IconButton({ label, icon, pressed, variant = "ghost", className, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cx("rm-button", "rm-icon-button", `rm-button-${variant}`, className)}
      aria-label={label}
      aria-pressed={pressed}
    >
      {icon}
    </button>
  );
}
