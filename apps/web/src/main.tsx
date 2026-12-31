import { AppError } from "@realmaker/contracts";
import { createEditorStore } from "@realmaker/core";
import { RealMakerApp } from "@realmaker/editor";
import * as engine from "@realmaker/engine";
import { createServices } from "@shared/services.ts";
import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createWebPlatform } from "./platform/adapter.ts";
import { text } from "./texts.ts";
import "./web.css";

let notPersisted = false;
const listeners = new Set<() => void>();
const setNotPersisted = (value: boolean) => {
  notPersisted = value;
  for (const listener of listeners) listener();
};

function StorageNotice() {
  const shown = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => notPersisted,
  );
  if (!shown) return null;
  return (
    <div className="rm-web-notice" role="status">
      <span>{text("storage.notPersisted")}</span>
      <button type="button" onClick={() => setNotPersisted(false)}>
        {text("storage.dismiss")}
      </button>
    </div>
  );
}

/** Ce sans quoi rien ne marche. Les codecs, eux, sont sondés au moment de l'import et de l'export. */
const supported =
  window.isSecureContext &&
  "indexedDB" in window &&
  typeof navigator.storage?.getDirectory === "function" &&
  "VideoDecoder" in window &&
  "OffscreenCanvas" in window;

const root = document.getElementById("root");
if (root) {
  if (supported) {
    const platform = createWebPlatform({ onNotPersisted: () => setNotPersisted(true) });
    const services = createServices(platform, engine, AppError);
    createRoot(root).render(
      <StrictMode>
        <RealMakerApp services={services} createStore={createEditorStore} />
        <StorageNotice />
      </StrictMode>,
    );
  } else {
    createRoot(root).render(
      <main className="rm-web-unsupported" role="alert">
        <h1>{text("unsupported.title")}</h1>
        <p>{text("unsupported.action")}</p>
      </main>,
    );
  }
}
