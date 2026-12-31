import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  Button,
  Dialog,
  IconButton,
  Menu,
  MobileViewport,
  Progress,
  Sheet,
  TextField,
  Toast,
  ToastRegion,
  Tooltip,
} from "../src/index.ts";
import { $, byName, byText, cleanup, render } from "./render.tsx";

afterEach(async () => {
  cleanup();
  await page.viewport(1024, 768);
});

const focused = () => document.activeElement?.textContent ?? "";

describe("boutons", () => {
  it("Entrée et Espace activent ; occupé n'agit pas mais reste focalisable", async () => {
    const onClick = vi.fn();
    const onBusy = vi.fn();
    render(
      <>
        <Button onClick={onClick}>Aller</Button>
        <Button busy onClick={onBusy}>
          Occupé
        </Button>
      </>,
    );
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(focused()).toBe("Occupé");
    expect(onBusy).not.toHaveBeenCalled();
  });
});

describe("menu", () => {
  const select = vi.fn();
  const items = [
    { id: "a", label: "Alpha", onSelect: () => select("a") },
    { id: "b", label: "Bêta", disabled: true, onSelect: () => select("b") },
    { id: "c", label: "Gamma", onSelect: () => select("c") },
  ];
  const menu = () => $("[role=menu]");

  it("s'ouvre, se parcourt en sautant l'indisponible, choisit et rend le focus", async () => {
    select.mockClear();
    render(<Menu label="Actions" items={items} />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(focused).toBe("Alpha");
    await userEvent.keyboard("{ArrowDown}");
    expect(focused()).toBe("Gamma");
    await userEvent.keyboard("{ArrowDown}");
    expect(focused()).toBe("Alpha");
    await userEvent.keyboard("g");
    expect(focused()).toBe("Gamma");
    await userEvent.keyboard("{Enter}");
    expect(select.mock.calls).toEqual([["c"]]);
    expect(menu().matches(":popover-open")).toBe(false);
    expect(focused()).toBe("Actions");
  });
  it("flèche haut ouvre sur le dernier ; Échap ferme sans choisir", async () => {
    select.mockClear();
    render(<Menu label="Actions" items={items} />);
    byText("Actions").focus();
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(focused).toBe("Gamma");
    await userEvent.keyboard("{Escape}");
    expect(menu().matches(":popover-open")).toBe(false);
    expect(focused()).toBe("Actions");
    expect(select).not.toHaveBeenCalled();
  });
  it("reste dans la fenêtre près d'un bord", async () => {
    await page.viewport(390, 600);
    render(
      <div style={{ position: "fixed", right: 0, bottom: 0 }}>
        <Menu label="Actions" items={items} />
      </div>,
    );
    await userEvent.click(byText("Actions"));
    await expect.poll(() => menu().style.left).not.toBe("");
    const rect = menu().getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(390);
    expect(rect.bottom).toBeLessThanOrEqual(600);
  });
});

describe("info-bulle", () => {
  it("apparaît au focus clavier, est décrite, et Échap la ferme seule", async () => {
    const outer = vi.fn();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: témoin de propagation
      <div onKeyDown={outer}>
        <Tooltip content="Coupe le clip" shortcut="S">
          <IconButton label="Diviser" icon={<span />} />
        </Tooltip>
      </div>,
    );
    await userEvent.tab();
    const tip = $("[role=tooltip]");
    await expect.poll(() => tip.matches(":popover-open")).toBe(true);
    expect(byName("Diviser").getAttribute("aria-describedby")).toBe(tip.id);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => tip.matches(":popover-open")).toBe(false);
    expect(outer).not.toHaveBeenCalled();
  });
});

function DialogHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Ouvrir</Button>
      <Dialog
        open={open}
        title="Titre"
        onClose={() => setOpen(false)}
        actions={<Button onClick={() => setOpen(false)}>Fermer</Button>}
      />
    </>
  );
}

