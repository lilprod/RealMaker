import { Check } from "lucide-react";
import { type KeyboardEvent, type ReactNode, type ToggleEvent, useEffect, useId, useRef, useState } from "react";
import { Button, type ButtonVariant, IconButton } from "./Button.tsx";
import { cx } from "./cx.ts";
import { place } from "./place.ts";
import "./Menu.css";

export type MenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Raccourci affiché, par exemple « S ». */
  shortcut?: string;
  /** Présent : l'élément est un choix exclusif, coché ou non. */
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
};

export type MenuProps = {
  label: string;
  items: readonly MenuItem[];
  icon?: ReactNode;
  /** Déclencheur réduit à l'icône ; `label` devient son nom accessible. */
  iconOnly?: boolean;
  variant?: ButtonVariant;
  disabled?: boolean;
};

export function Menu({ label, items, icon, iconOnly, variant = "secondary", disabled }: MenuProps) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const typed = useRef({ text: "", at: 0 });
  const fromEnd = useRef(false);

  const enabled = () => [...(menu.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
  const close = () => {
    menu.current?.hidePopover();
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const reposition = () => menu.current && trigger.current && place(menu.current, trigger.current, "below");
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  const onToggle = (event: ToggleEvent<HTMLDivElement>) => {
    const isOpen = event.newState === "open";
    setOpen(isOpen);
    if (!isOpen || !menu.current || !trigger.current) return;
    place(menu.current, trigger.current, "below");
    const list = enabled();
    const checked = list.find((item) => item.getAttribute("aria-checked") === "true");
    (fromEnd.current ? list.at(-1) : (checked ?? list[0]))?.focus();
    fromEnd.current = false;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const list = enabled();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const go = (next: number) => {
      event.preventDefault();
      list[(next + list.length) % list.length]?.focus();
    };
    if (event.key === "ArrowDown") go(index + 1);
    else if (event.key === "ArrowUp") go(index - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(-1);
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") close();
    else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey) {
      const expired = event.timeStamp - typed.current.at > 500;
      typed.current = {
        text: (expired ? "" : typed.current.text) + event.key.toLocaleLowerCase(),
        at: event.timeStamp,
      };
      list.find((item) => item.textContent?.toLocaleLowerCase().startsWith(typed.current.text))?.focus();
    }
    // Les raccourcis de l'éditeur ne doivent pas agir pendant qu'un menu est ouvert.
    event.stopPropagation();
  };

  const onTriggerKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    fromEnd.current = event.key === "ArrowUp";
    menu.current?.showPopover();
  };

  const triggerProps = {
    ref: trigger,
    variant,
    disabled,
    popoverTarget: id,
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    onKeyDown: onTriggerKeyDown,
  };
  return (
    <>
      {iconOnly ? (
        <IconButton {...triggerProps} label={label} icon={icon} />
      ) : (
        <Button {...triggerProps} icon={icon}>
          {label}
        </Button>
      )}
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="rm-floating rm-menu"
        onToggle={onToggle}
        onKeyDown={onKeyDown}
      >
        {items.map((item) => (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-checked n'est posé qu'avec le rôle menuitemradio
          <button
            key={item.id}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            tabIndex={-1}
            disabled={item.disabled}
            className={cx("rm-menu-item", item.danger && "rm-menu-item-danger")}
            onPointerEnter={(event) => event.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              close();
              item.onSelect();
            }}
          >
            {item.icon}
            <span className="rm-menu-label">{item.label}</span>
            {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
            {item.checked ? <Check className="rm-menu-check" aria-hidden="true" /> : null}
          </button>
        ))}
      </div>
    </>
  );
}
