/** Processus principal : fenêtre, sécurité, et branchement du service sur le système (ARCHITECTURE §7). */
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  powerSaveBlocker,
  protocol,
  session,
  shell,
} from "electron";
import { CHANNELS, type Result } from "../ipc.ts";
import { CSP } from "./csp.ts";
import { toAppError } from "./files.ts";
import { createService, type Service } from "./service.ts";

const ORIGIN = "app://realmaker/";
const RENDERER = join(import.meta.dirname, "../renderer");
const PRELOAD = join(import.meta.dirname, "../preload/preload.cjs");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const TOKEN = /^[0-9a-f-]{36}$/;

// Le bac à sable reste imposé, sauf demande explicite au lancement (essais sous un compte administrateur).
if (!app.commandLine.hasSwitch("no-sandbox")) app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let window: BrowserWindow | null = null;

async function serve(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = resolve(RENDERER, `.${decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)}`);
  if (url.host !== "realmaker" || !path.startsWith(RENDERER + sep)) return new Response(null, { status: 403 });
  try {
    return new Response(await readFile(path), {
      headers: {
        "content-type": TYPES[extname(path)] ?? "application/octet-stream",
        "content-security-policy": `${CSP}; frame-ancestors 'none'`,
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

const fromApp = (event: IpcMainInvokeEvent) =>
  event.sender === window?.webContents && event.senderFrame?.url.startsWith(ORIGIN) === true;

/** Aucune erreur ne traverse telle quelle : son message pourrait citer un chemin. */
function handle(channel: string, operation: (...args: unknown[]) => Promise<unknown>): void {
  ipcMain.handle(channel, async (event, ...args): Promise<Result<unknown>> => {
    if (!fromApp(event)) return { ok: false, code: "PERMISSION_DENIED" };
    try {
      return { ok: true, value: await operation(...args) };
    } catch (error) {
      return { ok: false, code: toAppError(error).code };
    }
  });
}

/**
 * Donne à la page un `File` lu à la demande sur le disque, sans copie ni chargement en mémoire : le protocole de
 * débogage remplit un champ de fichier. La page désigne une clé, jamais un chemin.
 */
let filling: Promise<unknown> = Promise.resolve();
function fillInput(service: Service, token: unknown, key: unknown): Promise<void> {
  const task = async () => {
    if (typeof token !== "string" || !TOKEN.test(token) || !window) throw new Error("Jeton refusé");
    const path = await service.mediaPath(key);
    const tool = window.webContents.debugger;
    if (!tool.isAttached()) tool.attach("1.3");
    try {
      const { result } = await tool.sendCommand("Runtime.evaluate", {
        expression: `document.querySelector('input[data-rm-bridge="${token}"]')`,
      });
      if (!result.objectId) throw new Error("Champ absent");
      await tool.sendCommand("DOM.setFileInputFiles", { files: [path], objectId: result.objectId });
    } finally {
      // Un autre fichier peut être en attente : ne détacher qu'à la fin de la file.
      if (filling === current) tool.detach();
    }
  };
  const current: Promise<void> = filling.then(task, task);
  filling = current.catch(() => {});
  return current;
}

async function start(): Promise<void> {
  const service = createService({
    dataDirectory: app.getPath("userData"),
    projectDirectory: () => join(app.getPath("documents"), "RealMaker"),
    async chooseMedia(extensions) {
      if (!window) return [];
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "Médias", extensions }],
      });
      return canceled ? [] : filePaths;
    },
    async chooseOutput(suggestedName, extension) {
      if (!window) return null;
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        defaultPath: join(app.getPath("videos"), suggestedName),
        filters: [{ name: "Vidéo", extensions: [extension] }],
      });
      return canceled || !filePath ? null : filePath;
    },
    showFile: (path) => shell.showItemInFolder(path),
    preventSleep: () => powerSaveBlocker.start("prevent-app-suspension"),
    allowSleep: (id) => powerSaveBlocker.stop(id),
  });
  for (const [name, channel] of Object.entries(CHANNELS)) {
    if (name === "fillInput") handle(channel, (token, key) => fillInput(service, token, key));
    else handle(channel, service.handlers[name as keyof typeof service.handlers]);
  }

  protocol.handle("app", serve);
  // Rien ne sort de l'application : toute autre adresse est coupée, même si la page essayait.
  session.defaultSession.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: !/^(app|blob|data|devtools):/.test(url) }),
  );
  // Le correcteur télécharge sinon ses dictionnaires chez un tiers, même désactivé dans la fenêtre.
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerDictionaryDownloadURL(`${ORIGIN}dictionnaires/`);
  if (process.platform !== "darwin") session.defaultSession.setSpellCheckerLanguages([]);
  // Micro et caméra arriveront avec la fonction qui en a besoin.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  // Sous Windows, les raccourcis de saisie fonctionnent sans menu ; macOS en a besoin.
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);

  const open = async () => {
    window = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 360,
      minHeight: 480,
      title: "RealMaker",
      webPreferences: {
        preload: PRELOAD,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false,
      },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    window.webContents.on("render-process-gone", () => void service.release());
    window.on("closed", () => {
      window = null;
      void service.release();
    });
    await window.loadURL(`${ORIGIN}index.html`);
  };

  app.on("second-instance", () => {
    window?.restore();
    window?.focus();
  });
  app.on("activate", () => {
    if (!window) void open();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  // La dernière sauvegarde part à la fermeture de la fenêtre : attendre qu'elle soit écrite.
  let flushed = false;
  app.on("will-quit", (event) => {
    if (flushed) return;
    event.preventDefault();
    void service.dispose().finally(() => {
      flushed = true;
      // `quit` ne repart pas depuis une fermeture suspendue : tout est écrit, sortir.
      app.exit(0);
    });
  });
  await open();
}

/**
 * Une seule instance : deux écrivains sur les mêmes fichiers se gêneraient. Windows met un instant à libérer le verrou
 * d'une application qui vient de planter : réessayer un peu, sinon la relance se fermerait sans rien dire.
 */
async function lockInstance(): Promise<boolean> {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await new Promise((done) => setTimeout(done, 400));
    if (app.requestSingleInstanceLock()) return true;
  }
  return false;
}
void lockInstance().then((locked) => (locked ? app.whenReady().then(start) : app.quit()));
