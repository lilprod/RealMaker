import { AppError } from "@realmaker/contracts";
import { aborted } from "../errors.ts";

/**
 * Attend une étape de l'export, sans rester bloqué si elle ne finit jamais : annulation, ou encodeur mort sans
 * prévenir (cas d'iOS quand l'application passe à l'arrière-plan).
 * Une seule étape à la fois. `Promise.race` avec une promesse durable retiendrait chaque étape en mémoire.
 */
export class Guard {
  readonly #signal: AbortSignal | undefined;
  readonly #timer: ReturnType<typeof setInterval>;
  #interrupt: ((error: AppError) => void) | null = null;
  #idleTicks = 0;

  constructor(signal: AbortSignal | undefined, stallSeconds = 30) {
    this.#signal = signal;
    signal?.addEventListener("abort", this.#onAbort);
    // Compte des battements, pas une durée : une application suspendue puis reprise n'est pas en panne.
    this.#timer = setInterval(() => {
      if (this.#interrupt && ++this.#idleTicks >= stallSeconds)
        this.#interrupt(new AppError("INTERNAL", "L'encodage ne progresse plus"));
    }, 1000);
  }

  readonly #onAbort = () => this.#interrupt?.(aborted());

  wait<T>(step: Promise<T>): Promise<T> {
    if (this.#signal?.aborted) {
      step.catch(() => {});
      return Promise.reject(aborted());
    }
    this.#idleTicks = 0;
    return new Promise<T>((resolve, reject) => {
      this.#interrupt = reject;
      step.then(resolve, reject);
    }).finally(() => {
      this.#interrupt = null;
    });
  }

  dispose(): void {
    clearInterval(this.#timer);
    this.#signal?.removeEventListener("abort", this.#onAbort);
  }
}
