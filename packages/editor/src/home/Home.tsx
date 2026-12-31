/** Projets récents en grandes vignettes, et un bouton « Nouveau projet ». */
import type { AppErrorCode, Services } from "@realmaker/contracts";
import { Button, EmptyState, Progress, Toast, ToastRegion } from "@realmaker/ui";
import { useCallback, useEffect, useState } from "react";
import { errorCode, errorText, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import { OfflineNotice } from "../OfflineNotice.tsx";
import { createThumbnails, type Thumbnails } from "../thumbnails.ts";

type Summary = Awaited<ReturnType<Services["platform"]["projects"]["list"]>>[number];
type State = { phase: "loading" } | { phase: "error"; code: AppErrorCode } | { phase: "ready"; projects: Summary[] };

type HomeProps = {
  services: Services;
  onNew: () => void;
  /** Rejette si le projet ne peut pas être ouvert. */
  onOpen: (id: string) => Promise<void>;
};

type Cover = { url: string | undefined; ratio: number };

/** Première image du projet. Un projet illisible garde une vignette neutre : l'ouvrir dira pourquoi. */
function useCover(services: Services, thumbnails: Thumbnails, id: string): Cover {
  const [cover, setCover] = useState<Cover>({ url: undefined, ratio: 1 });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const project = await services.platform.projects.load(id);
      const ratio = project.canvas.width / project.canvas.height;
      if (alive) setCover({ url: undefined, ratio });
      for (const track of project.tracks) {
        if (track.kind !== "visual") continue;
        for (const clip of track.clips) {
          if (clip.type !== "media") continue;
          const asset = project.media.find((m) => m.id === clip.mediaId);
          if (!asset) continue;
          const { url } = await thumbnails.load(asset, clip.sourceInUs);
          if (alive) setCover({ url, ratio });
          return;
        }
      }
    };
    void load().catch(() => {});
    return () => {
      alive = false;
    };
  }, [services, thumbnails, id]);
  return cover;
}

type CardProps = {
  services: Services;
  thumbnails: Thumbnails;
  project: Summary;
  busy: boolean;
  onOpen: () => void;
};

function ProjectCard({ services, thumbnails, project, busy, onOpen }: CardProps) {
  const { t, language } = useI18n();
  const cover = useCover(services, thumbnails, project.id);
  const date = new Date(project.updatedAt).toLocaleDateString(language, { dateStyle: "medium" });
  return (
    <li>
      <button type="button" className="rm-ed-card" aria-busy={busy || undefined} onClick={onOpen}>
        <span className="rm-ed-cover">
          {cover.url ? (
            <span style={{ aspectRatio: cover.ratio, backgroundImage: `url(${cover.url})` }} />
          ) : (
            <Icon name="film" />
          )}
        </span>
        <span className="rm-visually-hidden">{t("home.open", { name: project.name })}. </span>
        <span className="rm-ed-card-name" aria-hidden="true">
          {project.name}
        </span>
        <small>{t("home.updated", { date })}</small>
      </button>
    </li>
  );
}

export function Home({ services, onNew, onOpen }: HomeProps) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ phase: "loading" });
  const [opening, setOpening] = useState<string | null>(null);
  const [failure, setFailure] = useState<AppErrorCode | null>(null);
  const [thumbnails] = useState(() => createThumbnails(services.media, 360));

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const projects = await services.platform.projects.list();
      projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      setState({ phase: "ready", projects });
    } catch (error) {
      setState({ phase: "error", code: errorCode(error) });
    }
  }, [services]);
  useEffect(() => void load(), [load]);

  const open = async (id: string) => {
    if (opening) return;
    setOpening(id);
    setFailure(null);
    try {
      await onOpen(id);
    } catch (error) {
      setFailure(errorCode(error));
      setOpening(null);
    }
  };

  const newButton = (
    <Button variant="primary" icon={<Icon name="plus" />} onClick={onNew}>
      {t("home.new")}
    </Button>
  );
  const filled = state.phase === "ready" && state.projects.length > 0;

  return (
    <main className="rm-ed-home">
      <header>
        <h1>{t("home.title")}</h1>
        {filled ? newButton : null}
      </header>
      <OfflineNotice />
      {state.phase === "loading" ? <Progress label={t("home.loading")} /> : null}
      {state.phase === "error" ? (
        <div role="alert">
          <EmptyState
            icon={<Icon name="alert" />}
            message={errorText(t, state.code)}
            action={
              <div className="rm-ed-row-buttons">
                <Button onClick={() => void load()}>{t("common.retry")}</Button>
                {newButton}
              </div>
            }
          />
        </div>
      ) : null}
      {state.phase === "ready" && !filled ? (
        <EmptyState icon={<Icon name="film" />} message={t("home.empty")} action={newButton} />
      ) : null}
      {filled ? (
        <ul className="rm-ed-projects">
          {state.projects.map((project) => (
            <ProjectCard
              key={project.id}
              services={services}
              thumbnails={thumbnails}
              project={project}
              busy={opening === project.id}
              onOpen={() => void open(project.id)}
            />
          ))}
        </ul>
      ) : null}
      <ToastRegion label={t("common.notifications")}>
        {failure ? (
          <Toast
            message={errorText(t, failure)}
            tone="error"
            closeLabel={t("common.close")}
            onDismiss={() => setFailure(null)}
          />
        ) : null}
      </ToastRegion>
    </main>
  );
}
