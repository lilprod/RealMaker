/** `PlatformAdapter` du web : médias copiés dans OPFS, projets dans IndexedDB. */
import { AppError, type MediaAsset, type PickedFile, type PlatformAdapter } from "@realmaker/contracts";
import { toAppError } from "./errors.ts";
import { createFile, directory, type FileWriter, handleWriter } from "./opfs.ts";
import { createProjectRepository } from "./projects.ts";

export type WebPlatformOptions = {
  /** Nom de la base et du dossier OPFS ; distinct dans les essais. */
  namespace?: string;
  /** Appelé une fois si le navigateur refuse de garantir la conservation des données. */
  onNotPersisted?: () => void;
  /** Pour les essais du chemin de secours d'écriture. */
  forceWorkerWriter?: boolean;
};

type SaveFilePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle & { remove?: () => Promise<void> }>;

const KEY = /^opfs:([0-9a-f-]{36}(?:\.[a-z0-9]{1,8})?)$/;
/** Les exports temporaires plus anciens sont supprimés au démarrage ; les récents peuvent servir à un autre onglet. */
const EXPORT_MAX_AGE_MS = 24 * 3600 * 1000;
const PATTERNS: Record<MediaAsset["kind"], string> = { video: "video/*", audio: "audio/*", image: "image/*" };

const extensionOf = (name: string) => /\.[a-z0-9]{1,8}$/i.exec(name)?.[0].toLowerCase() ?? "";

export function createWebPlatform({
  namespace = "realmaker",
  onNotPersisted,
  forceWorkerWriter = false,
}: WebPlatformOptions = {}): PlatformAdapter {
  const mediaPath = [namespace, "media"];
  const exportPath = [namespace, "exports"];

  let persistence: Promise<void> | undefined;
  /** Demandé au premier enregistrement, pas à l'ouverture de la page : Firefox affiche une question. */
  const persist = () => {
    persistence ??= (async () => {
      const storage = navigator.storage;
      if ((await storage.persisted?.()) || (await storage.persist?.())) return;
      onNotPersisted?.();
    })().catch(() => {});
    return persistence;
  };

  const storeMedia = async (name: string, data: Blob): Promise<string> => {
    void persist();
    const file = `${crypto.randomUUID()}${extensionOf(name)}`;
    let writer: FileWriter | undefined;
    try {
      writer = await createFile([...mediaPath, file], forceWorkerWriter);
      await writer.write(0, data);
      await writer.close();
    } catch (error) {
      await writer?.abort().catch(() => {});
      await (await directory(mediaPath)).removeEntry(file).catch(() => {});
      throw toAppError(error);
    }
    return `opfs:${file}`;
  };

  void removeOldExports(exportPath);
  const projects = createProjectRepository(namespace);

  return {
    kind: "web",
    projects: {
      ...projects,
      save(project) {
        void persist();
        return projects.save(project);
      },
    },
    storeMedia,

    async openMedia(storageKey) {
      const file = KEY.exec(storageKey)?.[1];
      if (!file) throw new AppError("MEDIA_NOT_FOUND", "Clé inconnue");
      try {
        return await (await (await directory(mediaPath)).getFileHandle(file)).getFile();
      } catch (error) {
        throw toAppError(error, "MEDIA_NOT_FOUND");
      }
    },

    async pickMedia(accept) {
      // Le sélecteur s'ouvre tout de suite : le navigateur exige le geste de l'utilisateur.
      const files = await pickFiles(accept.map((kind) => PATTERNS[kind]).join(","));
      const picked: PickedFile[] = [];
      try {
        for (const file of files) picked.push({ storageKey: await storeMedia(file.name, file), name: file.name, file });
      } catch (error) {
        const folder = await directory(mediaPath);
        await Promise.all(picked.map((item) => folder.removeEntry(item.storageKey.slice(5)).catch(() => {})));
        throw error;
      }
      return picked;
    },

    async createOutput(suggestedName, mimeType) {
      const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
      if (picker) {
        try {
          return await pickedOutput(picker, suggestedName, mimeType);
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") return null;
          // Sélecteur interdit (page intégrée, geste expiré) : passer par le fichier temporaire.
        }
      }
      return temporaryOutput(exportPath, suggestedName, mimeType, forceWorkerWriter);
    },

    async keepAwake() {
      type Lock = { release(): Promise<void> };
      const wakeLock = (navigator as { wakeLock?: { request(type: "screen"): Promise<Lock> } }).wakeLock;
      if (!wakeLock) return () => {};
      let lock: Lock | undefined;
      let released = false;
      const acquire = async () => {
        lock = await wakeLock.request("screen").catch(() => undefined);
        if (released) await lock?.release().catch(() => {});
      };
      // Le verrou tombe quand la page est masquée : le reprendre au retour.
      const onVisible = () => {
        if (document.visibilityState === "visible") void acquire();
      };
      document.addEventListener("visibilitychange", onVisible);
      await acquire();
      return () => {
        released = true;
        document.removeEventListener("visibilitychange", onVisible);
        void lock?.release().catch(() => {});
      };
    },
  };
}

