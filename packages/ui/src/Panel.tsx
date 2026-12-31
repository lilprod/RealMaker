import { type ComponentProps, useId } from "react";
import { cx } from "./cx.ts";
import "./Panel.css";

export type PanelProps = ComponentProps<"section"> & {
  title: string;
  /** Flottant : posé au-dessus du contenu ; ancré : partie de la mise en page. */
  floating?: boolean;
};

export function Panel({ title, floating, className, children, ...props }: PanelProps) {
  const id = useId();
  return (
    <section {...props} className={cx("rm-panel", floating && "rm-floating", className)} aria-labelledby={id}>
      <h2 id={id} className="rm-panel-title">
        {title}
      </h2>
      {/* Zone défilante atteignable au clavier. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: une zone qui défile doit être focalisable */}
      <div className="rm-panel-body" tabIndex={0}>
        {children}
      </div>
    </section>
  );
}
