/**
 * Format d'un projet RealMaker, tel qu'il est enregistré et échangé.
 *
 * Conventions :
 * - Tous les temps sont des entiers en MICROSECONDES (unité de WebCodecs), suffixe `Us`.
 * - Les intervalles sont semi-ouverts : [start, start + duration[.
 * - Les positions sont relatives au cadre : (0,0) en haut à gauche, (1,1) en bas à droite.
 * - Le projet ne contient jamais de média, seulement des références.
 */
import { z } from "zod";

export const SCHEMA_VERSION = 1;

/**
 * Dépassement admis à la fin d'une source. `sourceInUs` et `durationUs` sont arrondis à la microseconde,
 * l'erreur sur la durée étant multipliée par la vitesse : 2,5 µs au pire, à ×4.
 * Constante exprès : si elle suivait la vitesse, ralentir un clip valide pourrait le rendre invalide.
 */
export const SOURCE_TOLERANCE_US = 3;

const Id = z.string().min(1);
const TimeUs = z.int().nonnegative();
const DurationUs = z.int().positive();
const Unit = z.number().min(0).max(1);
const Signed = z.number().min(-1).max(1);
const Color = z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i, "Couleur attendue : #rrggbb ou #rrggbbaa");

export const CanvasSchema = z.object({
  /** Pixels ; pairs, car l'encodage 4:2:0 l'exige. */
  width: z.int().min(16).max(7680).multipleOf(2),
  height: z.int().min(16).max(7680).multipleOf(2),
  /** Fraction exacte : 29,97 i/s s'écrit { num: 30000, den: 1001 }. */
  fps: z.object({ num: z.int().positive(), den: z.int().positive() }),
  background: Color,
});

export const CANVAS_PRESETS = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
} as const;

export const MediaAssetSchema = z.object({
  id: Id,
  kind: z.enum(["video", "audio", "image"]),
  name: z.string(),
  /** Clé opaque, résolue uniquement par PlatformAdapter.openMedia. */
  storageKey: z.string().min(1),
  /** Sert à retrouver un fichier déplacé. */
  sizeBytes: z.int().nonnegative(),
  /** null pour une image. */
  durationUs: DurationUs.nullable(),
  /** Dimensions APRÈS rotation ; null pour un son. */
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  hasAudio: z.boolean(),
  /** Copie allégée pour l'aperçu. L'export lit toujours l'original. */
  proxyStorageKey: z.string().min(1).optional(),
  /** Mention à afficher pour une musique sous licence. */
  attribution: z.string().optional(),
});

export const TransformSchema = z.object({
  /** Centre de l'élément dans le cadre. */
  x: z.number(),
  y: z.number(),
  /** 1 = taille obtenue par `fit`. */
  scale: z.number().positive(),
  rotationDeg: z.number(),
  opacity: Unit,
  fit: z.enum(["contain", "cover"]),
});

export const EffectSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("brightness"), amount: Signed }),
  z.object({ type: z.literal("contrast"), amount: Signed }),
  z.object({ type: z.literal("saturation"), amount: Signed }),
  z.object({ type: z.literal("temperature"), amount: Signed }),
  z.object({ type: z.literal("blur"), amount: Unit }),
  z.object({ type: z.literal("sharpen"), amount: Unit }),
  z.object({ type: z.literal("vignette"), amount: Unit }),
  z.object({ type: z.literal("grain"), amount: Unit }),
]);

/**
 * Transition d'entrée, portée par le clip ENTRANT, dans [start, start + duration[ de celui-ci.
 * Les clips ne se chevauchent pas : le clip sortant est prolongé par la suite de sa source,
 * ou par sa dernière image si la source est épuisée. Sans clip contigu avant, on part du fond.
 */
export const TransitionSchema = z.object({
  type: z.enum(["crossfade", "fadeBlack", "slideLeft", "slideUp", "zoom"]),
  durationUs: DurationUs,
});

export const AudioSettingsSchema = z.object({
  /** Gain linéaire : 1 = inchangé. */
  volume: z.number().min(0).max(4),
  muted: z.boolean(),
  fadeInUs: TimeUs,
  fadeOutUs: TimeUs,
  denoise: z.boolean(),
});

const timing = { id: Id, startUs: TimeUs, durationUs: DurationUs };
const source = {
  mediaId: Id,
  /** Point d'entrée dans la source. */
  sourceInUs: TimeUs,
  /** Source consommée = durationUs × speed. La hauteur du son est conservée. */
  speed: z.number().min(0.25).max(4),
};
const visual = {
  transform: TransformSchema,
  /** Appliqués dans l'ordre du tableau. */
  effects: z.array(EffectSchema),
  transitionIn: TransitionSchema.optional(),
};

export const MediaClipSchema = z.object({
  type: z.literal("media"),
  ...timing,
  ...source,
  ...visual,
  audio: AudioSettingsSchema,
});

export const TextClipSchema = z.object({
  type: z.literal("text"),
  ...timing,
  ...visual,
  text: z.string(),
  style: z.object({
    fontFamily: z.string(),
    /** Fraction de la hauteur du cadre. */
    fontSize: z.number().positive().max(1),
    fontWeight: z.int().min(100).max(900),
    color: Color,
    align: z.enum(["left", "center", "right"]),
    animation: z.enum(["none", "fade", "rise", "typewriter"]),
  }),
});