describe("dialogue", () => {
  it("prend le focus, rend le reste inerte, Échap ferme et rend le focus", async () => {
    render(<DialogHarness />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect($("dialog").matches(":modal")).toBe(true);
    expect(focused()).toBe("Fermer");
    byText("Ouvrir").focus();
    expect(focused()).toBe("Fermer");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector("dialog")).toBeNull();
    expect(focused()).toBe("Ouvrir");
  });
});

function MobileHarness() {
  const [open, setOpen] = useState(false);
  return (
    <MobileViewport>
      <div className="rm-mobile-preview" />
      <Button onClick={() => setOpen(true)}>Réglages</Button>
      <Sheet open={open} title="Réglages" closeLabel="Fermer" onClose={() => setOpen(false)}>
        {["A", "B", "C", "D", "E", "F", "G", "H"].map((name) => (
          <TextField key={name} label={name} />
        ))}
      </Sheet>
    </MobileViewport>
  );
}

describe("feuille mobile", () => {
  const box = (selector: string) => $(selector).getBoundingClientRect();

  it.each([844, 500, 360])("ne recouvre pas l'aperçu et reste à l'écran (hauteur visible %i)", async (height) => {
    await page.viewport(390, height);
    render(<MobileHarness />);
    await userEvent.click(byText("Réglages"));
    await expect.poll(() => box(".rm-mobile").height).toBe(height);
    await expect.poll(() => box(".rm-sheet").bottom).toBeLessThanOrEqual(height + 0.5);
    expect(box(".rm-mobile-preview").height).toBeGreaterThanOrEqual(height * 0.29);
    await expect.poll(() => box(".rm-sheet").top - box(".rm-mobile-preview").bottom).toBeGreaterThanOrEqual(-0.5);
  });
  it("quand la zone visible rétrécit (comme avec un clavier), le champ saisi reste visible", async () => {
    await page.viewport(390, 844);
    render(<MobileHarness />);
    await userEvent.click(byText("Réglages"));
    const last = [...document.querySelectorAll<HTMLInputElement>(".rm-sheet input")].at(-1);
    last?.focus();
    await page.viewport(390, 480);
    await expect.poll(() => last?.getBoundingClientRect().bottom ?? 999).toBeLessThanOrEqual(480);
    expect(last?.getBoundingClientRect().top ?? 0).toBeGreaterThanOrEqual(box(".rm-sheet").top);
  });
  it("s'ouvre au clavier sans être modale, Échap ferme et rend le focus", async () => {
    render(<MobileHarness />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe($(".rm-sheet"));
    expect($(".rm-sheet").getAttribute("aria-modal")).toBeNull();
    await userEvent.tab();
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector(".rm-sheet")).toBeNull();
    expect(focused()).toBe("Réglages");
  });
});

describe("notification et progression", () => {
  it("« Annuler » s'atteint au clavier, agit et ferme", async () => {
    const onUndo = vi.fn();
    const onDismiss = vi.fn();
    render(
      <ToastRegion label="Notifications">
        <Toast message="Supprimé" undoLabel="Annuler" onUndo={onUndo} closeLabel="Fermer" onDismiss={onDismiss} />
      </ToastRegion>,
    );
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onUndo).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });
  it("le délai s'arrête tant que la notification a le focus", async () => {
    const onDismiss = vi.fn();
    render(<Toast message="Fait" closeLabel="Fermer" onDismiss={onDismiss} duration={150} />);
    byName("Fermer").focus();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(onDismiss).not.toHaveBeenCalled();
    byName("Fermer").blur();
    await expect.poll(() => onDismiss.mock.calls.length).toBe(1);
  });
  it("la progression s'annule au clavier et n'invente pas de valeur", async () => {
    const onCancel = vi.fn();
    render(<Progress label="Export" cancelLabel="Annuler" onCancel={onCancel} />);
    expect($("[role=progressbar]").hasAttribute("aria-valuenow")).toBe(false);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
