import {
  type AppErrorCode,
  CANVAS_PRESETS,
  type Command,
  type EditorStore,
  type MediaAsset,
  type Services,
} from "@realmaker/contracts";
import { Button, IconButton, Menu, MobileViewport, Panel, Sheet, Toast, ToastRegion, Tooltip } from "@realmaker/ui";
import { type DragEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ExportDialog } from "../export/ExportDialog.tsx";
import { useExport } from "../export/useExport.ts";
import { useMediaQuery } from "../hooks.ts";
import { errorCode, errorText, useI18n } from "../i18n/index.tsx";
import { Icon } from "../icons.tsx";
import { OfflineNotice } from "../OfflineNotice.tsx";
import { createThumbnails } from "../thumbnails.ts";
import { findClip, frameUs, projectDurationUs, reframeCommand } from "../timeline/ops.ts";
import { Timeline } from "../timeline/Timeline.tsx";
import { ActionBar, type Actions } from "./ActionBar.tsx";
import { cutEdit, type Edit, extendEdit, moveEdit, removeEdit, splitEdit } from "./actions.ts";
import { createAutosave, type SaveStatus } from "./autosave.ts";
import { type Importing, ImportProgress, MediaList } from "./MediaList.tsx";
import { ACCEPTED, type ImportItem, placeCommands, readItems } from "./media.ts";
import { Preview } from "./Preview.tsx";
import { createPlayback } from "./playback.ts";
import { RenameDialog } from "./RenameDialog.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Transport } from "./Transport.tsx";

/** Téléphone, debout ou couché, ou fenêtre trop petite pour les trois colonnes. */
export const COMPACT_QUERY = "(max-width: 47.99rem), (max-height: 32rem)";

type Notice = { id: number; message: string; error: boolean; undo?: boolean };

export type EditorProps = {
  store: EditorStore;
  services: Services;
  theme: "dark" | "light";
  onExit: () => void;
};

