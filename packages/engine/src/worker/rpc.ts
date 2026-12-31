/** Appels de fonctions, dans les deux sens, entre le fil principal et un worker. */
import { AppError, type AppErrorCode } from "@realmaker/contracts";
import { aborted, toAppError } from "../errors.ts";

/** Partie commune à Worker, à MessagePort et à l'intérieur d'un worker. */
export type Endpoint = {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
};

/** Fonctions offertes par un côté : un argument au plus, clonable. */
export type Api = { [name: string]: (argument: never) => unknown };
type Argument<F> = F extends (argument: infer A) => unknown ? A : never;
type Result<F> = F extends (argument: never) => infer R ? Awaited<R> : never;

type Message =
  | { kind: "call"; id: number; name: string; argument: unknown }
  | { kind: "result"; id: number; value: unknown }
  | { kind: "error"; id: number; code: AppErrorCode; message: string };

/** Objets à céder à l'autre côté au lieu de les copier. */
const transfers = new WeakMap<object, Transferable[]>();
export function transfer<T extends object>(value: T, list: Transferable[]): T {
  transfers.set(value, list);
  return value;
}
const listFor = (value: unknown) => (typeof value === "object" && value !== null && transfers.get(value)) || [];

export type Connection<Remote extends Api> = {
  call<Name extends keyof Remote & string>(name: Name, argument: Argument<Remote[Name]>): Promise<Result<Remote[Name]>>;
  /** Les appels en attente échouent avec `reason`, ABORTED par défaut. */
  close(reason?: AppError): void;
};

export function connect<Remote extends Api, Local extends Api>(endpoint: Endpoint, local: Local): Connection<Remote> {
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void }>();
  let lastId = 0;
  let closed = false;
  const send = (message: Message, transferable: Transferable[] = []) => {
    if (!closed) endpoint.postMessage(message, transferable);
  };

  const answer = async ({ id, name, argument }: Extract<Message, { kind: "call" }>) => {
    try {
      const handler = local[name] as ((argument: unknown) => unknown) | undefined;
      if (!handler) throw new AppError("INTERNAL", `Appel inconnu : ${name}`);
      const value = await handler(argument);
      send({ kind: "result", id, value }, listFor(value));
    } catch (error) {
      const { code, message } = toAppError(error);
      send({ kind: "error", id, code, message });
    }
  };

  const listener = ({ data }: MessageEvent<Message>) => {
    if (data.kind === "call") {
      void answer(data);
      return;
    }
    const call = pending.get(data.id);
    pending.delete(data.id);
    if (data.kind === "result") call?.resolve(data.value);
    else call?.reject(new AppError(data.code, data.message));
  };
  endpoint.addEventListener("message", listener);

  return {
    call: (name, argument) =>
      new Promise((resolve, reject) => {
        if (closed) return reject(aborted());
        const id = ++lastId;
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
        try {
          send({ kind: "call", id, name, argument }, listFor(argument));
        } catch (error) {
          pending.delete(id);
          reject(toAppError(error));
        }
      }),
    close(reason = aborted()) {
      closed = true;
      endpoint.removeEventListener("message", listener);
      for (const { reject } of pending.values()) reject(reason);
      pending.clear();
    },
  };
}
