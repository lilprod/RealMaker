import {
  Captions,
  ChevronLeft,
  Clapperboard,
  Copy,
  Film,
  Magnet,
  Music,
  Play,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
  Type,
  Undo2,
  Upload,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
  Button,
  type ButtonVariant,
  Dialog,
  EmptyState,
  IconButton,
  Menu,
  type MenuItem,
  MobileViewport,
  Panel,
  Progress,
  Sheet,
  Slider,
  TextField,
  Toast,
  ToastRegion,
  Tooltip,
} from "../src/index.ts";
import { type Key, type Lang, messages } from "./i18n.ts";
import "./demo-tokens.css";
import "./demo.css";

type T = (key: Key) => string;
type Theme = "system" | "dark" | "light";

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost", "danger"];
const FORCED = ["hover", "focus", "active"] as const;
const COLORS = [
  "bg",
  "surface",
  "raised",
  "text",
  "text-muted",
  "accent",
  "on-accent",
  "danger",
  "line",
  "control",
  "clip",
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="demo-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function State({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="demo-state">
      {children}
      <small>{name}</small>
    </div>
  );
}

function DemoSlider({
  t,
  label,
  initial,
  ...range
}: {
  t: T;
  label: Key;
  initial: number;
  min: number;
  max: number;
  unit?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Slider
      {...range}
      label={t(label)}
      value={value}
      defaultValue={range.min < 0 ? 0 : 100}
      resetLabel={`${t("reset")} : ${t(label)}`}
      inputLabel={`${t("exact")} : ${t(label)}`}
      onChange={setValue}
      onCommit={setValue}
    />
  );
}

