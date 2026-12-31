/**
 * La même suite pour tous les `PlatformAdapter` (web, ordinateur, et mobile plus tard).
 * Chaque application fournit un banc d'essai (`Harness`) et les fonctions de Vitest.
 */
import type { PlatformAdapter, Project } from "@realmaker/contracts";
import type * as Vitest from "vitest";

export type Harness = {
  /** Instance neuve sur le même stockage, comme après un redémarrage. */
  reopen(): PlatformAdapter;
  /** Ce que choisira l'utilisateur au prochain sélecteur ; [] = annulation. */
  choose(files: { name: string; type: string; bytes: Uint8Array<ArrayBuffer> }[]): Promise<void> | void;
  /** Destination du prochain export ; null = annulation. Renvoie de quoi relire le fichier final. */
  chooseOutput(name: string | null): Promise<() => Promise<Uint8Array | null>> | (() => Promise<Uint8Array | null>);
  /** Simule un fichier supprimé ou déplacé. */
  loseMedia(storageKey: string): Promise<void>;
  /** Abîme la dernière version enregistrée, sans toucher à la précédente. */
  corruptProject(id: string): Promise<void>;
  /** Écrit un contenu tel quel, sans validation. */
  writeRawProject(id: string, json: string): Promise<void>;
  /**
   * Enregistre `versions` en boucle puis tue brutalement ce qui enregistre, après `delayMs`.
   * Rend le nombre d'enregistrements terminés avant la mort.
   */
  crashWhileSaving(versions: Project[], delayMs: number): Promise<number>;
  dispose(): Promise<void>;
};

export type SuiteOptions = {
  kind: PlatformAdapter["kind"];
  test: Pick<typeof Vitest, "describe" | "it" | "expect" | "beforeEach" | "afterEach">;
  createHarness(): Promise<Harness>;
  /** Un projet valide. */
  sample(): Project;
};

const bytes = (length: number, seed = 1) => Uint8Array.from({ length }, (_, i) => (i * 31 + seed) % 251);
const read = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "aucune erreur",
    (error: { code?: string }) => error.code ?? String(error),
  );

