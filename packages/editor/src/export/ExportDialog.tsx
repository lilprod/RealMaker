import { Button, Dialog, Progress } from "@realmaker/ui";
import { useState } from "react";
import { errorText, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import { OfflineNotice } from "../OfflineNotice.tsx";
import type { ExportJob } from "./useExport.ts";

export function ExportDialog({ job, onError }: { job: ExportJob; onError: (error: unknown) => void }) {
  const { t, language } = useI18n();
  const [details, setDetails] = useState(false);
  const { state } = job;
  const percent = state.phase === "running" ? Math.floor(state.progress * 100) : 0;
  const settings =
    state.phase === "ready" ? (state.presets.find((p) => p.id === job.chosen) ?? state.presets[0])?.settings : null;
  const close = (
    <Button variant="ghost" onClick={job.hide}>
      {t("common.close")}
    </Button>
  );

  return (
    <Dialog
      open={job.open}
      title={t("export.title")}
      onClose={job.hide}
      actions={
        state.phase === "running" ? (
          <Button variant="secondary" onClick={job.cancel}>
            {t("common.cancel")}
          </Button>
        ) : (
          <>
            {close}
            {state.phase === "ready" || state.phase === "loading" ? (
              <Button variant="primary" busy={state.phase === "loading"} onClick={() => void job.start()}>
                {t("export.start")}
              </Button>
            ) : state.phase === "error" ? (
              <Button variant="primary" onClick={job.retry}>
                {t("common.retry")}
              </Button>
            ) : state.phase === "done" ? (
              <Button variant="primary" onClick={() => void state.reveal().catch(onError)}>
                {t("export.reveal")}
              </Button>
            ) : null}
          </>
        )
      }
    >
      <OfflineNotice />
      {state.phase === "loading" ? <Progress label={t("export.loading")} /> : null}
      {state.phase === "empty" ? <p>{t("export.empty")}</p> : null}
      {state.phase === "ready" ? (
        <fieldset className="rm-ed-presets">
          <legend>{t("export.preset")}</legend>
          {state.presets.map((preset) => (
            <label key={preset.id} className="rm-ed-preset">
              <input
                type="radio"
                name="rm-ed-preset"
                checked={job.chosen === preset.id}
                onChange={() => job.choose(preset.id)}
              />
              <span>
                <span>{t(`export.${preset.id}`)}</span>
                <small>{t(`export.${preset.id}Hint`)}</small>
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {settings ? (
        <div className="rm-ed-details">
          <Button variant="ghost" aria-expanded={details} onClick={() => setDetails(!details)}>
            {t("export.details")}
          </Button>
          {details ? (
            <dl>
              <dt>{t("export.container")}</dt>
              <dd>{settings.container.toUpperCase()}</dd>
              <dt>{t("export.video")}</dt>
              <dd>{settings.videoCodec.toUpperCase()}</dd>
              <dt>{t("export.audio")}</dt>
              <dd>{settings.audioCodec.toUpperCase()}</dd>
              <dt>{t("export.size")}</dt>
              <dd>
                {settings.size.width} × {settings.size.height}
              </dd>
              <dt>{t("export.bitrate")}</dt>
              <dd>
                {t("export.mbps", {
                  value: (settings.videoBitrate / 1e6).toLocaleString(language, { maximumFractionDigits: 1 }),
                })}
              </dd>
            </dl>
          ) : null}
        </div>
      ) : null}
      {state.phase === "running" ? (
        <>
          <Progress label={t("export.running")} value={state.progress} valueText={t("export.percent", { percent })} />
          <p>{t("export.keepOpen")}</p>
        </>
      ) : null}
      {state.phase === "done" ? (
        <p className="rm-ed-status" role="status">
          <Icon name="check" />
          {t("export.done")}
        </p>
      ) : null}
      {state.phase === "error" ? (
        <p className="rm-ed-status rm-ed-danger" role="alert">
          <Icon name="alert" />
          {errorText(t, state.code)}
        </p>
      ) : null}
    </Dialog>
  );
}
