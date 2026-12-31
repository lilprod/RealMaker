/**
 * Compose l'image du projet à un instant donné. L'aperçu et l'export utilisent cette classe et aucune autre :
 * c'est ce qui rend leurs images identiques.
 */
import { AppError, type Canvas, type MediaAsset, type MediaClip, type Project } from "@realmaker/contracts";
import { decodeImage } from "../media/image.ts";
import { MediaPool, type OpenMedia } from "../media/pool.ts";
import { assetsById, clipIndexAt, sourceTimeUs, visibleTracks } from "../timeline.ts";
import { Compositor, type Layer } from "./compositor.ts";
import { FrameCursor } from "./frame-cursor.ts";

/** Le clip suivant commence à être décodé à l'avance, pour que la coupe ne fige pas l'aperçu. */
const PREPARE_US = 1_000_000;

type OpenClip = { trackId: string; clip: MediaClip; source: FrameCursor | ImageSource };

/** Même interface que FrameCursor, pour une image fixe. */
class ImageSource {
  readonly asset: MediaAsset;
  readonly #pool: MediaPool;
  #bitmap: Promise<ImageBitmap> | null = null;

  constructor(pool: MediaPool, asset: MediaAsset) {
    this.#pool = pool;
    this.asset = asset;
  }

  async frameAt(_sourceUs: number): Promise<ImageBitmap> {
    this.#bitmap ??= this.#pool.openFile(this.asset).then((file) => decodeImage(file));
    try {
      return await this.#bitmap;
    } catch (error) {
      this.#bitmap = null; // Le fichier peut être retrouvé ensuite.
      throw error;
    }
  }

  close(): void {
    this.#bitmap?.then(
      (bitmap) => bitmap.close(),
      () => {},
    );
  }
}

export class SceneRenderer {
  readonly #pool: MediaPool;
  readonly #compositor: Compositor;
  #project: Project;
  #assets: ReadonlyMap<string, MediaAsset>;
  /** Clips en cours de lecture ou préparés, par identifiant de clip. */
  readonly #open = new Map<string, OpenClip>();
  #disposed = false;

  constructor(project: Project, openMedia: OpenMedia, size: Pick<Canvas, "width" | "height"> = project.canvas) {
    this.#pool = new MediaPool(openMedia);
    this.#compositor = new Compositor(size);
    this.#project = project;
    this.#assets = assetsById(project);
  }

  get canvas(): OffscreenCanvas {
    return this.#compositor.canvas;
  }

  get contextLost(): boolean {
    return this.#compositor.contextLost;
  }

  /** Les fichiers et décodeurs encore utiles restent ouverts : un réglage de clip ne relance pas le décodage. */
  setProject(project: Project): void {
    this.#project = project;
    this.#assets = assetsById(project);
    this.#compositor.resize(project.canvas);
    for (const [id, open] of this.#open) {
      if (this.#isCurrent(open.source)) continue;
      open.source.close();
      this.#open.delete(id);
    }
  }

  /** Un seul appel à la fois. L'image est dans `canvas` jusqu'au retour à la boucle d'événements. */
  async render(timeUs: number): Promise<void> {
    if (this.#disposed) throw new AppError("INTERNAL", "Rendu fermé");
    const project = this.#project;
    const used = new Set<string>();
    const layers = await Promise.all(
      visibleTracks(project).map(async ({ id, clips }): Promise<Layer | null> => {
        const index = clipIndexAt(clips, timeUs);
        const clip = clips[index];
        const present = clip !== undefined && clip.startUs <= timeUs;
        const next = present ? clips[index + 1] : clip;
        // Dans cet ordre : le clip présent peut reprendre le décodeur du précédent.
        const source = present && clip.type === "media" ? this.#sourceOf(id, clip, used) : null;
        if (next?.type === "media" && next.startUs - timeUs < PREPARE_US) this.#prepare(id, next, clip, used);
        if (!source || clip?.type !== "media") return null;
        const image = await source.frameAt(sourceTimeUs(clip, timeUs));
        return image && { image, fit: clip.transform.fit };
      }),
    ).finally(() => this.#closeExcept(used));
    if (this.#disposed) throw new AppError("ABORTED", "Rendu fermé");
    this.#compositor.draw(
      project.canvas.background,
      layers.filter((layer) => layer !== null),
    );
  }

  #sourceOf(trackId: string, clip: MediaClip, used: Set<string>): OpenClip["source"] {
    used.add(clip.id);
    const known = this.#open.get(clip.id);
    if (known?.source.asset.id === clip.mediaId) {
      known.clip = clip;
      return known.source;
    }
    if (known) {
      known.source.close();
      this.#open.delete(clip.id);
    }
    // Clip divisé : la seconde moitié continue la lecture de la première, sans nouveau décodeur.
    for (const [id, open] of this.#open) {
      if (open.trackId !== trackId || used.has(id) || !continues(open.clip, clip)) continue;
      this.#open.delete(id);
      this.#open.set(clip.id, { ...open, clip });
      return open.source;
    }
    const asset = this.#assets.get(clip.mediaId);
    if (!asset) throw new AppError("INVALID_PROJECT", `Média inconnu : ${clip.mediaId}`);
    const source = asset.kind === "image" ? new ImageSource(this.#pool, asset) : new FrameCursor(this.#pool, asset);
    this.#open.set(clip.id, { trackId, clip, source });
    return source;
  }

  #prepare(trackId: string, next: MediaClip, current: { id: string } | undefined, used: Set<string>): void {
    const running = current && this.#open.get(current.id);
    if (running && continues(running.clip, next)) return;
    const isNew = !this.#open.has(next.id);
    const source = this.#sourceOf(trackId, next, used);
    // Une erreur réapparaîtra à l'affichage du clip.
    if (isNew) source.frameAt(next.sourceInUs).catch(() => {});
  }

  /** Faux si le média a été retiré du projet, ou si son fichier a changé de place. */
  #isCurrent({ asset }: OpenClip["source"]): boolean {
    return this.#assets.get(asset.id)?.storageKey === asset.storageKey;
  }

  #closeExcept(used: ReadonlySet<string>): void {
    for (const [id, open] of this.#open) {
      if (used.has(id)) continue;
      open.source.close();
      this.#open.delete(id);
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#closeExcept(new Set());
    this.#pool.dispose();
    this.#compositor.dispose();
  }
}

/** `next` reprend la source là où `previous` s'arrête, à une demi-seconde près. */
function continues(previous: MediaClip, next: MediaClip): boolean {
  const jumpUs = next.sourceInUs - sourceTimeUs(previous, previous.startUs + previous.durationUs);
  return next.id !== previous.id && next.mediaId === previous.mediaId && jumpUs > -10 && jumpUs < 500_000;
}
