import type { Project } from "@realmaker/contracts";
import { Button, Menu, Tooltip } from "@realmaker/ui";
import { useSyncExternalStore } from "react";
import { type Key, useI18n } from "../i18n/index.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { findClip, roundToFrame } from "../timeline/ops.ts";
import { extendEdit, targetClip } from "./actions.ts";
import type { Playback } from "./playback.ts";

export type Actions = {
  media: () => void;
  split: () => void;
  cut: (edge: "start" | "end") => void;
  extend: (edge: "start" | "end") => void;
  move: (direction: -1 | 1) => void;
  remove: () => void;
};

type ActionBarProps = {
  project: Project;
  playback: Playback;
  selectedId: string | null;
  compact: boolean;
  actions: Actions;
};

export function ActionBar({ project, playback, selectedId, compact, actions }: ActionBarProps) {
  const { t } = useI18n();
  // Pendant la lecture, les boutons restent actifs : la barre ne se redessine pas à chaque bord de clip.
  const canCut = useSyncExternalStore(
    (notify) => {
      const offTime = playback.onTime(notify);
      const offPlaying = playback.onPlaying(notify);
      return () => {
        offTime();
        offPlaying();
      };
    },
    () =>
      playback.playing() || Boolean(targetClip(project, selectedId, roundToFrame(playback.time(), project.canvas.fps))),
  );
  const found = selectedId ? findClip(project, selectedId) : undefined;
  const editable = found && !found.track.locked;
  const canMoveLeft = editable && found.index > 0;
  const canMoveRight = editable && found.index < found.track.clips.length - 1;

  const move = (key: Key, icon: IconName, direction: -1 | 1, disabled: boolean) => ({
    id: key,
    label: t(key),
    icon: <Icon name={icon} />,
    disabled,
    onSelect: () => actions.move(direction),
  });
  const extend = (key: Key, edge: "start" | "end") => ({
    id: key,
    label: t(key),
    disabled: !selectedId || !extendEdit(project, selectedId, edge),
    onSelect: () => actions.extend(edge),
  });

  const button = (key: Key, icon: IconName, onClick: () => void, disabled: boolean, hint?: Key, shortcut?: Key) => {
    const element = (
      <Button variant="ghost" icon={<Icon name={icon} />} disabled={disabled} onClick={onClick}>
        {t(key)}
      </Button>
    );
    return !hint || compact ? (
      element
    ) : (
      <Tooltip content={t(hint)} {...(shortcut ? { shortcut: t(shortcut) } : {})}>
        {element}
      </Tooltip>
    );
  };

  return (
    <div className="rm-ed-actions" role="toolbar" aria-label={t("actions.group")}>
      {compact && !editable ? button("actions.media", "film", actions.media, false) : null}
      {button("actions.split", "split", actions.split, !canCut, "actions.splitHint", "shortcut.split")}
      {button("actions.trimStart", "trimStart", () => actions.cut("start"), !canCut, "actions.trimStartHint")}
      {button("actions.trimEnd", "trimEnd", () => actions.cut("end"), !canCut, "actions.trimEndHint")}
      {editable || !compact ? (
        <>
          {compact ? null : (
            <>
              {button("actions.moveLeft", "left", () => actions.move(-1), !canMoveLeft)}
              {button("actions.moveRight", "right", () => actions.move(1), !canMoveRight)}
            </>
          )}
          {button("actions.delete", "trash", actions.remove, !editable)}
          {/* Sur téléphone, le déplacement rejoint ce menu : six boutons ne tiendraient pas sous le pouce. */}
          <Menu
            label={t("actions.more")}
            icon={<Icon name="plus" />}
            variant="ghost"
            disabled={!editable}
            items={[
              ...(compact
                ? [
                    move("actions.moveLeft", "left", -1, !canMoveLeft),
                    move("actions.moveRight", "right", 1, !canMoveRight),
                  ]
                : []),
              extend("actions.extendStart", "start"),
              extend("actions.extendEnd", "end"),
            ]}
          />
        </>
      ) : null}
    </div>
  );
}