function pickFiles(accept: string): Promise<File[]> {
  // Un sélecteur précédent resté sans réponse est retiré.
  document.querySelector("input[data-rm-picker]")?.remove();
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = accept;
  input.hidden = true;
  input.dataset.rmPicker = "";
  // Dans la page : iOS peut sinon ne jamais signaler le choix.
  document.body.append(input);
  return new Promise((resolve) => {
    const done = () => {
      input.remove();
      resolve([...(input.files ?? [])]);
    };
    input.addEventListener("change", done, { once: true });
    input.addEventListener("cancel", done, { once: true });
    input.click();
  });
}

function sink(writer: FileWriter, onClose?: () => Promise<void>) {
  return new WritableStream<{ position: number; data: Uint8Array }>({
    async write({ position, data }) {
      await writer.write(position, data as Uint8Array<ArrayBuffer>).catch((error) => {
        throw toAppError(error);
      });
    },
    async close() {
      try {
        await writer.close();
        await onClose?.();
      } catch (error) {
        throw toAppError(error);
      }
    },
    abort: () => writer.abort().catch(() => {}),
  });
}

/** Chrome et Edge : l'utilisateur choisit la destination, le fichier s'y écrit directement. */
async function pickedOutput(picker: SaveFilePicker, suggestedName: string, mimeType: string) {
  const handle = await picker({
    suggestedName,
    types: [{ description: "Video", accept: { [mimeType]: [extensionOf(suggestedName)] } }],
  });
  const writable = await handle.createWritable();
  let file: File | undefined;
  const stream = sink(handleWriter(writable), async () => {
    file = await handle.getFile();
  });
  return {
    stream,
    async reveal() {
      if (file) await share(new File([file], handle.name, { type: mimeType }), handle.name);
    },
    async discard() {
      await stream.abort().catch(() => {});
      // Un fichier vide vient d'être créé par le sélecteur. Un fichier plein existait avant : le garder.
      const existing = await handle.getFile().catch(() => undefined);
      if (existing?.size === 0) await handle.remove?.().catch(() => {});
    },
  };
}

/** Safari et Firefox : fichier temporaire dans OPFS, puis partage ou téléchargement. */
async function temporaryOutput(path: string[], suggestedName: string, mimeType: string, forceWorker: boolean) {
  const name = `${crypto.randomUUID()}${extensionOf(suggestedName)}`;
  let writer: FileWriter;
  try {
    writer = await createFile([...path, name], forceWorker);
  } catch (error) {
    throw toAppError(error);
  }
  let file: File | undefined;
  const stream = sink(writer, async () => {
    // Préparé ici : au moment du clic, le partage doit partir sans attendre.
    const stored = await (await (await directory(path)).getFileHandle(name)).getFile();
    file = new File([stored], suggestedName, { type: mimeType });
  });
  return {
    stream,
    async reveal() {
      if (file) await share(file, suggestedName);
    },
    async discard() {
      await stream.abort().catch(() => {});
      await writer.abort().catch(() => {});
      await (await directory(path)).removeEntry(name).catch(() => {});
    },
  };
}

/** Feuille de partage si elle accepte la vidéo (sur iPhone : « Enregistrer la vidéo »), sinon téléchargement. */
async function share(file: File, name: string): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (error) {
      // Feuille refermée par l'utilisateur : ce n'est pas une erreur.
      if (error instanceof Error && error.name === "AbortError") return;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Le téléchargement démarre après le clic : libérer l'adresse bien plus tard.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function removeOldExports(path: string[]): Promise<void> {
  try {
    const folder = await directory(path);
    const entries = (folder as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values();
    for await (const handle of entries) {
      const file = await handle.getFile();
      if (Date.now() - file.lastModified > EXPORT_MAX_AGE_MS) await folder.removeEntry(handle.name);
    }
  } catch {
    // Ménage facultatif : un fichier verrouillé ou un stockage indisponible sera traité plus tard.
  }
}
