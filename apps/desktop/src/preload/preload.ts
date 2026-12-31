/** Seule porte entre la page et le système : une fonction par opération, rien de générique. */
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { CHANNELS, type PreloadApi } from "../ipc.ts";

const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args);

const operations = Object.fromEntries(
  Object.entries(CHANNELS)
    .filter(([name]) => name !== "registerPath")
    .map(([name, channel]) => [name, call(channel)]),
);

contextBridge.exposeInMainWorld("realmaker", {
  ...operations,
  // La page ne peut pas désigner un chemin : il est lu ici, sur un fichier que l'utilisateur a réellement fourni.
  async registerFile(file: File) {
    const path = webUtils.getPathForFile(file);
    return path ? ipcRenderer.invoke(CHANNELS.registerPath, path) : { ok: true, value: null };
  },
} as PreloadApi);
