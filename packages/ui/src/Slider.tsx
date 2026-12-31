import { RotateCcw } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useRef, useState } from "react";
import { IconButton } from "./Button.tsx";
import { cx } from "./cx.ts";
import { parseNumber, snap } from "./slider-math.ts";
import "./Slider.css";

export type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  unit?: string;
  /** Nom accessible du bouton de remise à la valeur par défaut. */
  resetLabel: string;
  /** Nom accessible du champ de saisie. */
  inputLabel: string;
  disabled?: boolean;
  /** Chaque valeur intermédiaire, pour l'aperçu. */
  onChange?: (value: number) => void;
  /** Une seule fois par geste, et seulement si la valeur a changé : une entrée d'historique. */
  onCommit: (value: number) => void;
};

type Drag = { pointerId: number; touch: boolean; originX: number; originValue: number; fine: boolean; moved: boolean };

const KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
/** Au-delà, ce n'est plus une tape mais un glissement. */
const SLOP = 4;
const DOUBLE_TAP_MS = 350;
const FINE_RATIO = 0.1;

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  unit,
  resetLabel,
  inputLabel,
  disabled,
  onChange,
  onCommit,
}: SliderProps) {
  const id = useId();
  const range = useRef<HTMLInputElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  // Références : les gestes lisent et écrivent entre deux rendus.
  const current = useRef(value);
  const start = useRef<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const keyHeld = useRef(false);
  const lastTap = useRef(Number.NEGATIVE_INFINITY);
  if (start.current === null) current.current = value;
  const shown = draft ?? value;

  const update = (next: number) => {
    const snapped = snap(next, min, max, step);
    start.current ??= current.current;
    if (snapped === current.current) return;
    current.current = snapped;
    setDraft(snapped);
    onChange?.(snapped);
  };
  const commit = () => {
    const from = start.current;
    start.current = null;
    setDraft(null);
    if (from !== null && from !== current.current) onCommit(current.current);
  };
  const revert = () => {
    if (start.current !== null) update(start.current);
    commit();
  };
  const set = (next: number) => {
    update(next);
    commit();
  };

  // L'événement natif « change » couvre les technologies d'assistance, qui n'envoient ni touche ni pointeur.
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    const input = range.current;
    const onNativeChange = () => {
      if (!drag.current && !keyHeld.current) commitRef.current();
    };
    input?.addEventListener("change", onNativeChange);
    return () => input?.removeEventListener("change", onNativeChange);
  }, []);

  const geometry = (element: Element) => {
    const rect = element.getBoundingClientRect();
    const size = thumb.current?.offsetWidth ?? 0;
    return { left: rect.left + size / 2, width: Math.max(1, rect.width - size), size };
  };
  const valueAt = (element: Element, x: number) => {
    const { left, width } = geometry(element);
    return min + ((x - left) / width) * (max - min);
  };
  const onThumb = (element: Element, x: number) => {
    const { left, width, size } = geometry(element);
    return Math.abs(x - (left + ((current.current - min) / (max - min)) * width)) <= size;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || drag.current) return;
    event.preventDefault();
    range.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const touch = event.pointerType === "touch";
    start.current = current.current;
    // Au doigt, rien ne saute tant qu'on ne sait pas s'il s'agit d'un défilement.
    if (!touch && !event.shiftKey && !onThumb(event.currentTarget, event.clientX))
      update(valueAt(event.currentTarget, event.clientX));
    drag.current = {
      pointerId: event.pointerId,
      touch,
      originX: event.clientX,
      originValue: current.current,
      fine: event.shiftKey,
      moved: false,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (!state.moved && Math.abs(event.clientX - state.originX) < (state.touch ? SLOP : 1)) return;
    state.moved = true;
    // Majuscule en cours de route : on repart de la position actuelle, sans saut.
    if (event.shiftKey !== state.fine) {
      Object.assign(state, { fine: event.shiftKey, originX: event.clientX, originValue: current.current });
    }
    const ratio = state.fine ? FINE_RATIO : 1;
    const { width } = geometry(event.currentTarget);
    update(state.originValue + ((event.clientX - state.originX) / width) * (max - min) * ratio);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!state.moved) {
      if (event.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
        lastTap.current = Number.NEGATIVE_INFINITY;
        update(defaultValue);
      } else {
        lastTap.current = event.timeStamp;
        if (state.touch) update(valueAt(event.currentTarget, event.clientX));
      }
    }
    commit();
  };
  const onPointerLost = (event: PointerEvent<HTMLDivElement>) => {
    // Le système a repris le geste (défilement, appel) : on annule.
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    revert();
  };

  const onRangeKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && drag.current) {
      event.stopPropagation();
      drag.current = null;
      revert();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      set(defaultValue);
    } else if (KEYS.has(event.key)) {
      keyHeld.current = true;
      start.current ??= current.current;
    }
  };
  const endKeys = () => {
    if (!keyHeld.current) return;
    keyHeld.current = false;
    commit();
  };

  const submitText = () => {
    if (text === null) return;
    const parsed = parseNumber(text);
    setText(null);
    if (parsed !== null) set(parsed);
  };
  const onTextKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") submitText();
    else if (event.key === "Escape" && text !== null) {
      event.preventDefault();
      event.stopPropagation();
      setText(null);
    }
  };

  const ratio = Math.min(1, Math.max(0, (shown - min) / (max - min)));
  // Réglage signé : le remplissage part de zéro, pas du bord gauche.
  const signed = min < 0 && max > 0;
  const origin = signed ? -min / (max - min) : 0;
  const variables = { "--rm-ratio": ratio, "--rm-from": Math.min(ratio, origin), "--rm-to": Math.max(ratio, origin) };
  return (
    <div
      className={cx("rm-slider", signed && "rm-slider-signed", disabled && "rm-slider-disabled")}
      style={variables as object}
    >
      <label className="rm-slider-label" htmlFor={id}>
        {label}
      </label>
      <div className="rm-slider-value">
        <IconButton
          className="rm-slider-reset"
          label={resetLabel}
          icon={<RotateCcw />}
          disabled={disabled || shown === defaultValue}
          onClick={() => set(defaultValue)}
        />
        <input
          className="rm-input rm-slider-number"
          type="text"
          // Le clavier décimal d'iOS n'a pas de signe moins.
          inputMode={min < 0 ? "text" : "decimal"}
          aria-label={inputLabel}
          disabled={disabled}
          value={text ?? String(shown)}
          onChange={(event) => setText(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={submitText}
          onKeyDown={onTextKeyDown}
        />
        {unit ? <span className="rm-slider-unit">{unit}</span> : null}
      </div>
      <div
        className="rm-slider-track-area"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerLost}
        onLostPointerCapture={onPointerLost}
      >
        <input
          ref={range}
          id={id}
          className="rm-slider-range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={shown}
          disabled={disabled}
          aria-valuetext={unit ? `${shown} ${unit}` : String(shown)}
          onChange={(event) => update(Number(event.target.value))}
          onKeyDown={onRangeKeyDown}
          onKeyUp={endKeys}
          onBlur={endKeys}
        />
        <span className="rm-slider-track" aria-hidden="true">
          <span className="rm-slider-fill" />
        </span>
        <span ref={thumb} className="rm-slider-thumb" aria-hidden="true" />
      </div>
    </div>
  );
}
