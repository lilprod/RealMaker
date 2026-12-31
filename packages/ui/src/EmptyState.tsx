import type { ReactNode } from "react";
import "./EmptyState.css";

export type EmptyStateProps = {
  icon?: ReactNode;
  /** Une phrase. */
  message: string;
  /** Une action. */
  action?: ReactNode;
};

export function EmptyState({ icon, message, action }: EmptyStateProps) {
  return (
    <div className="rm-empty">
      {icon ? (
        <span className="rm-empty-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p>{message}</p>
      {action}
    </div>
  );
}
