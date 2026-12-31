import { IconButton, Tooltip } from "@realmaker/ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { formatTime, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import { frameUs } from "../timeline/ops.ts";
import type { Playback } from "./playback.ts";

export function Transport({ playback, fps }: { playback: Playback; fps: { num: number; den: number } }) {
  const { t } = useI18n();
  const current = useRef<HTMLSpanElement>(null);
  const total = useRef<HTMLSpanElement>(null);
  const playing = useSyncExternalStore(playback.onPlaying, playback.playing);

  useEffect(() => {
    const write = () => {
      if (current.current) current.current.textContent = formatTime(t, playback.time());
      if (total.current) total.current.textContent = formatTime(t, playback.duration());
    };
    write();
    return playback.onTime(write);
  }, [playback, t]);

  const step = (frames: number) => {
    playback.pause();
    void playback.seek(playback.time() + frames * frameUs(fps));
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: un groupe nommé, pas un jeu de champs de formulaire
    <div className="rm-ed-transport" role="group" aria-label={t("transport.group")}>
      <span ref={current} className="rm-ed-time" />
      <IconButton label={t("transport.previous")} icon={<Icon name="previous" />} onClick={() => step(-1)} />
      <Tooltip content={playing ? t("transport.pause") : t("transport.play")} shortcut={t("shortcut.space")}>
        <IconButton
          label={playing ? t("transport.pause") : t("transport.play")}
          icon={<Icon name={playing ? "pause" : "play"} />}
          onClick={playback.toggle}
        />
      </Tooltip>
      <IconButton label={t("transport.next")} icon={<Icon name="next" />} onClick={() => step(1)} />
      <span ref={total} className="rm-ed-time rm-ed-time-total" />
    </div>
  );
}