export const AudioClipSchema = z.object({
  type: z.literal("audio"),
  ...timing,
  ...source,
  audio: AudioSettingsSchema,
});

export const CaptionWordSchema = z.object({ text: z.string().min(1), startUs: TimeUs, endUs: TimeUs });

/** Temps exprimés sur la timeline, pas dans le média source. */
export const CaptionCueSchema = z.object({
  ...timing,
  text: z.string(),
  /** Vide si le texte a été corrigé et que l'alignement est perdu. */
  words: z.array(CaptionWordSchema),
});

export const CaptionStyleSchema = z.object({
  preset: z.enum(["clean", "boxed", "karaoke"]),
  fontFamily: z.string(),
  fontSize: z.number().positive().max(1),
  color: Color,
  highlightColor: Color,
  backgroundColor: Color,
  /** Centre vertical du bloc de sous-titres. */
  y: Unit,
  maxLines: z.int().min(1).max(3),
});

const track = { id: Id, name: z.string(), hidden: z.boolean(), locked: z.boolean() };
export const TrackSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("visual"),
    ...track,
    clips: z.array(z.discriminatedUnion("type", [MediaClipSchema, TextClipSchema])),
  }),
  z.object({
    kind: z.literal("audio"),
    ...track,
    role: z.enum(["music", "voice", "effects"]),
    /** Baisse automatique de cette piste quand une voix est présente. 0 = désactivé. */
    ducking: Unit,
    clips: z.array(AudioClipSchema),
  }),
  z.object({
    kind: z.literal("captions"),
    ...track,
    /** Code BCP 47, ex. « fr ». */
    language: z.string().min(2),
    style: CaptionStyleSchema,
    clips: z.array(CaptionCueSchema),
  }),
]);

export const ProjectSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: Id,
    name: z.string().min(1),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    canvas: CanvasSchema,
    media: z.array(MediaAssetSchema),
    /** Ordre d'empilement : la première piste est au fond. */
    tracks: z.array(TrackSchema),
  })
  .superRefine((project, ctx) => {
    const fail = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: "custom", message, path });

    const ids = new Set<string>();
    const unique = (id: string, path: (string | number)[]) => {
      if (ids.has(id)) fail(`Identifiant en double : ${id}`, path);
      ids.add(id);
    };
    const media = new Map(project.media.map((m) => [m.id, m]));
    project.media.forEach((m, i) => {
      unique(m.id, ["media", i, "id"]);
      if (m.kind !== "image" && m.durationUs === null) fail("Durée requise", ["media", i, "durationUs"]);
      if (m.kind !== "audio" && (m.width === null || m.height === null))
        fail("Dimensions requises", ["media", i]);
    });

    project.tracks.forEach((t, ti) => {
      unique(t.id, ["tracks", ti, "id"]);
      let previousEnd = 0;
      t.clips.forEach((clip, ci) => {
        const path = ["tracks", ti, "clips", ci];
        unique(clip.id, [...path, "id"]);
        if (clip.startUs < previousEnd) fail("Clips non triés ou qui se chevauchent", path);
        previousEnd = clip.startUs + clip.durationUs;

        if ("transitionIn" in clip && clip.transitionIn && clip.transitionIn.durationUs > clip.durationUs)
          fail("Transition plus longue que le clip", [...path, "transitionIn"]);
        if ("audio" in clip && clip.audio.fadeInUs + clip.audio.fadeOutUs > clip.durationUs)
          fail("Fondus plus longs que le clip", [...path, "audio"]);
        if ("words" in clip) {
          let wordEnd = clip.startUs;
          for (const w of clip.words) {
            if (w.startUs < wordEnd || w.endUs < w.startUs || w.endUs > previousEnd)
              fail("Mots non triés ou hors du sous-titre", [...path, "words"]);
            wordEnd = w.endUs;
          }
        }

        if (!("mediaId" in clip)) return;
        const asset = media.get(clip.mediaId);
        if (!asset) return fail(`Média inconnu : ${clip.mediaId}`, [...path, "mediaId"]);
        if (clip.type === "audio" && !asset.hasAudio) fail("Média sans son", [...path, "mediaId"]);
        if (clip.type === "media" && asset.kind === "audio") fail("Média sans image", [...path, "mediaId"]);
        if (asset.durationUs !== null && clip.sourceInUs + clip.durationUs * clip.speed > asset.durationUs + SOURCE_TOLERANCE_US)
          fail("Le clip dépasse la fin de sa source", path);
      });
    });
  });

export type Canvas = z.infer<typeof CanvasSchema>;
export type MediaAsset = z.infer<typeof MediaAssetSchema>;
export type Transform = z.infer<typeof TransformSchema>;
export type Effect = z.infer<typeof EffectSchema>;
export type Transition = z.infer<typeof TransitionSchema>;
export type AudioSettings = z.infer<typeof AudioSettingsSchema>;
export type MediaClip = z.infer<typeof MediaClipSchema>;
export type TextClip = z.infer<typeof TextClipSchema>;
export type AudioClip = z.infer<typeof AudioClipSchema>;
export type CaptionCue = z.infer<typeof CaptionCueSchema>;
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;
export type Track = z.infer<typeof TrackSchema>;
export type Clip = Track["clips"][number];
export type Project = z.infer<typeof ProjectSchema>;
