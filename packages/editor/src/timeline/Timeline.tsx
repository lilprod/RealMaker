/**
 * Seuls les clips et graduations proches de la zone visible sont dans le DOM. La tête de lecture et le
 * défilement qui la suit sont écrits directement dans le DOM, sans rendu React.
 * Sur téléphone, la tête de lecture reste au centre et la timeline défile dessous.
 */
import type { Clip, EditorStore, MediaAsset, Project, Track } from "@realmaker/contracts";
import { IconButton } from "@realmaker/ui";
import {
  type MouseEvent,
  memo,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Playback, TimeSource } from "../editor/playback.ts";
import { formatTime, type Key, useI18n } from "../i18n/index.tsx";
import { Icon, type IconName } from "../icons.tsx";
import type { Thumbnails } from "../thumbnails.ts";
import { ClipView } from "./ClipView.tsx";
import { useClipGestures } from "./gestures.ts";
import { clipEnd, projectDurationUs, SECOND_US } from "./ops.ts";

/** Largeur de la colonne des noms de pistes sur ordinateur, en pixels. */
const LABEL_PX = 96;
const GUTTER_PX = 24;
const TAIL_PX = 240;
/** La zone rendue change par paliers : défiler ne relance React qu'au passage d'un palier. */
const CHUNK_PX = 512;
const MIN_PPS = 4;
const MAX_PPS = 400;
const TICK_SECONDS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const MIN_TICK_PX = 64;
const SCROLL_QUIET_MS = 150;

type View = { from: number; to: number };

function trackLabel(track: Track, mainId: string | undefined): { key: Key; icon: IconName } {
  if (track.kind === "captions") return { key: "track.captions", icon: "captions" };
  if (track.kind === "audio") return { key: `track.${track.role}`, icon: "music" };
  return track.id === mainId ? { key: "track.video", icon: "film" } : { key: "track.titles", icon: "text" };
}

/** Sous-titres en haut, puis l'image (le dessus d'abord), puis le son. */
function displayOrder(tracks: readonly Track[]): Track[] {
  const of = (kind: Track["kind"]) => tracks.filter((t) => t.kind === kind);
  return [...of("captions"), ...of("visual").reverse(), ...of("audio")];
}

/** Indices utiles d'une piste triée : recherche du premier clip qui finit après `fromUs`. */
function visibleClips(clips: readonly Clip[], fromUs: number, toUs: number, keep: (string | null)[]): Clip[] {
  let low = 0;
  let high = clips.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (clipEnd(clips[middle] as Clip) <= fromUs) low = middle + 1;
    else high = middle;
  }
  const visible: Clip[] = [];
  for (let i = low; i < clips.length && (clips[i] as Clip).startUs < toUs; i++) visible.push(clips[i] as Clip);
  // Le clip sélectionné ou glissé reste présent : il porte le focus ou le geste.
  for (const clip of clips) if (keep.includes(clip.id) && !visible.includes(clip)) visible.push(clip);
  return visible;
}

type RowProps = {
  track: Track;
  label: Key;
  icon: IconName;
  media: readonly MediaAsset[];
  view: View;
  pps: number;
  padLeft: number;
  compact: boolean;
  /** Piste principale, plus haute que les autres. */
  main: boolean;
  selectedId: string | null;
  pinnedId: string | null;
  thumbnails: Thumbnails;
  onSelect: (clipId: string) => void;
};

const TrackRow = memo(function TrackRow(props: RowProps) {
  const { track, label, icon, media, view, pps, padLeft, compact, selectedId, pinnedId, thumbnails } = props;
  const { t } = useI18n();
  const toUs = (px: number) => ((px - padLeft) * SECOND_US) / pps;
  return (
    // biome-ignore lint/a11y/useSemanticElements: un groupe nommé, pas un jeu de champs de formulaire
    <div
      className={props.main ? "rm-ed-row rm-ed-row-main" : "rm-ed-row"}
      role="group"
      aria-label={t(label)}
      data-track={track.id}
      data-track-kind={track.kind}
    >
      <span className="rm-ed-row-label" aria-hidden="true">
        <Icon name={icon} />
        {compact ? null : <span>{t(label)}</span>}
      </span>
      {visibleClips(track.clips, toUs(view.from), toUs(view.to), [selectedId, pinnedId]).map((clip) => (
        <ClipView
          key={clip.id}
          clip={clip}
          asset={"mediaId" in clip ? media.find((m) => m.id === clip.mediaId) : undefined}
          trackKind={track.kind}
          left={padLeft + (clip.startUs * pps) / SECOND_US}
          width={Math.max(2, (clip.durationUs * pps) / SECOND_US)}
          selected={clip.id === selectedId}
          locked={track.locked}
          thumbnails={thumbnails}
          onSelect={props.onSelect}
        />
      ))}
    </div>
  );
});

