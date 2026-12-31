/**
 * Position de lecture, hors de React : elle change à chaque image et ne doit relancer aucun rendu.
 * Les composants qui l'affichent écrivent directement dans le DOM.
 */
import { AppError, type PreviewPlayer } from "@realmaker/contracts";

/** `player` : le lecteur avance ; `user` : déplacement demandé ; `scroll` : la timeline a défilé. */
export type TimeSource = "player" | "user" | "scroll";
type TimeListener = (timeUs: number, source: TimeSource) => void;

export type Playback = ReturnType<typeof createPlayback>;

export function createPlayback(preview: PreviewPlayer, onError: (error: unknown) => void) {
  let timeUs = 0;
  let durationUs = 0;
  let playing = false;
  const timeListeners = new Set<TimeListener>();
  const playingListeners = new Set<() => void>();

  const emit = (source: TimeSource) => {
    for (const listener of timeListeners) listener(timeUs, source);
  };
  const setPlaying = (next: boolean) => {
    if (playing === next) return;
    playing = next;
    for (const listener of playingListeners) listener();
  };
  const fail = (error: unknown) => {
    // Un déplacement plus récent annule le précédent : ce n'est pas une erreur.
    if (!(error instanceof AppError && error.code === "ABORTED")) onError(error);
  };
  const pause = () => {
    if (!playing) return;
    preview.pause();
    setPlaying(false);
  };
  const seek = (target: number, source: TimeSource = "user"): Promise<void> => {
    timeUs = Math.round(Math.min(durationUs, Math.max(0, target)));
    emit(source);
    return preview.seek(timeUs).catch(fail);
  };
  const play = async () => {
    if (playing || durationUs === 0) return;
    if (timeUs >= durationUs) await seek(0);
    setPlaying(true);
    await preview.play().catch((error) => {
      setPlaying(false);
      fail(error);
    });
  };

  return {
    time: () => timeUs,
    duration: () => durationUs,
    playing: () => playing,
    seek,
    play,
    pause,
    toggle: () => (playing ? pause() : void play()),
    setDuration(next: number) {
      durationUs = next;
      if (next === 0) pause();
      if (timeUs > next) timeUs = next;
      emit("player");
    },
    /** À appeler au montage ; renvoie la fonction de libération. */
    connect() {
      const unsubscribe = preview.onTime((next) => {
        timeUs = Math.min(durationUs, next);
        emit("player");
        if (playing && next >= durationUs) pause();
      });
      const offError = preview.onError((error) => {
        // Le lecteur s'est déjà mis en pause.
        setPlaying(false);
        fail(error);
      });
      return () => {
        pause();
        unsubscribe();
        offError();
      };
    },
    onTime(listener: TimeListener) {
      timeListeners.add(listener);
      return () => {
        timeListeners.delete(listener);
      };
    },
    onPlaying(listener: () => void) {
      playingListeners.add(listener);
      return () => {
        playingListeners.delete(listener);
      };
    },
  };
}
