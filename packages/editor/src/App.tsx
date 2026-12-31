/** Composant racine que les applications montent. */
import { CANVAS_PRESETS, type EditorStore, type Project, SCHEMA_VERSION, type Services } from "@realmaker/contracts";
import { useCallback, useEffect, useState } from "react";
import { Editor } from "./editor/Editor.tsx";
import { Home } from "./home/Home.tsx";
import { detectLanguage, I18nProvider, type Language, translator } from "./i18n/index.tsx";
import { newId } from "./timeline/ops.ts";
import "./editor.css";

export type RealMakerAppProps = {
  services: Services;
  /** Crée le magasin d'un projet ouvert : `createEditorStore` de `@realmaker/core`. */
  createStore: (project: Project) => EditorStore;
  /** Par défaut, la langue du système : français ou, sinon, anglais. */
  language?: Language;
  /** Thème de l'éditeur ; l'accueil suit le système. */
  editorTheme?: "dark" | "light";
};

/** Projet neuf, au format vertical. Il n'est enregistré qu'à sa première modification. */
export function newProject(name: string, now = new Date()): Project {
  const date = now.toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId("project"),
    name,
    createdAt: date,
    updatedAt: date,
    canvas: { ...CANVAS_PRESETS["9:16"], fps: { num: 30, den: 1 }, background: "#000000" },
    media: [],
    tracks: [],
  };
}

export function RealMakerApp({ services, createStore, language, editorTheme = "dark" }: RealMakerAppProps) {
  const current = language ?? detectLanguage();
  const [store, setStore] = useState<EditorStore | null>(null);

  useEffect(() => {
    document.documentElement.lang = current;
  }, [current]);

  const open = useCallback(
    async (id: string) => setStore(createStore(await services.platform.projects.load(id))),
    [services, createStore],
  );

  return (
    <I18nProvider language={current}>
      {store ? (
        <Editor
          key={store.getProject().id}
          store={store}
          services={services}
          theme={editorTheme}
          onExit={() => setStore(null)}
        />
      ) : (
        <Home
          services={services}
          onOpen={open}
          onNew={() => setStore(createStore(newProject(translator(current)("project.untitled"))))}
        />
      )}
    </I18nProvider>
  );
}
