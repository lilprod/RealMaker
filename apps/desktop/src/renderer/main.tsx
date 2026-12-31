import { AppError } from "@realmaker/contracts";
import { createEditorStore } from "@realmaker/core";
import { RealMakerApp } from "@realmaker/editor";
import * as engine from "@realmaker/engine";
import { createServices } from "@shared/services.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { PreloadApi } from "../ipc.ts";
import { desktopBridge } from "./bridge.ts";
import { createDesktopPlatform } from "./platform.ts";

const api = (window as unknown as { realmaker: PreloadApi }).realmaker;
const services = createServices(createDesktopPlatform(desktopBridge(api)), engine, AppError);

// Un fichier déposé à côté des zones prévues ne doit pas remplacer l'application.
for (const type of ["dragover", "drop"]) window.addEventListener(type, (event) => event.preventDefault());

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <RealMakerApp services={services} createStore={createEditorStore} />
    </StrictMode>,
  );
