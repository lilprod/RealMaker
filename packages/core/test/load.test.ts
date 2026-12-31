import { AppError, SCHEMA_VERSION } from "@realmaker/contracts";
import { emptyProject, longProject, sampleProject } from "@realmaker/fixtures";
import { expect, test } from "vitest";
import { loadProject, parseProject, serializeProject } from "../src/index.ts";
import { codeOf } from "./helpers.ts";

test.each([emptyProject(), sampleProject(), longProject(200)])(
  "enregistrer puis relire rend le même projet : $id",
  (project) => {
    expect(parseProject(serializeProject(project))).toEqual(project);
  },
);

test("un fichier illisible ou incohérent est refusé", () => {
  const { tracks: _, ...truncated } = sampleProject();
  const noVersion = { ...sampleProject(), schemaVersion: undefined };
  for (const data of [
    null,
    3,
    "x",
    [],
    {},
    truncated,
    noVersion,
    { ...sampleProject(), schemaVersion: "1" },
    { ...sampleProject(), schemaVersion: 1.5 },
  ])
    expect(codeOf(() => loadProject(data))).toBe("INVALID_PROJECT");
  expect(codeOf(() => parseProject('{"schemaVersion": 1, "na'))).toBe("INVALID_PROJECT");
});

test("un format plus récent est signalé à part", () => {
  expect(codeOf(() => loadProject({ schemaVersion: SCHEMA_VERSION + 1, inconnu: true }))).toBe("PROJECT_TOO_RECENT");
});

test("un projet invalide n'est jamais écrit", () => {
  expect(codeOf(() => serializeProject({ ...emptyProject(), name: "" }))).toBe("INVALID_PROJECT");
});

test("les messages d'erreur ne citent ni texte ni nom de fichier", () => {
  const project = sampleProject();
  const secret = "SECRET";
  const messages = [
    () => parseProject(`{"name": "${secret}`),
    () => parseProject(`${secret}`),
    () => loadProject({ ...project, name: secret, canvas: { ...project.canvas, background: secret } }),
    () => loadProject({ ...project, media: project.media.map((m) => ({ ...m, name: secret, kind: secret })) }),
    () =>
      loadProject(
        { schemaVersion: 0 },
        {
          0: () => {
            throw new Error(secret);
          },
        },
      ),
  ].map((action) => {
    try {
      action();
    } catch (error) {
      if (error instanceof AppError) return `${error.message} ${String(error.cause)}`;
    }
    throw new Error("refus attendu");
  });
  for (const message of messages) expect(message).not.toContain(secret);
});

// Le format n'a qu'une version : le mécanisme est vérifié avec un format 0 inventé pour le test.
test("une ancienne version passe par sa migration, sans modifier l'original", () => {
  const { name, ...rest } = sampleProject();
  const old = { ...rest, title: name, schemaVersion: 0 };
  const copy = structuredClone(old);
  const migrations = {
    0: (data: Record<string, unknown>) => {
      data.name = data.title;
      delete data.title;
      return data;
    },
  };
  expect(loadProject(old, migrations)).toEqual(sampleProject());
  expect(old).toEqual(copy);
  expect(codeOf(() => loadProject(old))).toBe("INVALID_PROJECT");
  expect(codeOf(() => loadProject(old, { 0: () => ({ incomplet: true }) }))).toBe("INVALID_PROJECT");
});
