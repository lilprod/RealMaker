import { AppError } from "@realmaker/contracts";
import type { ClientApi, HostApi } from "./host.ts";
import { type Connection, connect } from "./rpc.ts";

export type Host = Pick<Connection<HostApi>, "call"> & { terminate(): void };
/** Remplaçable : les tests font tourner le même code sur leur fil, pour compter les images ouvertes. */
export type SpawnHost = (local: ClientApi) => Host;

export const spawnWorker: SpawnHost = (local) => {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "realmaker-engine" });
  const connection = connect<HostApi, ClientApi>(worker, local);
  const terminate = (reason?: AppError) => {
    connection.close(reason);
    worker.terminate();
  };
  // Script introuvable ou refusé : sans cela, les appels attendraient sans fin.
  worker.addEventListener("error", () => terminate(new AppError("INTERNAL", "Worker en échec")), { once: true });
  return { call: connection.call, terminate };
};
