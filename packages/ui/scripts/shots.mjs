/**
 * Captures de la démonstration (serveur lancé au préalable).
 * Usage : node scripts/shots.mjs <dossier> [url]
 * Signale tout débordement horizontal et toute erreur de console.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const [out, url = "http://localhost:5173/"] = process.argv.slice(2);
if (!out) throw new Error("Dossier de sortie manquant");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
let failures = 0;
for (const width of [390, 1024, 1440]) {
  for (const theme of ["dark", "light"]) {
    const touch = width === 390;
    const context = await browser.newContext({
      viewport: { width, height: touch ? 844 : 900 },
      deviceScaleFactor: 2,
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${url}?theme=${theme}`);
    await page.locator(".demo-phones").waitFor();
    await page.evaluate(() => document.fonts.ready);
    const name = (part) => join(out, `${width}-${theme}-${part}.png`);
    await page.screenshot({ path: name("page"), fullPage: true });
    const desktop = page.locator(".demo-desktop");
    if (await desktop.isVisible()) await desktop.screenshot({ path: name("desktop") });
    await page.locator(".demo-phones").screenshot({ path: name("phone") });

    // Débordement : la page, puis tout élément qui dépasse la fenêtre ou dont le contenu est coupé en largeur.
    const overflow = await page.evaluate(() => {
      const found = [];
      const root = document.documentElement;
      if (root.scrollWidth > root.clientWidth) found.push(`page : ${root.scrollWidth} > ${root.clientWidth}`);
      for (const element of document.querySelectorAll("body *")) {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || element.closest(".rm-visually-hidden")) continue;
        const cut =
          element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).textOverflow !== "ellipsis";
        const clipped = cut && !element.matches("input, .rm-progress-track, .rm-slider-track, .demo-frame");
        if (rect.right > root.clientWidth + 0.5 || rect.left < -0.5 || clipped)
          found.push(`${element.tagName.toLowerCase()}.${element.getAttribute("class")}`);
      }
      return found;
    });

    // États superposés : menu, info-bulle, dialogue, notification, feuille ouverte par l'utilisateur.
    await page.getByRole("button", { name: "Actions du clip" }).click();
    await page.screenshot({ path: name("menu") });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Ouvrir le dialogue" }).click();
    await page.screenshot({ path: name("dialog") });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Afficher une notification" }).click();
    await page.screenshot({ path: name("toast") });
    if (!touch) {
      await page.locator(".rm-tooltip-anchor button").hover();
      await page.locator(".rm-tooltip:popover-open").waitFor();
      await page.screenshot({ path: name("tooltip") });
    }

    if (overflow.length || errors.length) failures++;
    console.log(
      `${width} ${theme} : ${overflow.length} débordement(s), ${errors.length} erreur(s)`,
      ...overflow.slice(0, 8),
      ...errors,
    );
    await context.close();
  }
}
await browser.close();
process.exitCode = failures ? 1 : 0;
