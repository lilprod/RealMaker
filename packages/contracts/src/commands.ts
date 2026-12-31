/**
 * Seule façon de modifier un projet. L'interface émet des commandes ; `core` les applique,
 * valide le résultat et gère l'historique. Aucun autre module ne modifie un Project.
 */
import type {
  AudioSettings, Canvas, CaptionCue, CaptionStyle, Clip, Effect, MediaAsset, Project, TextClip, Track, Transform, Transition,
} from "./project.ts";

export type ClipPatch = {
  transform?: Partial<Transform>;
  effects?: Effect[];
  /** null supprime la transition. */
  transitionIn?: Transition | null;
  audio?: Partial<AudioSettings>;
  /** Garde l'extrait source et adapte la durée. Refusé si le clip suivant gêne : le décaler dans le même `batch`. */
  speed?: number;
  text?: string;
  textStyle?: Partial<TextClip["style"]>;
};

export type Command =
  | { type: "project.rename"; name: string }
  | { type: "canvas.set"; canvas: Canvas }
  | { type: "media.add"; asset: MediaAsset }
  /** Supprime aussi les clips qui utilisent ce média. */
  | { type: "media.remove"; mediaId: string }
  /** Nouvelle clé d'un fichier déplacé, ou copie allégée prête. */
  | { type: "media.relink"; mediaId: string; storageKey?: string; proxyStorageKey?: string }
  | { type: "track.add"; track: Track; index: number }
  | { type: "track.remove"; trackId: string }
  | { type: "track.move"; trackId: string; index: number }
  | { type: "track.update"; trackId: string; patch: { name?: string; hidden?: boolean; locked?: boolean; ducking?: number } }
  | { type: "clip.insert"; trackId: string; clip: Clip }
  | { type: "clip.move"; clipId: string; trackId: string; startUs: number }
  /** Déplace un bord ; le point d'entrée dans la source suit le bord gauche. */
  | { type: "clip.trim"; clipId: string; edge: "start" | "end"; toUs: number }
  /** `newClipId` désigne la partie droite. */
  | { type: "clip.split"; clipId: string; atUs: number; newClipId: string }
  /** ripple = referme le trou laissé, sur cette piste seulement. */
  | { type: "clip.remove"; clipId: string; ripple: boolean }
  | { type: "clip.update"; clipId: string; patch: ClipPatch }
  | { type: "captions.replace"; trackId: string; cues: CaptionCue[]; language: string }
  | { type: "captions.editText"; clipId: string; text: string }
  | { type: "captions.style"; trackId: string; patch: Partial<CaptionStyle> }
  /** Plusieurs commandes en une seule étape d'annulation : tout passe ou rien. Seul le résultat final est validé. */
  | { type: "batch"; label: string; commands: Command[] };

export interface EditorStore {
  getProject(): Project;
  /**
   * Met à jour `updatedAt`.
   * Lève AppError("INVALID_COMMAND") sans rien modifier si le résultat est invalide.
   * Deux appels successifs avec la même mergeKey forment une seule étape d'annulation (glissement d'un curseur).
   */
  dispatch(command: Command, options?: { mergeKey?: string }): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(listener: (project: Project) => void): () => void;
}
