import { sampleProject } from "@realmaker/fixtures";
import { type Harness, platformSuite } from "@shared/platform-suite.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWebPlatform } from "../src/platform/adapter.ts";
import { directory } from "../src/platform/opfs.ts";
import { openDatabase, PROJECT_STORE, type Row, transaction } from "../src/platform/projects.ts";

type Picker = { showSaveFilePicker?: unknown };

/** Remplace le sélecteur de fichiers et celui d'enregistrement, que seul un humain peut actionner. */
async function createWebHarness(): Promise<Harness> {
  const namespace = `essai-${crypto.randomUUID()}`;
  let choice: File[] = [];
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
    if (choice.length === 0) return void queueMicrotask(() => this.dispatchEvent(new Event("cancel")));
    const transfer = new DataTransfer();
    for (const file of choice) transfer.items.add(file);
    this.files = transfer.files;
    queueMicrotask(() => this.dispatchEvent(new Event("change")));
  });
  const original = (window as Picker).showSaveFilePicker;
  const edit = async (id: string, change: (row: Row) => Row) => {
    const database = await openDatabase(namespace);
    const row = await transaction(database, "readonly", (store) => store.get(id) as IDBRequest<Row>);
    await transaction(database, "readwrite", (store) => store.put(change(row as Row)));
    expect(database.objectStoreNames.contains(PROJECT_STORE)).toBe(true);
    database.close();
  };
  return {
    reopen: () => createWebPlatform({ namespace }),
    choose(files) {
      choice = files.map(({ name, type, bytes }) => new File([bytes], name, { type }));
    },
    async chooseOutput(name) {
      const folder = await directory([namespace, "destination"]);
      (window as Picker).showSaveFilePicker = async () => {
        if (name === null) throw new DOMException("annulé", "AbortError");
        return folder.getFileHandle(name, { create: true });
      };
      return async () => {
        try {
          const file = await (await folder.getFileHandle(name ?? "rien")).getFile();
          return new Uint8Array(await file.arrayBuffer());
        } catch {
          return null;
        }
      };
    },
    async loseMedia(storageKey) {
      await (await directory([namespace, "media"])).removeEntry(storageKey.replace("opfs:", ""));
    },
    corruptProject: (id) => edit(id, (row) => ({ ...row, json: row.json.slice(0, 20) })),
    writeRawProject: (id, json) => edit(id, (row) => ({ ...row, json })),
    async crashWhileSaving(versions, delayMs) {
      const worker = new Worker(new URL("./crash-worker.ts", import.meta.url), { type: "module" });
      let completed = 0;
      const first = new Promise((resolve) => {
        worker.onmessage = () => {
          completed++;
          resolve(null);
        };
        worker.onerror = resolve;
      });
      worker.postMessage({ database: namespace, versions });
      // Le premier passage attend une écriture : le chargement du worker ne compte pas dans le délai.
      if (delayMs > 0) await first;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      worker.terminate();
      return completed;
    },
    async dispose() {
      click.mockRestore();
      (window as Picker).showSaveFilePicker = original;
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(namespace, { recursive: true }).catch(() => {});
      indexedDB.deleteDatabase(namespace);
    },
  };
}

platformSuite({
  kind: "web",
  test: { describe, it, expect, beforeEach, afterEach },
  createHarness: createWebHarness,
  sample: sampleProject,
});

/** Chemins propres au web : sans sélecteur d'enregistrement (Safari) et sans `createWritable` (Safari < 26). */
describe.each([false, true])("sortie temporaire, écriture par worker : %s", (forceWorkerWriter) => {
  const original = (window as Picker).showSaveFilePicker;
  const namespace = `essai-${crypto.randomUUID()}`;
  beforeEach(() => {
    delete (window as Picker).showSaveFilePicker;
  });
  afterEach(() => {
    delete (navigator as { canShare?: unknown }).canShare;
    delete (navigator as { share?: unknown }).share;
    (window as Picker).showSaveFilePicker = original;
    vi.restoreAllMocks();
  });
  const exportsLeft = async () => {
    const folder = await directory([namespace, "exports"]);
    let count = 0;
    for await (const _ of (folder as unknown as { keys(): AsyncIterable<string> }).keys()) count++;
    return count;
  };
  const write = async (platform: ReturnType<typeof createWebPlatform>) => {
    const output = await platform.createOutput("Mon film.mp4", "video/mp4");
    const writer = output?.stream.getWriter();
    await writer?.write({ position: 3, data: Uint8Array.of(4, 5) });
    await writer?.write({ position: 0, data: Uint8Array.of(1, 2, 3) });
    await writer?.close();
    return output;
  };

  it("partage le fichier écrit quand le partage est possible", async () => {
    const shared: File[] = [];
    Object.assign(navigator, {
      canShare: () => true,
      share: async (data: ShareData) => void shared.push(...(data.files ?? [])),
    });
    const output = await write(createWebPlatform({ namespace, forceWorkerWriter }));
    await output?.reveal();
    expect(shared.map((file) => [file.name, file.type])).toEqual([["Mon film.mp4", "video/mp4"]]);
    expect(new Uint8Array(await (shared[0] as File).arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3, 4, 5));
    await output?.discard();
    expect(await exportsLeft()).toBe(0);
  });

  it("sinon le télécharge sous le nom proposé", async () => {
    Object.assign(navigator, { canShare: () => false });
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const output = await write(createWebPlatform({ namespace, forceWorkerWriter }));
    await output?.reveal();
    expect(downloads).toEqual(["Mon film.mp4"]);
    await output?.discard();
  });

  it("copie un média par le même chemin", async () => {
    const platform = createWebPlatform({ namespace, forceWorkerWriter });
    const data = Uint8Array.from({ length: 9_000_000 }, (_, i) => i % 253);
    const key = await platform.storeMedia("gros.webm", new Blob([data]));
    expect(new Uint8Array(await (await platform.openMedia(key)).arrayBuffer())).toEqual(data);
  });
});

it("prévient si le navigateur refuse le stockage persistant", async () => {
  vi.spyOn(navigator.storage, "persisted").mockResolvedValue(false);
  vi.spyOn(navigator.storage, "persist").mockResolvedValue(false);
  const onNotPersisted = vi.fn();
  const platform = createWebPlatform({ namespace: `essai-${crypto.randomUUID()}`, onNotPersisted });
  await platform.projects.save(sampleProject());
  await platform.projects.save(sampleProject());
  await vi.waitFor(() => expect(onNotPersisted).toHaveBeenCalledTimes(1));
  vi.restoreAllMocks();
});

it("les services de la phase 2 échouent au lieu de faire semblant", async () => {
  const { unavailableServices } = await import("@shared/services.ts");
  const { AppError } = await import("@realmaker/contracts");
  const services = unavailableServices(AppError);
  await expect(services.recorder.start()).rejects.toBeInstanceOf(AppError);
  await expect(services.transcriber.modelStatus()).rejects.toBeInstanceOf(AppError);
  expect(() => services.subtitles.srt.parse("")).toThrow(AppError);
});
