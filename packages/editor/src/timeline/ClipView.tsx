import type { Clip, MediaAsset, Track } from "@realmaker/contracts";
import { memo } from "react";
import { formatTime, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import { type Thumbnails, useThumbnail } from "../thumbnails.ts";
import { clipEnd } from "./ops.ts";

export type ClipViewProps = {
  clip: Clip;
  asset: MediaAsset | undefined;
  trackKind: Track["kind"];
  left: number;
  width: number;
  selected: boolean;
  locked: boolean;
  thumbnails: Thumbnails;
  onSelect: (clipId: string) => void;
};

function kindOf(clip: Clip, asset: MediaAsset | undefined) {
  if (!("type" in clip)) return "caption";
  if (clip.type === "text") return "text";
  if (clip.type === "audio") return "audio";
  return asset?.kind === "image" ? "image" : "video";
}

export const ClipView = memo(function ClipView(props: ClipViewProps) {
  const { clip, asset, trackKind, left, width, selected, locked, thumbnails, onSelect } = props;
  const { t } = useI18n();
  const kind = kindOf(clip, asset);
  const thumbnail = useThumbnail(
    thumbnails,
    kind === "video" || kind === "image" ? asset : undefined,
    "sourceInUs" in clip ? clip.sourceInUs : 0,
  );
  const name = "text" in clip ? clip.text : (asset?.name ?? "");
  const label = t(`clip.${kind}`, {
    name,
    start: formatTime(t, clip.startUs),
    end: formatTime(t, clipEnd(clip)),
  });
  return (
    <div
      className={`rm-ed-clip rm-ed-clip-${trackKind}`}
      data-clip={clip.id}
      data-selected={selected || undefined}
      style={{ left, width }}
    >
      <button
        type="button"
        className="rm-ed-clip-body"
        data-clip-button=""
        aria-pressed={selected}
        aria-label={thumbnail.missing ? `${label}. ${t("clip.missing")}` : label}
        style={thumbnail.url ? { backgroundImage: `url(${thumbnail.url})` } : undefined}
        onClick={() => onSelect(clip.id)}
      >
        {thumbnail.missing ? <Icon name="alert" /> : null}
        <span className="rm-ed-clip-name">{thumbnail.missing ? t("clip.missing") : name}</span>
      </button>
      {selected && !locked ? (
        <>
          <span className="rm-ed-handle rm-ed-handle-start" data-handle="start" title={t("clip.trimStart")} />
          <span className="rm-ed-handle rm-ed-handle-end" data-handle="end" title={t("clip.trimEnd")} />
        </>
      ) : null}
    </div>
  );
});
