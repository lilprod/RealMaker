/**
 * Gestes sur les clips, écrits sur les événements natifs.
 * - Souris et stylet : glisser déplace, les poignées rognent.
 * - Doigt : balayer fait défiler (geste natif), toucher sélectionne, appui long puis glisser déplace.
 * - Deux doigts : zoom.
 * Pendant un déplacement, seul le DOM bouge ; la commande part au relâchement. Un rognage émet des
 * commandes au fil du geste, sous une même `mergeKey`, pour que l'aperçu montre le bord déplacé.
 */
import type { Clip, EditorStore } from "@realmaker/contracts";
import { type RefObject, useEffect, useRef } from "react";
import type { Playback } from "../editor/playback.ts";
import {
  type Edge,
  findClip,
  frameUs,
  moveCommands,
  newId,
  roundToFrame,
  SECOND_US,
  snapDelta,
  snapTargets,
  startTrim,
  type Trim,
  trimCommands,
} from "./ops.ts";

const LONG_PRESS_MS = 350;
/** Déplacement toléré avant de considérer que le doigt défile ou que la souris glisse. */
const TOUCH_SLOP = 10;
const MOUSE_SLOP = 4;
const SNAP_PX = 8;
const EDGE_PX = 40;
const SCROLL_STEP = 10;

type Press = { kind: "press"; pointerId: number; touch: boolean; x: number; y: number; wrapper: HTMLElement };
type Move = {
  kind: "move";
  pointerId: number;
  wrapper: HTMLElement;
  clip: Clip;
  trackKind: string;
  trackId: string;
  targets: number[];
  x0: number;
  y0: number;
  x: number;
  y: number;
  scroll0: number;
  startUs: number;
  moved: boolean;
  snapped: number | undefined;
};
type TrimGesture = {
  kind: "trim";
  pointerId: number;
  trim: Trim;
  targets: number[];
  x0: number;
  x: number;
  y: number;
  scroll0: number;
  restoreUs: number;
  mergeKey: string;
  changed: boolean;
  snapped: number | undefined;
};
type Gesture = Press | Move | TrimGesture;

export type GestureOptions = {
  scroller: RefObject<HTMLDivElement | null>;
  guide: RefObject<HTMLDivElement | null>;
  store: EditorStore;
  playback: Playback;
  pps: number;
  padLeft: number;
  onSelect: (clipId: string) => void;
  /** Clip à garder dans le DOM même s'il sort de la zone visible. */
  onPin: (clipId: string | null) => void;
  onZoom: (pps: number, anchorClientX: number) => void;
  onError: (error: unknown) => void;
};

