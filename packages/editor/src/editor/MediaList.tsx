import type { MediaAsset } from "@realmaker/contracts";
import { Button, EmptyState, IconButton, Progress } from "@realmaker/ui";
import { formatTime, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import { type Thumbnails, useThumbnail } from "../thumbnails.ts";

export type Importing = { done: number; total: number };

type MediaListProps = {
  media: readonly MediaAsset[];
  importing: Importing | null;
  thumbnails: Thumbnails;
  onImport: () => void;
  onCancelImport: () => void;
  onAdd: (asset: MediaAsset) => void;
};

function MediaItem({ asset, thumbnails, onAdd }: Pick<MediaListProps, "thumbnails" | "onAdd"> & { asset: MediaAsset }) {
  const { t } = useI18n();
  const thumbnail = useThumbnail(thumbnails, asset, 0);
  return (
    <li className="rm-ed-media-item">
      <span
        className="rm-ed-media-thumb"
        style={thumbnail.url ? { backgroundImage: `url(${thumbnail.url})` } : undefined}
      >
        {thumbnail.url ? null : (
          <Icon name={asset.kind === "audio" ? "music" : asset.kind === "image" ? "image" : "film"} />
        )}
      </span>
      <span className="rm-ed-media-name">
        <span>{asset.name}</span>
        <small>
          {thumbnail.missing ? t("clip.missing") : asset.durationUs ? formatTime(t, asset.durationUs) : null}
        </small>
      </span>
      <IconButton
        label={t("media.add", { name: asset.name })}
        icon={<Icon name="plus" />}
        onClick={() => onAdd(asset)}
      />
    </li>
  );
}

export function ImportProgress({ importing, onCancel }: { importing: Importing; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <Progress
      label={t("media.importing")}
      value={importing.done / importing.total}
      valueText={t("media.count", { done: importing.done, total: importing.total })}
      cancelLabel={t("common.cancel")}
      onCancel={onCancel}
    />
  );
}

export function MediaList(props: MediaListProps) {
  const { media, importing, thumbnails, onImport, onAdd } = props;
  const { t } = useI18n();
  const button = (
    <Button icon={<Icon name="upload" />} onClick={onImport} disabled={importing !== null}>
      {t("media.import")}
    </Button>
  );
  return (
    <>
      {importing ? <ImportProgress importing={importing} onCancel={props.onCancelImport} /> : null}
      {media.length === 0 ? (
        <EmptyState message={t("media.empty")} action={button} />
      ) : (
        <>
          {button}
          <ul className="rm-ed-media">
            {media.map((asset) => (
              <MediaItem key={asset.id} asset={asset} thumbnails={thumbnails} onAdd={onAdd} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