export function platformSuite({ kind, test, createHarness, sample }: SuiteOptions): void {
  const { describe, it, expect, beforeEach, afterEach } = test;

  describe(`PlatformAdapter ${kind}`, () => {
    let harness: Harness;
    let platform: PlatformAdapter;
    beforeEach(async () => {
      harness = await createHarness();
      platform = harness.reopen();
    });
    afterEach(() => harness.dispose());

    const version = (name: string): Project => ({ ...sample(), name });

    it("annonce sa plateforme", () => expect(platform.kind).toBe(kind));

    describe("médias", () => {
      it("range un média et le retrouve après redémarrage", async () => {
        const data = bytes(3_000_000);
        const key = await platform.storeMedia("voix.webm", new Blob([data], { type: "audio/webm" }));
        expect(await read(await harness.reopen().openMedia(key))).toEqual(data);
      });

      it("donne les fichiers choisis, avec une clé qui les rouvre", async () => {
        await harness.choose([
          { name: "a.webm", type: "video/webm", bytes: bytes(2000, 1) },
          { name: "b.png", type: "image/png", bytes: bytes(1000, 2) },
        ]);
        const picked = await platform.pickMedia(["video", "image"]);
        expect(picked.map((item) => item.name)).toEqual(["a.webm", "b.png"]);
        expect(await read(picked[0]?.file as Blob)).toEqual(bytes(2000, 1));
        expect(await read(await harness.reopen().openMedia(picked[1]?.storageKey as string))).toEqual(bytes(1000, 2));
        expect(new Set(picked.map((item) => item.storageKey)).size).toBe(2);
      });

      it("rend une liste vide si l'utilisateur annule", async () => {
        await harness.choose([]);
        expect(await platform.pickMedia(["video"])).toEqual([]);
      });

      it("signale MEDIA_NOT_FOUND pour un fichier disparu ou une clé inconnue", async () => {
        const key = await platform.storeMedia("a.png", new Blob([bytes(10)], { type: "image/png" }));
        await harness.loseMedia(key);
        expect(await codeOf(platform.openMedia(key))).toBe("MEDIA_NOT_FOUND");
        for (const unknown of ["inconnue", "../../etc/passwd", "/etc/passwd", ""])
          expect(await codeOf(platform.openMedia(unknown)), unknown).toBe("MEDIA_NOT_FOUND");
      });
    });

    describe("sortie d'export", () => {
      it("écrit les morceaux à leur position, dans le désordre", async () => {
        const result = await harness.chooseOutput("film.mp4");
        const output = await platform.createOutput("film.mp4", "video/mp4");
        const writer = output?.stream.getWriter();
        await writer?.write({ position: 4, data: Uint8Array.of(5, 6, 7, 8) });
        await writer?.write({ position: 0, data: Uint8Array.of(1, 2, 3, 4) });
        await writer?.write({ position: 2, data: Uint8Array.of(9) });
        await writer?.close();
        expect(await result()).toEqual(Uint8Array.of(1, 2, 9, 4, 5, 6, 7, 8));
      });

      it("ne laisse rien après un abandon", async () => {
        const result = await harness.chooseOutput("abandon.mp4");
        const output = await platform.createOutput("abandon.mp4", "video/mp4");
        const writer = output?.stream.getWriter();
        await writer?.write({ position: 0, data: bytes(100) });
        await writer?.abort("annulé");
        await output?.discard();
        expect(await result()).toBeNull();
      });

      it("rend null si l'utilisateur annule", async () => {
        await harness.chooseOutput(null);
        const output = await platform.createOutput("film.mp4", "video/mp4");
        // Sans sélecteur de destination (Safari), rien n'est à annuler : la sortie existe toujours.
        if (output) await output.discard();
        else expect(output).toBeNull();
      });
    });

    it("garde l'écran éveillé et rend de quoi libérer", async () => {
      const release = await platform.keepAwake();
      expect(() => release()).not.toThrow();
    });

    describe("projets", () => {
      it("enregistre, liste, relit et remplace", async () => {
        await platform.projects.save(version("Un"));
        await platform.projects.save(version("Deux"));
        const other = harness.reopen().projects;
        expect(await other.load(sample().id)).toEqual(version("Deux"));
        expect(await other.list()).toEqual([{ id: sample().id, name: "Deux", updatedAt: sample().updatedAt }]);
      });

      it("supprime", async () => {
        await platform.projects.save(version("Un"));
        await platform.projects.save(version("Deux"));
        await platform.projects.remove(sample().id);
        expect(await platform.projects.list()).toEqual([]);
        expect(await codeOf(platform.projects.load(sample().id))).toBe("INVALID_PROJECT");
      });

      it("accepte un identifiant qui ne ferait pas un nom de fichier", async () => {
        const odd = { ...sample(), id: "../..\\CON: ?*" };
        await platform.projects.save(odd);
        expect((await harness.reopen().projects.load(odd.id)).id).toBe(odd.id);
      });

      it("refuse un projet invalide sans toucher à la version enregistrée", async () => {
        await platform.projects.save(version("Bon"));
        expect(await codeOf(platform.projects.save({ ...sample(), name: "" }))).toBe("INVALID_PROJECT");
        expect((await platform.projects.load(sample().id)).name).toBe("Bon");
      });

      it("revient à la version précédente si la dernière est abîmée", async () => {
        await platform.projects.save(version("Un"));
        await platform.projects.save(version("Deux"));
        await harness.corruptProject(sample().id);
        expect((await harness.reopen().projects.load(sample().id)).name).toBe("Un");
        expect((await harness.reopen().projects.list()).map((p) => p.name)).toEqual(["Un"]);
        // Enregistrer par-dessus une version abîmée ne doit pas détruire la bonne copie.
        await platform.projects.save(version("Trois"));
        await harness.corruptProject(sample().id);
        expect((await harness.reopen().projects.load(sample().id)).name).toBe("Un");
      });

      it("signale PROJECT_TOO_RECENT sans revenir en arrière", async () => {
        await platform.projects.save(version("Un"));
        await harness.writeRawProject(sample().id, JSON.stringify({ ...sample(), schemaVersion: 99 }));
        expect(await codeOf(platform.projects.load(sample().id))).toBe("PROJECT_TOO_RECENT");
      });

      it("rouvre le projet après un arrêt brutal pendant une sauvegarde", async () => {
        // Projet volumineux : l'arrêt a une chance de tomber au milieu d'une écriture.
        const big = (name: string): Project => ({
          ...sample(),
          name,
          media: Array.from({ length: 4000 }, (_, i) => ({
            id: `gros-${i}`,
            kind: "image" as const,
            name: "x".repeat(200),
            storageKey: `cle-${i}`,
            sizeBytes: 1,
            durationUs: null,
            width: 2,
            height: 2,
            hasAudio: false,
          })),
          tracks: [],
        });
        const versions = [big("A"), big("B")];
        await platform.projects.save(big("Départ"));
        let completed = 0;
        for (const delayMs of [0, 15, 40, 90, 160, 300]) {
          completed += await harness.crashWhileSaving(versions, delayMs);
          const loaded = await harness.reopen().projects.load(sample().id);
          expect(["Départ", "A", "B"]).toContain(loaded.name);
          expect(loaded.media).toHaveLength(4000);
        }
        // Sinon l'arrêt tombait toujours avant la première écriture, et le test ne prouvait rien.
        expect(completed).toBeGreaterThan(0);
      }, 120_000);
    });
  });
}