export type TimelineProps = {
  project: Project;
  store: EditorStore;
  playback: Playback;
  thumbnails: Thumbnails;
  compact: boolean;
  /** Pixels par seconde. */
  pps: number;
  onZoom: (pps: number) => void;
  selectedId: string | null;
  onSelect: (clipId: string | null) => void;
  onError: (error: unknown) => void;
};

export const Timeline = memo(function Timeline(props: TimelineProps) {
  const { project, store, playback, thumbnails, compact, pps, onZoom, selectedId, onSelect } = props;
  const { t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<View>({ from: -CHUNK_PX, to: 4 * CHUNK_PX });
  const [pinnedId, setPinned] = useState<string | null>(null);
  const expectedScroll = useRef(0);
  const scrolledAt = useRef(Number.NEGATIVE_INFINITY);
  const anchor = useRef<{ timeUs: number; offset: number } | null>(null);

  const padLeft = compact ? width / 2 : LABEL_PX + GUTTER_PX;
  const padRight = compact ? width / 2 : TAIL_PX;
  const durationUs = projectDurationUs(project);
  const contentWidth = padLeft + (durationUs * pps) / SECOND_US + padRight;

  const zoom = useCallback(
    (next: number, clientX?: number) => {
      const element = scroller.current;
      if (element && clientX !== undefined && !compact) {
        const offset = clientX - element.getBoundingClientRect().left;
        anchor.current = { timeUs: ((element.scrollLeft + offset - padLeft) * SECOND_US) / pps, offset };
      }
      onZoom(Math.min(MAX_PPS, Math.max(MIN_PPS, next)));
    },
    [compact, padLeft, pps, onZoom],
  );

  const { active, suppressClick } = useClipGestures({
    scroller,
    guide,
    store,
    playback,
    pps,
    padLeft,
    onSelect,
    onPin: setPinned,
    onZoom: zoom,
    onError: props.onError,
  });

  const updateView = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const from = Math.floor(element.scrollLeft / CHUNK_PX) * CHUNK_PX - CHUNK_PX;
    const to = from + element.clientWidth + 2 * CHUNK_PX;
    setView((previous) => (previous.from === from && previous.to === to ? previous : { from, to }));
  }, []);

  const sync = (source: TimeSource) => {
    const element = scroller.current;
    if (!element) return;
    const timeUs = playback.time();
    const x = (timeUs * pps) / SECOND_US;
    ruler.current?.setAttribute("aria-valuenow", String(Math.round(timeUs / 100_000) / 10));
    ruler.current?.setAttribute("aria-valuetext", formatTime(t, timeUs));
    if (playhead.current && !compact) playhead.current.style.transform = `translateX(${padLeft + x}px)`;
    if (source === "scroll" || active.current) return;
    if (compact) {
      // Pendant un balayage, on n'écrit pas dans le défilement : cela casserait l'élan.
      if (source === "player" && !playback.playing() && performance.now() - scrolledAt.current < SCROLL_QUIET_MS)
        return;
      element.scrollLeft = x;
      expectedScroll.current = element.scrollLeft;
    } else {
      const position = padLeft + x;
      if (position < element.scrollLeft + LABEL_PX || position > element.scrollLeft + element.clientWidth - GUTTER_PX)
        element.scrollLeft = position - LABEL_PX - GUTTER_PX;
    }
  };
  const syncRef = useRef(sync);
  syncRef.current = sync;

  useEffect(() => playback.onTime((_, source) => syncRef.current(source)), [playback]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      setWidth(element.clientWidth);
      updateView();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [updateView]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: recaler quand la géométrie change
  useLayoutEffect(() => {
    syncRef.current("user");
    const element = scroller.current;
    if (element && anchor.current) {
      element.scrollLeft = padLeft + (anchor.current.timeUs * pps) / SECOND_US - anchor.current.offset;
      anchor.current = null;
    }
    updateView();
  }, [pps, width, durationUs, compact, updateView]);

  const onScroll = () => {
    updateView();
    const element = scroller.current;
    if (!element || !compact || active.current) return;
    if (Math.abs(element.scrollLeft - expectedScroll.current) <= 1.5) return;
    expectedScroll.current = element.scrollLeft;
    scrolledAt.current = performance.now();
    playback.pause();
    void playback.seek((element.scrollLeft * SECOND_US) / pps, "scroll");
  };

  const timeAt = (clientX: number) => {
    const element = scroller.current;
    if (!element) return 0;
    const offset = clientX - element.getBoundingClientRect().left + element.scrollLeft - padLeft;
    return (offset * SECOND_US) / pps;
  };

  const onBackground = (event: MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current || (event.target as HTMLElement).closest("[data-clip], .rm-ed-ruler")) return;
    onSelect(null);
    if (!compact) void playback.seek(timeAt(event.clientX));
  };
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    if (compact) return;
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId);
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    playback.pause();
    void playback.seek(timeAt(event.clientX));
  };

  const step = TICK_SECONDS.find((s) => s * pps >= MIN_TICK_PX) ?? 600;
  const firstTick = Math.max(0, Math.floor((view.from - padLeft) / pps / step));
  const lastTick = Math.min(Math.ceil(durationUs / SECOND_US / step), Math.ceil((view.to - padLeft) / pps / step));
  const ticks = [];
  for (let i = firstTick; i <= lastTick; i++) ticks.push(i * step);

  const mainId = project.tracks.find((track) => track.kind === "visual")?.id;
  const select = onSelect as (clipId: string) => void;

  return (
    <section className="rm-ed-timeline" aria-label={t("timeline.label")}>
      <div className="rm-ed-zoom">
        <IconButton label={t("timeline.zoomOut")} icon={<Icon name="minus" />} onClick={() => zoom(pps / 1.5)} />
        <IconButton label={t("timeline.zoomIn")} icon={<Icon name="plus" />} onClick={() => zoom(pps * 1.5)} />
      </div>
      <div className="rm-ed-viewport">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: le fond répond au pointeur ; au clavier, les flèches */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: idem */}
        <div ref={scroller} className="rm-ed-scroller" tabIndex={-1} onScroll={onScroll} onClick={onBackground}>
          <div className="rm-ed-content" style={{ width: contentWidth }}>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: au clavier, les flèches déplacent la lecture */}
            <div
              ref={ruler}
              className="rm-ed-ruler"
              role="slider"
              tabIndex={0}
              aria-label={t("transport.time")}
              aria-valuemin={0}
              aria-valuemax={durationUs / SECOND_US}
              aria-valuenow={0}
              onPointerDown={scrub}
              onPointerMove={scrub}
              onClick={compact ? (event) => void playback.seek(timeAt(event.clientX)) : undefined}
            >
              {ticks.map((second) => (
                <span key={second} className="rm-ed-tick" aria-hidden="true" style={{ left: padLeft + second * pps }}>
                  {formatTime(t, second * SECOND_US).slice(0, -2)}
                </span>
              ))}
            </div>
            {displayOrder(project.tracks).map((track) => {
              const { key, icon } = trackLabel(track, mainId);
              return (
                <TrackRow
                  key={track.id}
                  track={track}
                  label={key}
                  icon={icon}
                  media={project.media}
                  view={view}
                  pps={pps}
                  padLeft={padLeft}
                  compact={compact}
                  main={track.id === mainId}
                  selectedId={selectedId}
                  pinnedId={pinnedId}
                  thumbnails={thumbnails}
                  onSelect={select}
                />
              );
            })}
            <div ref={guide} className="rm-ed-guide" aria-hidden="true" hidden />
            {compact || durationUs === 0 ? null : <div ref={playhead} className="rm-ed-playhead" aria-hidden="true" />}
          </div>
        </div>
        {project.tracks.some((track) => track.clips.length) ? null : (
          <p className="rm-ed-timeline-empty">{t("timeline.empty")}</p>
        )}
        {compact && durationUs > 0 ? <div className="rm-ed-playhead rm-ed-playhead-center" aria-hidden="true" /> : null}
      </div>
    </section>
  );
});
