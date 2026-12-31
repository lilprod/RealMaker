/**
 * Démonstration avec services factices. Paramètres d'adresse :
 * `?projects=sample` (accueil rempli), `?fail=list|export|save`, `?lang=fr|en`.
 */
import { createEditorStore } from "@realmaker/core";
import { sampleProject } from "@realmaker/fixtures";
import { createRoot } from "react-dom/client";
import { RealMakerApp } from "../../src/index.ts";
import { createDemoServices, type DemoOptions } from "./services.ts";

const query = new URLSearchParams(window.location.search);
const lang = query.get("lang");

const sample = () => [
  { ...sampleProject(), name: "Vacances à la mer" },
  { ...sampleProject(), id: "second", name: "Recette du dimanche", updatedAt: "2026-12-30T10:00:00.000Z" },
];

const services = createDemoServices({
  fail: query.get("fail") as DemoOptions["fail"],
  projects: query.get("projects") === "sample" ? sample() : [],
});

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <RealMakerApp
      services={services}
      createStore={createEditorStore}
      {...(lang === "fr" || lang === "en" ? { language: lang } : {})}
    />,
  );
