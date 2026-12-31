import type { AppErrorCode, PreviewPlayer, Project } from "@realmaker/contracts";
import { Button, EmptyState } from "@realmaker/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { errorText, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import type { Playback } from "./playback.ts";

type PreviewProps = {
  preview: PreviewPlayer;
  playback: Playback;
  getProject: () => Project;
  width: number;
  height: number;
  empty: boolean;
  error: AppErrorCode | null;
  onRetry: () => void;
  importButton: ReactNode;
};

export function Preview(props: PreviewProps) {
  const { preview, playback, getProject, width, height, empty, error } = props;
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);

  // Un canevas neuf par format : le lecteur peut s'approprier le canevas et interdire de le redimensionner.
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let alive = true;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    element.append(canvas);
    preview.attach(canvas);
    preview.setProject(getProject());
    setLoading(true);
    void playback.seek(playback.time()).then(() => {
      if (alive) setLoading(false);
    });
    return () => {
      alive = false;
      canvas.remove();
    };
  }, [preview, playback, getProject, width, height]);

  return (
    <div className="rm-ed-preview rm-mobile-preview">
      <div
        ref={host}
        className="rm-ed-frame"
        role="img"
        aria-label={t("preview.label")}
        style={{ "--rm-ed-ratio": width / height } as object}
      />
      {empty ? (
        <div className="rm-ed-overlay">
          <EmptyState icon={<Icon name="film" />} message={t("preview.empty")} action={props.importButton} />
        </div>
      ) : error ? (
        <div className="rm-ed-overlay" role="alert">
          <EmptyState
            icon={<Icon name="alert" />}
            message={errorText(t, error)}
            action={<Button onClick={props.onRetry}>{t("common.retry")}</Button>}
          />
        </div>
      ) : loading ? (
        <p className="rm-ed-overlay" role="status">
          {t("preview.loading")}
        </p>
      ) : null}
    </div>
  );
}