export function useClipGestures(options: GestureOptions) {
  const latest = useRef(options);
  latest.current = options;
  /** Vrai pendant un déplacement ou un rognage : la timeline ne suit alors plus la lecture. */
  const active = useRef(false);
  const suppressClick = useRef(false);

  useEffect(() => {
    const scroller = latest.current.scroller.current;
    if (!scroller) return;
    let gesture: Gesture | null = null;
    let pinch: { distance: number; pps: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;

    const toPx = (us: number) => (us * latest.current.pps) / SECOND_US;
    const toUs = (px: number) => (px * SECOND_US) / latest.current.pps;

    const showGuide = (targetUs: number | undefined) => {
      const guide = latest.current.guide.current;
      if (!guide) return;
      guide.hidden = targetUs === undefined;
      if (targetUs !== undefined) guide.style.transform = `translateX(${latest.current.padLeft + toPx(targetUs)}px)`;
    };
    const vibrate = () => {
      navigator.vibrate?.(10);
    };
    const snapFeedback = (current: Move | TrimGesture, target: number | undefined) => {
      if (target !== undefined && target !== current.snapped) vibrate();
      current.snapped = target;
      showGuide(target);
    };
    const release = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      frame = 0;
      const ended = gesture;
      gesture = null;
      active.current = false;
      showGuide(undefined);
      if (!ended || ended.kind === "press") return ended;
      // Le clic qui suit un glissement ne doit rien sélectionner d'autre.
      suppressClick.current = true;
      setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      latest.current.onPin(null);
      if (scroller.hasPointerCapture(ended.pointerId)) scroller.releasePointerCapture(ended.pointerId);
      if (ended.kind === "move") {
        ended.wrapper.style.transform = "";
        delete ended.wrapper.dataset.dragging;
      }
      return ended;
    };

    const rowOf = (trackId: string) => scroller.querySelector<HTMLElement>(`[data-track="${CSS.escape(trackId)}"]`);

    const applyMove = (current: Move) => {
      const dx = current.x - current.x0 + scroller.scrollLeft - current.scroll0;
      let startUs = Math.max(0, current.clip.startUs + toUs(dx));
      const snap = snapDelta([startUs, startUs + current.clip.durationUs], current.targets, toUs(SNAP_PX));
      if (snap) startUs = Math.max(0, startUs + snap.delta);
      current.startUs = Math.round(startUs);
      snapFeedback(current, snap?.target);
      for (const row of scroller.querySelectorAll<HTMLElement>(`[data-track-kind="${current.trackKind}"]`)) {
        const { top, bottom } = row.getBoundingClientRect();
        if (current.y >= top && current.y < bottom) current.trackId = row.dataset.track ?? current.trackId;
      }
      const sourceRow = current.wrapper.closest<HTMLElement>("[data-track]");
      const dy = (rowOf(current.trackId)?.offsetTop ?? 0) - (sourceRow?.offsetTop ?? 0);
      current.wrapper.style.transform = `translate(${toPx(current.startUs - current.clip.startUs)}px, ${dy}px)`;
    };

    const applyTrim = (current: TrimGesture, final: boolean) => {
      const { store, playback } = latest.current;
      const { trim } = current;
      const { fps } = store.getProject().canvas;
      const origin = trim.edge === "start" ? trim.startUs : trim.startUs + trim.durationUs;
      const raw = origin + toUs(current.x - current.x0 + scroller.scrollLeft - current.scroll0);
      const snap = snapDelta([raw], current.targets, toUs(SNAP_PX));
      const position = snap ? snap.target : roundToFrame(raw, fps);
      const { commands, edgeUs } = trimCommands(store.getProject(), trim, position, final);
      if (commands.length) {
        try {
          store.dispatch({ type: "batch", label: "trim", commands }, { mergeKey: current.mergeKey });
          current.changed = true;
        } catch (error) {
          latest.current.onError(error);
        }
      }
      if (final) return;
      snapFeedback(current, snap && edgeUs === position ? snap.target : undefined);
      // L'aperçu montre l'image du bord déplacé : la première du clip, ou la dernière.
      void playback.seek(trim.edge === "start" ? edgeUs : edgeUs - frameUs(fps));
    };

    const step = () => {
      frame = 0;
      if (!gesture || gesture.kind === "press") return;
      if (gesture.kind === "move" && !gesture.moved) return;
      const { left, right } = scroller.getBoundingClientRect();
      let speed = 0;
      if (gesture.x > right - EDGE_PX && gesture.x > gesture.x0) speed = SCROLL_STEP;
      else if (gesture.x < left + EDGE_PX && gesture.x < gesture.x0) speed = -SCROLL_STEP;
      const before = scroller.scrollLeft;
      if (speed) scroller.scrollLeft += speed;
      if (gesture.kind === "move") applyMove(gesture);
      else applyTrim(gesture, false);
      if (speed && scroller.scrollLeft !== before) schedule();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(step);
    };

    const beginMove = (press: Press) => {
      const { store, playback, onSelect, onPin } = latest.current;
      const clipId = press.wrapper.dataset.clip ?? "";
      const found = findClip(store.getProject(), clipId);
      if (!found || found.track.locked) return;
      playback.pause();
      onSelect(clipId);
      onPin(clipId);
      active.current = true;
      scroller.setPointerCapture(press.pointerId);
      press.wrapper.dataset.dragging = "";
      if (press.touch) vibrate();
      gesture = {
        kind: "move",
        pointerId: press.pointerId,
        wrapper: press.wrapper,
        clip: found.clip,
        trackKind: found.track.kind,
        trackId: found.track.id,
        targets: snapTargets(store.getProject(), clipId, playback.time()),
        x0: press.x,
        y0: press.y,
        x: press.x,
        y: press.y,
        scroll0: scroller.scrollLeft,
        startUs: found.clip.startUs,
        moved: false,
        snapped: undefined,
      };
    };

    const onPointerDown = (event: PointerEvent) => {
      if (gesture || pinch || event.button !== 0) return;
      const target = event.target as HTMLElement;
      const wrapper = target.closest<HTMLElement>("[data-clip]");
      if (!wrapper) return;
      const edge = target.closest<HTMLElement>("[data-handle]")?.dataset.handle as Edge | undefined;
      const { store, playback, onPin } = latest.current;
      if (!edge) {
        gesture = {
          kind: "press",
          pointerId: event.pointerId,
          touch: event.pointerType === "touch",
          x: event.clientX,
          y: event.clientY,
          wrapper,
        };
        const press = gesture;
        if (press.touch)
          timer = setTimeout(() => {
            if (gesture === press) beginMove(press);
          }, LONG_PRESS_MS);
        return;
      }
      const clipId = wrapper.dataset.clip ?? "";
      const trim = startTrim(store.getProject(), clipId, edge);
      if (!trim) return;
      event.preventDefault();
      playback.pause();
      onPin(clipId);
      active.current = true;
      scroller.setPointerCapture(event.pointerId);
      gesture = {
        kind: "trim",
        pointerId: event.pointerId,
        trim,
        targets: snapTargets(store.getProject(), clipId, playback.time()),
        x0: event.clientX,
        x: event.clientX,
        y: event.clientY,
        scroll0: scroller.scrollLeft,
        restoreUs: playback.time(),
        mergeKey: newId("trim"),
        changed: false,
        snapped: undefined,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      if (gesture.kind === "press") {
        const distance = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
        if (distance <= (gesture.touch ? TOUCH_SLOP : MOUSE_SLOP)) return;
        // Au doigt, bouger avant la fin de l'appui long veut dire « faire défiler ».
        if (gesture.touch) return void release();
        beginMove(gesture);
        if (!active.current) return void release();
      }
      const current = gesture as Move | TrimGesture;
      current.x = event.clientX;
      current.y = event.clientY;
      // Un doigt qui tremble après l'appui long ne doit rien déplacer.
      if (current.kind === "move") {
        current.moved ||= Math.hypot(current.x - current.x0, current.y - current.y0) > MOUSE_SLOP;
        if (!current.moved) return;
      }
      schedule();
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      const current = gesture;
      if (current.kind === "press") return void release();
      current.x = event.clientX;
      current.y = event.clientY;
      const { store, playback } = latest.current;
      if (current.kind === "trim") {
        if (current.changed || current.x !== current.x0) applyTrim(current, true);
        release();
        void playback.seek(current.restoreUs);
        return;
      }
      if (current.moved || scroller.scrollLeft !== current.scroll0) applyMove(current);
      const commands = moveCommands(store.getProject(), current.clip.id, current.trackId, current.startUs);
      release();
      if (!commands.length) return;
      try {
        store.dispatch({ type: "batch", label: "move", commands }, { mergeKey: newId("move") });
      } catch (error) {
        latest.current.onError(error);
      }
    };

    /** Geste repris par le système ou abandonné : rien ne doit avoir changé. */
    const abort = () => {
      const ended = release();
      if (ended?.kind !== "trim") return;
      if (ended.changed) latest.current.store.undo();
      void latest.current.playback.seek(ended.restoreUs);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (gesture?.pointerId === event.pointerId) abort();
    };
    const onLostCapture = (event: PointerEvent) => {
      // La capture implicite du doigt sur le bouton est perdue quand la timeline la reprend : à ignorer.
      if (event.target === scroller && gesture?.pointerId === event.pointerId && gesture.kind !== "press") abort();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !gesture) return;
      event.preventDefault();
      event.stopPropagation();
      abort();
    };

    const spread = (event: TouchEvent) => {
      const [a, b] = [event.touches[0], event.touches[1]];
      if (!a || !b) return null;
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 };
    };
    const onTouchStart = (event: TouchEvent) => {
      const fingers = event.touches.length === 2 ? spread(event) : null;
      if (!fingers) return;
      abort();
      pinch = { distance: Math.max(1, fingers.distance), pps: latest.current.pps };
    };
    const onTouchMove = (event: TouchEvent) => {
      const fingers = pinch ? spread(event) : null;
      if (pinch && fingers) latest.current.onZoom((pinch.pps * fingers.distance) / pinch.distance, fingers.x);
      if (pinch || (gesture && gesture.kind !== "press")) event.preventDefault();
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null;
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      latest.current.onZoom(latest.current.pps * Math.exp(-event.deltaY * 0.002), event.clientX);
    };
    const onContextMenu = (event: Event) => event.preventDefault();

    const listeners: [string, (event: never) => void, AddEventListenerOptions?][] = [
      ["pointerdown", onPointerDown],
      ["pointermove", onPointerMove],
      ["pointerup", onPointerUp],
      ["pointercancel", onPointerCancel],
      ["lostpointercapture", onLostCapture],
      ["touchstart", onTouchStart, { passive: true }],
      ["touchmove", onTouchMove, { passive: false }],
      ["touchend", onTouchEnd],
      ["touchcancel", onTouchEnd],
      ["wheel", onWheel, { passive: false }],
      ["contextmenu", onContextMenu],
    ];
    for (const [type, listener, config] of listeners)
      scroller.addEventListener(type, listener as EventListener, config);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      release();
      for (const [type, listener] of listeners) scroller.removeEventListener(type, listener as EventListener);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  return { active, suppressClick };
}
