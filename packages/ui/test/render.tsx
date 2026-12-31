import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import "../src/index.ts";

let mounted: { root: Root; host: HTMLElement }[] = [];

export function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  flushSync(() => root.render(node));
  return { host, rerender: (next: ReactNode) => flushSync(() => root.render(next)) };
}

export function cleanup() {
  for (const { root, host } of mounted) {
    root.unmount();
    host.remove();
  }
  mounted = [];
}

export function $<T extends Element = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Introuvable : ${selector}`);
  return element;
}

export const byName = (name: string) => $<HTMLButtonElement>(`button[aria-label="${name}"]`);
export const byText = (text: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text);
  if (!found) throw new Error(`Bouton introuvable : ${text}`);
  return found;
};