export function App() {
  const query = new URLSearchParams(window.location.search);
  const [theme, setTheme] = useState<Theme>((query.get("theme") as Theme | null) ?? "system");
  const [lang, setLang] = useState<Lang>(query.get("lang") === "en" ? "en" : "fr");
  const t: T = (key) => messages[lang][key];

  useEffect(() => {
    document.documentElement.lang = lang;
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [lang, theme]);

  return (
    <main className="demo">
      <header className="demo-header">
        <h1>{t("title")}</h1>
        <div className="demo-row">
          <Menu
            label={t("theme")}
            items={(["system", "dark", "light"] as const).map((id) => ({
              id,
              label: t(`theme.${id}`),
              checked: theme === id,
              onSelect: () => setTheme(id),
            }))}
          />
          <Button variant="ghost" onClick={() => setLang(lang === "fr" ? "en" : "fr")}>
            {t("lang")}
          </Button>
        </div>
      </header>
      <Gallery t={t} />
      <Section title={t("desktop")}>
        <DesktopMockup t={t} />
      </Section>
      <Section title={t("phone")}>
        <PhoneMockup t={t} />
      </Section>
    </main>
  );
}

function Gallery({ t }: { t: T }) {
  const [snapOn, setSnapOn] = useState(true);
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState(0);
  const [format, setFormat] = useState<Key>("vertical");

  const actions: MenuItem[] = [
    { id: "split", label: t("split"), icon: <Scissors />, shortcut: "S", onSelect: () => {} },
    { id: "duplicate", label: t("duplicate"), icon: <Copy />, disabled: true, onSelect: () => {} },
    { id: "delete", label: t("delete"), icon: <Trash2 />, danger: true, onSelect: () => setToast((n) => n + 1) },
  ];

  return (
    <>
      <Section title={t("colors")}>
        <div className="demo-row">
          {COLORS.map((name) => (
            <State key={name} name={name}>
              <span className="demo-swatch" style={{ background: `var(--rm-color-${name})` }} />
            </State>
          ))}
        </div>
      </Section>

      <Section title={t("buttons")}>
        {VARIANTS.map((variant) => {
          const label = t(
            variant === "primary"
              ? "export"
              : variant === "danger"
                ? "delete"
                : variant === "ghost"
                  ? "cancel"
                  : "import",
          );
          return (
            <div key={variant} className="demo-row">
              <State name={t("state.rest")}>
                <Button variant={variant}>{label}</Button>
              </State>
              {FORCED.map((state) => (
                <State key={state} name={t(`state.${state}`)}>
                  <Button variant={variant} data-state={state}>
                    {label}
                  </Button>
                </State>
              ))}
              <State name={t("state.disabled")}>
                <Button variant={variant} disabled>
                  {label}
                </Button>
              </State>
              <State name={t("state.busy")}>
                <Button variant={variant} busy>
                  {label}
                </Button>
              </State>
            </div>
          );
        })}
      </Section>

      <Section title={t("iconButtons")}>
        <div className="demo-row">
          <State name={t("state.rest")}>
            <IconButton label={t("split")} icon={<Scissors />} />
          </State>
          {FORCED.map((state) => (
            <State key={state} name={t(`state.${state}`)}>
              <IconButton label={t("split")} icon={<Scissors />} data-state={state} />
            </State>
          ))}
          <State name={t("state.disabled")}>
            <IconButton label={t("split")} icon={<Scissors />} disabled />
          </State>
          <State name={t("state.selected")}>
            <IconButton label={t("snap")} icon={<Magnet />} pressed={snapOn} onClick={() => setSnapOn(!snapOn)} />
          </State>
        </div>
      </Section>

      <div className="demo-grid">
        <Section title={t("sliders")}>
          <DemoSlider t={t} label="volume" initial={80} min={0} max={200} unit="%" />
          <DemoSlider t={t} label="brightness" initial={-15} min={-100} max={100} />
          <div data-state="focus">
            <DemoSlider t={t} label="opacity" initial={100} min={0} max={100} unit="%" />
          </div>
          <DemoSlider t={t} label="opacity" initial={40} min={0} max={100} unit="%" disabled />
        </Section>

        <Section title={t("fields")}>
          <TextField label={t("projectName")} placeholder={t("placeholder")} hint={t("hint")} />
          <TextField label={`${t("projectName")} (${t("state.filled")})`} defaultValue={t("placeholder")} />
          <TextField label={`${t("projectName")} (${t("state.focus")})`} data-state="focus" />
          <TextField label={`${t("projectName")} (${t("state.error")})`} error={t("nameError")} />
          <TextField label={`${t("projectName")} (${t("state.disabled")})`} disabled defaultValue={t("placeholder")} />
        </Section>

        <Section title={t("menus")}>
          <div className="demo-row">
            <Menu
              label={t("format")}
              icon={<Film />}
              items={(["vertical", "wide", "square"] as const).map((id) => ({
                id,
                label: t(id),
                checked: format === id,
                onSelect: () => setFormat(id),
              }))}
            />
            <Menu label={t("clipActions")} icon={<Scissors />} iconOnly items={actions} />
            <Menu label={t("format")} disabled items={actions} />
          </div>
        </Section>

        <Section title={t("tooltips")}>
          <div className="demo-row">
            <Tooltip content={t("tooltipSplit")} shortcut="S">
              <IconButton label={t("split")} icon={<Scissors />} variant="secondary" />
            </Tooltip>
          </div>
        </Section>

        <Section title={t("panels")}>
          <Panel title={t("panelDocked")} className="demo-outlined">
            <p>{t("panelText")}</p>
          </Panel>
          <div className="demo-backdrop">
            <Panel title={t("panelFloating")} floating>
              <p>{t("panelText")}</p>
            </Panel>
          </div>
        </Section>

        <Section title={t("progress")}>
          <Progress label={t("preparing")} cancelLabel={t("cancel")} onCancel={() => {}} />
          <Progress
            label={t("exporting")}
            value={0.42}
            valueText={t("percent42")}
            cancelLabel={t("cancel")}
            onCancel={() => {}}
          />
          <Progress label={t("done")} value={1} valueText={t("percent100")} />
        </Section>

        <Section title={t("toasts")}>
          <div className="demo-toast">
            <Toast
              message={t("clipDeleted")}
              undoLabel={t("undo")}
              onUndo={() => {}}
              closeLabel={t("close")}
              onDismiss={() => {}}
              duration={null}
            />
          </div>
          <div className="demo-toast">
            <Toast message={t("saved")} closeLabel={t("close")} onDismiss={() => {}} duration={null} />
          </div>
          <div className="demo-toast">
            <Toast message={t("importError")} tone="error" closeLabel={t("close")} onDismiss={() => {}} />
          </div>
          <div className="demo-row">
            <Button onClick={() => setToast((n) => n + 1)}>{t("showToast")}</Button>
          </div>
        </Section>

        <Section title={t("empty")}>
          <EmptyState
            icon={<Clapperboard />}
            message={t("emptyMessage")}
            action={<Button icon={<Upload />}>{t("import")}</Button>}
          />
        </Section>

        <Section title={`${t("dialog")} · ${t("sheet")}`}>
          <div className="demo-row">
            <Button onClick={() => setDialog(true)}>{t("openDialog")}</Button>
            <Button onClick={() => setSheet(true)}>{t("openSheet")}</Button>
          </div>
          {sheet ? (
            <div className="demo-phone">
              <MobileViewport contained>
                <Preview t={t} />
                <Sheet open title={t("settings")} closeLabel={t("close")} onClose={() => setSheet(false)}>
                  <DemoSlider t={t} label="volume" initial={80} min={0} max={200} unit="%" />
                  <TextField label={t("projectName")} />
                </Sheet>
              </MobileViewport>
            </div>
          ) : null}
        </Section>
      </div>

      <Dialog
        open={dialog}
        title={t("dialogTitle")}
        description={t("dialogText")}
        onClose={() => setDialog(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setDialog(false)}>
              {t("cancel")}
            </Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              {t("delete")}
            </Button>
          </>
        }
      />

      <ToastRegion label={t("toasts")}>
        {toast > 0 ? (
          <Toast
            key={toast}
            message={t("clipDeleted")}
            undoLabel={t("undo")}
            onUndo={() => {}}
            closeLabel={t("close")}
            onDismiss={() => setToast(0)}
          />
        ) : null}
      </ToastRegion>
    </>
  );
}

function Preview({ t }: { t: T }) {
  return (
    <div className="rm-mobile-preview demo-preview" role="img" aria-label={t("preview")}>
      <div className="demo-frame">
        <span>{t("caption1")}</span>
      </div>
    </div>
  );
}

function Transport({ t }: { t: T }) {
  return (
    <div className="demo-transport">
      <IconButton label={t("previous")} icon={<SkipBack />} />
      <IconButton label={t("play")} icon={<Play />} />
      <IconButton label={t("next")} icon={<SkipForward />} />
    </div>
  );
}

function Timeline({ t }: { t: T }) {
  const tracks: [Key, ReactNode][] = [
    [
      "captions",
      [
        <span key="a" className="demo-clip">
          {t("caption1")}
        </span>,
        <span key="b" className="demo-clip">
          {t("caption2")}
        </span>,
      ],
    ],
    [
      "video",
      [
        <span key="a" className="demo-clip demo-clip-tall demo-clip-selected" />,
        <span key="b" className="demo-clip demo-clip-tall" />,
      ],
    ],
    ["voice", <span key="a" className="demo-clip demo-wave" />],
    ["music", <span key="a" className="demo-clip demo-wave" />],
  ];
  return (
    <div className="demo-timeline" role="img" aria-label={t("timeline")}>
      {tracks.map(([name, clips]) => (
        <div key={name} className="demo-track">
          <span className="demo-track-name">{t(name)}</span>
          <div className="demo-lane">{clips}</div>
        </div>
      ))}
      <span className="demo-playhead" />
    </div>
  );
}

const TOOLS: [Key, ReactNode][] = [
  ["media", <Film key="i" />],
  ["text", <Type key="i" />],
  ["music", <Music key="i" />],
  ["shortCaptions", <Captions key="i" />],
];

function Settings({ t }: { t: T }) {
  return (
    <>
      <DemoSlider t={t} label="volume" initial={80} min={0} max={200} unit="%" />
      <DemoSlider t={t} label="brightness" initial={0} min={-100} max={100} />
      <DemoSlider t={t} label="opacity" initial={100} min={0} max={100} unit="%" />
    </>
  );
}

function DesktopMockup({ t }: { t: T }) {
  return (
    <div className="demo-desktop-host">
      <p className="demo-narrow">{t("tooNarrow")}</p>
      <div className="demo-desktop">
        <div className="demo-bar">
          <Button variant="ghost" icon={<ChevronLeft />}>
            {t("project")}
          </Button>
          <div className="demo-bar-center">
            <IconButton label={t("undo")} icon={<Undo2 />} />
            <IconButton label={t("redo")} icon={<Redo2 />} disabled />
            <Menu
              label={t("vertical")}
              variant="ghost"
              items={[{ id: "v", label: t("vertical"), checked: true, onSelect: () => {} }]}
            />
          </div>
          <Button variant="primary">{t("export")}</Button>
        </div>
        <nav className="demo-rail" aria-label={`${t("tools")} · ${t("desktop")}`}>
          {TOOLS.map(([key, icon], index) => (
            <Button key={key} variant="ghost" icon={icon} aria-current={index === 0 ? "true" : undefined}>
              {t(key === "shortCaptions" ? "captions" : key)}
            </Button>
          ))}
        </nav>
        <div className="demo-stage">
          <Preview t={t} />
          <Transport t={t} />
        </div>
        <Panel title={t("settings")} className="demo-inspector">
          <Settings t={t} />
        </Panel>
        <Timeline t={t} />
      </div>
    </div>
  );
}

function PhoneMockup({ t }: { t: T }) {
  const [sheet, setSheet] = useState(false);
  return (
    <div className="demo-phones">
      {[false, true].map((withSheet) => (
        <div key={String(withSheet)} className="demo-phone" data-rm-touch>
          <MobileViewport contained>
            <div className="demo-bar">
              <IconButton label={t("back")} icon={<ChevronLeft />} />
              <div className="demo-bar-center">
                <IconButton label={t("undo")} icon={<Undo2 />} />
                <IconButton label={t("redo")} icon={<Redo2 />} disabled />
              </div>
              <Button variant="primary">{t("export")}</Button>
            </div>
            <Preview t={t} />
            <Transport t={t} />
            {withSheet ? (
              // La seconde maquette montre la feuille ouverte, sans prendre le focus au chargement.
              <StaticSheet t={t} />
            ) : (
              <>
                <Timeline t={t} />
                <nav className="demo-toolbar" aria-label={t("tools")}>
                  {TOOLS.map(([key, icon]) => (
                    <Button key={key} variant="ghost" icon={icon} onClick={() => setSheet(!sheet)}>
                      {t(key)}
                    </Button>
                  ))}
                </nav>
                <Sheet open={sheet} title={t("settings")} closeLabel={t("close")} onClose={() => setSheet(false)}>
                  <Settings t={t} />
                </Sheet>
              </>
            )}
          </MobileViewport>
        </div>
      ))}
    </div>
  );
}

function StaticSheet({ t }: { t: T }) {
  const [open, setOpen] = useState(true);
  return (
    <Sheet open={open} autoFocus={false} title={t("settings")} closeLabel={t("close")} onClose={() => setOpen(false)}>
      <Settings t={t} />
    </Sheet>
  );
}