export function Editor({ store, services, theme, onExit }: EditorProps) {
  const { t } = useI18n();
  const compact = useMediaQuery(COMPACT_QUERY);
  const project = useSyncExternalStore(
    useCallback((notify: () => void) => store.subscribe(notify), [store]),
    store.getProject,
  );
  const [selectedId, setSelected] = useState<string | null>(null);
  // Le zoom survit au démontage de la timeline, sous la feuille des médias.
  const [zoom, setZoom] = useState<number | null>(null);
  const [sheetOpen, setSheet] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [importing, setImporting] = useState<Importing | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [previewError, setPreviewError] = useState<AppErrorCode | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const importAbort = useRef<AbortController | null>(null);
  const noticeId = useRef(0);
  const leaveAnyway = useRef(false);

  const notify = useCallback((message: string, error: boolean, undo = false) => {
    setNotice({ id: ++noticeId.current, message, error, undo });
  }, []);
  const report = useCallback(
    (error: unknown) => {
      const code = errorCode(error);
      if (code !== "ABORTED") notify(errorText(t, code), true);
    },
    [notify, t],
  );

  // La sauvegarde vit plus longtemps qu'un rendu : elle passe par la dernière version de `report`.
  const reportRef = useRef(report);
  reportRef.current = report;
  const [playback] = useState(() => createPlayback(services.preview, (error) => setPreviewError(errorCode(error))));
  const [thumbnails] = useState(() => createThumbnails(services.media, 96));
  const [autosave] = useState(() =>
    createAutosave(
      (value) => services.platform.projects.save(value),
      (status, error) => {
        setSaveStatus(status);
        if (status === "error") reportRef.current(error);
      },
    ),
  );
  const exportJob = useExport(services, store);

  // Le lecteur et la sauvegarde suivent le magasin sans attendre le rendu React.
  useEffect(() => {
    const disconnect = playback.connect();
    const apply = () => {
      const current = store.getProject();
      services.preview.setProject(current);
      playback.setDuration(projectDurationUs(current));
      if (!playback.playing()) void playback.seek(playback.time());
    };
    apply();
    const unsubscribe = store.subscribe((next) => {
      apply();
      autosave.schedule(next);
      // « Annuler » d'une notification ne vaut que tant que rien d'autre n'a changé.
      setNotice((current) => (current?.undo ? null : current));
    });
    const flush = () => void autosave.flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      unsubscribe();
      disconnect();
      importAbort.current?.abort();
      flush();
    };
  }, [store, services, playback, autosave]);

  // Jamais de flou au-dessus d'une vidéo en lecture (voir `floating.css`).
  useEffect(() => {
    const root = document.documentElement;
    const unsubscribe = playback.onPlaying(() => root.toggleAttribute("data-rm-playing", playback.playing()));
    return () => {
      unsubscribe();
      root.removeAttribute("data-rm-playing");
    };
  }, [playback]);

  const run = (command: Command): boolean => {
    try {
      store.dispatch(command);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  };
  const apply = (edit: Edit | undefined) => {
    if (!edit) return;
    playback.pause();
    if (!run(edit.command)) return;
    if (edit.select) setSelected(edit.select);
    if (edit.seekUs !== undefined) void playback.seek(edit.seekUs);
  };
  const remove = () => {
    if (!selectedId) return;
    const edit = removeEdit(store.getProject(), selectedId);
    if (!edit) return;
    playback.pause();
    if (!run(edit.command)) return;
    setSelected(null);
    notify(t("actions.deleted"), false, true);
  };

  const importItems = async (items: readonly ImportItem[]) => {
    if (!items.length || importAbort.current) return;
    const controller = new AbortController();
    importAbort.current = controller;
    setImporting({ done: 0, total: items.length });
    const { assets, failure, cancelled } = await readItems(services, items, controller.signal, (done) => {
      if (!controller.signal.aborted) setImporting({ done, total: items.length });
    });
    // Annulé : un autre import a pu commencer entre-temps, on ne touche plus à rien.
    if (cancelled) return;
    importAbort.current = null;
    setImporting(null);
    if (assets.length) {
      const current = store.getProject();
      run({
        type: "batch",
        label: "import",
        commands: [
          ...assets.map((asset): Command => ({ type: "media.add", asset })),
          ...placeCommands(current, assets, t),
        ],
      });
      setSheet(false);
    }
    if (failure) notify(errorText(t, failure), true);
  };
  const pick = () => {
    // Appel direct : le sélecteur de fichiers exige le geste de l'utilisateur.
    void services.platform.pickMedia(ACCEPTED).then(importItems).catch(report);
  };
  const cancelImport = () => {
    importAbort.current?.abort();
    importAbort.current = null;
    setImporting(null);
  };
  const addToTimeline = (asset: MediaAsset) => {
    if (run({ type: "batch", label: "add", commands: placeCommands(store.getProject(), [asset], t) })) setSheet(false);
  };

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  const dropHandlers = {
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDropping(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDropping(false);
      void importItems([...event.dataTransfer.files].map((file) => ({ name: file.name, file }))).catch(report);
    },
  };

  const undo = () => store.undo();
  const redo = () => store.redo();
  const split = () => apply(splitEdit(store.getProject(), selectedId, playback.time()));
  const actions: Actions = {
    media: () => setSheet(true),
    split,
    cut: (edge) => apply(cutEdit(store.getProject(), selectedId, playback.time(), edge)),
    extend: (edge) => {
      if (selectedId) apply(extendEdit(store.getProject(), selectedId, edge));
    },
    move: (direction) => {
      if (selectedId) apply(moveEdit(store.getProject(), selectedId, direction));
    },
    remove,
  };
  useShortcuts({
    toggle: playback.toggle,
    play: () => void playback.play(),
    pause: playback.pause,
    split,
    remove,
    undo,
    redo,
    deselect: () => setSelected(null),
    stepFrames: (frames) => {
      playback.pause();
      void playback.seek(playback.time() + frames * frameUs(store.getProject().canvas.fps));
    },
    seekBy: (deltaUs) => void playback.seek(playback.time() + deltaUs),
    seekTo: (where) => void playback.seek(where === "start" ? 0 : playback.duration()),
  });

  const leave = async () => {
    playback.pause();
    // Si l'écriture échoue, on reste une fois pour le dire ; un second appui sort quand même.
    if ((await autosave.flush()) || leaveAnyway.current) onExit();
    else leaveAnyway.current = true;
  };

  const { width, height } = project.canvas;
  const ratio =
    Object.entries(CANVAS_PRESETS).find(([, size]) => size.width === width && size.height === height)?.[0] ??
    `${width}×${height}`;
  const empty = projectDurationUs(project) === 0;
  const selected = selectedId && findClip(project, selectedId) ? selectedId : null;
  const exporting = exportJob.state.phase === "running" ? Math.floor(exportJob.state.progress * 100) : null;

  const header = (
    <header className="rm-ed-header">
      <h1 className="rm-visually-hidden">{project.name}</h1>
      <div className="rm-ed-header-start">
        <IconButton label={t("editor.back")} icon={<Icon name="back" />} onClick={() => void leave()} />
        {compact ? null : (
          <>
            <Button
              variant="ghost"
              className="rm-ed-name"
              aria-label={t("editor.rename", { name: project.name })}
              onClick={() => setRenaming(true)}
            >
              <span>{project.name}</span>
            </Button>
            <span className="rm-ed-save" role="status">
              {t(saveStatus === "error" ? "save.failed" : saveStatus === "saving" ? "save.saving" : "save.saved")}
            </span>
          </>
        )}
      </div>
      <div className="rm-ed-header-center">
        <Tooltip content={t("editor.undo")} shortcut={t("shortcut.undo")}>
          <IconButton label={t("editor.undo")} icon={<Icon name="undo" />} disabled={!store.canUndo()} onClick={undo} />
        </Tooltip>
        <Tooltip content={t("editor.redo")} shortcut={t("shortcut.redo")}>
          <IconButton label={t("editor.redo")} icon={<Icon name="redo" />} disabled={!store.canRedo()} onClick={redo} />
        </Tooltip>
        {/* biome-ignore lint/a11y/useSemanticElements: un groupe nommé, pas un jeu de champs de formulaire */}
        <div role="group" aria-label={t("format.group")}>
          <Menu
            label={ratio}
            icon={<Icon name="format" />}
            variant="ghost"
            items={Object.entries(CANVAS_PRESETS).map(([id, size]) => ({
              id,
              label: t(`format.${id as keyof typeof CANVAS_PRESETS}`),
              checked: id === ratio,
              onSelect: () => void run(reframeCommand(store.getProject(), size)),
            }))}
          />
        </div>
      </div>
      <div className="rm-ed-header-end">
        {exporting !== null && !exportJob.open ? (
          <Button onClick={exportJob.show}>{t("editor.exporting", { percent: exporting })}</Button>
        ) : (
          <Button variant={empty ? "secondary" : "primary"} onClick={exportJob.show}>
            {t("editor.export")}
          </Button>
        )}
      </div>
    </header>
  );

  const importButton = (
    <Button variant="primary" icon={<Icon name="upload" />} onClick={pick} disabled={importing !== null}>
      {t("media.import")}
    </Button>
  );
  const preview = (
    <Preview
      preview={services.preview}
      playback={playback}
      getProject={store.getProject}
      width={width}
      height={height}
      empty={empty}
      error={previewError}
      onRetry={() => {
        setPreviewError(null);
        void playback.seek(playback.time());
      }}
      importButton={importButton}
    />
  );
  const mediaList = (
    <MediaList
      media={project.media}
      importing={importing}
      thumbnails={thumbnails}
      onImport={pick}
      onCancelImport={cancelImport}
      onAdd={addToTimeline}
    />
  );
  const timeline = (
    <Timeline
      key={compact ? "compact" : "wide"}
      project={project}
      store={store}
      playback={playback}
      thumbnails={thumbnails}
      compact={compact}
      pps={zoom ?? (compact ? 60 : 80)}
      onZoom={setZoom}
      selectedId={selected}
      onSelect={setSelected}
      onError={report}
    />
  );
  const actionBar = (
    <ActionBar project={project} playback={playback} selectedId={selected} compact={compact} actions={actions} />
  );
  const overlays = (
    <>
      {dropping ? <div className="rm-ed-drop">{t("media.drop")}</div> : null}
      <ToastRegion label={t("common.notifications")} className="rm-ed-toasts">
        {notice ? (
          <Toast
            key={notice.id}
            message={notice.message}
            tone={notice.error ? "error" : "neutral"}
            closeLabel={t("common.close")}
            onDismiss={() => setNotice(null)}
            {...(notice.undo ? { undoLabel: t("common.undo"), onUndo: undo } : {})}
          />
        ) : null}
      </ToastRegion>
      <ExportDialog job={exportJob} onError={report} />
      {renaming ? (
        <RenameDialog
          name={project.name}
          onRename={(name) => run({ type: "project.rename", name })}
          onClose={() => setRenaming(false)}
        />
      ) : null}
    </>
  );

  if (compact)
    return (
      <div className="rm-ed rm-ed-compact" data-theme={theme} {...dropHandlers}>
        <MobileViewport>
          {header}
          <main className="rm-ed-main">
            <OfflineNotice />
            {preview}
            <Transport playback={playback} fps={project.canvas.fps} />
            {importing && !sheetOpen ? <ImportProgress importing={importing} onCancel={cancelImport} /> : null}
            {sheetOpen ? (
              <Sheet open title={t("media.title")} closeLabel={t("common.close")} onClose={() => setSheet(false)}>
                {mediaList}
              </Sheet>
            ) : (
              <>
                {timeline}
                {actionBar}
              </>
            )}
          </main>
          {overlays}
        </MobileViewport>
      </div>
    );

  return (
    <div className="rm-ed rm-ed-wide" data-theme={theme} {...dropHandlers}>
      {header}
      <main className="rm-ed-main">
        <OfflineNotice />
        <div className="rm-ed-workspace">
          <Panel title={t("media.title")} className="rm-ed-library">
            {mediaList}
          </Panel>
          <div className="rm-ed-stage">
            {preview}
            <Transport playback={playback} fps={project.canvas.fps} />
          </div>
        </div>
        <div className="rm-ed-bottom">
          {actionBar}
          {timeline}
        </div>
      </main>
      {overlays}
    </div>
  );
}
