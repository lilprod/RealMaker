/**
 * Page de mesure, pour une personne non technique. Aucun envoi réseau ; le rapport ne contient ni nom de fichier
 * ni image. L'avancement est noté au fur et à mesure : si le téléphone ferme la page, le rapport suivant le dit.
 */
import { createWebPlatform } from "../platform/adapter.ts";
import { testCodecs } from "./codecs.ts";
import { cleanUp, measureExport, measureSync, readSource, sourceAudio } from "./measures.ts";

const SAVED = "realmaker-mesure";
/** `?duree=` raccourcit le long export, pour les essais automatiques. */
const DURATION_S = Number(new URLSearchParams(location.search).get("duree")) || 180;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = element<HTMLInputElement>("video");
const start = element<HTMLButtonElement>("start");
const status = element("status");
const progress = element<HTMLProgressElement>("progress");
const report = element<HTMLTextAreaElement>("report");
const platform = createWebPlatform({ namespace: "realmaker-mesure" });

let lines: string[] = [];
let stage = "";
let fileName = "";

/** Un message d'erreur du navigateur peut citer le fichier : son nom est retiré. */
const scrub = (text: string) => {
  const base = fileName.replace(/\.[^.]*$/, "");
  let clean = fileName ? text.replaceAll(fileName, "…") : text;
  if (base.length > 2) clean = clean.replaceAll(base, "…");
  return clean.slice(0, 300);
};
const errorLine = (error: unknown) => {
  const code = (error as { code?: string }).code;
  const message = error instanceof Error ? `${error.name} : ${error.message}` : String(error);
  return scrub(code ? `${code} (${message})` : message);
};

const save = (done: boolean) => {
  try {
    localStorage.setItem(SAVED, JSON.stringify({ done, stage, lines }));
  } catch {
    // Stockage refusé (navigation privée) : seule la reprise après fermeture est perdue.
  }
};
const show = () => {
  report.value = lines.join("\n");
  element("result").hidden = false;
};
const add = (line: string) => {
  lines.push(line);
  save(false);
  show();
};
const step = (name: string) => {
  stage = name;
  status.textContent = `${name}…`;
  save(false);
};

function system(): string[] {
  const nav = navigator as { deviceMemory?: number };
  return [
    "RealMaker, résultat de la mesure",
    `Date : ${new Date().toISOString()}`,
    `Système et navigateur : ${navigator.userAgent}`,
    `Processeurs : ${navigator.hardwareConcurrency}${nav.deviceMemory ? `, mémoire : ${nav.deviceMemory} Go` : ""}`,
    `Écran : ${screen.width} × ${screen.height}, densité ${devicePixelRatio}`,
    `Fonctions : ${["VideoEncoder", "VideoDecoder", "AudioEncoder", "AudioDecoder", "OffscreenCanvas"]
      .map((name) => `${name} ${name in window ? "oui" : "NON"}`)
      .join(", ")}`,
  ];
}

const gaps = (values: (number | null)[] | string) =>
  typeof values === "string"
    ? `échec (${scrub(values)})`
    : values.map((value) => (value === null ? "introuvable" : `${value > 0 ? "+" : ""}${value} ms`)).join(" ; ");

async function run(file: File) {
  fileName = file.name;
  lines = system();
  let hidden = 0;
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      hidden++;
      add(`Attention : la page est passée en arrière-plan pendant l'étape « ${stage} ».`);
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  const release = await platform.keepAwake().catch(() => () => {});
  await cleanUp();

  /** Chaque étape est indépendante : l'échec de l'une n'empêche pas les suivantes. */
  const attempt = async (name: string, task: () => Promise<void>) => {
    step(name);
    try {
      await task();
    } catch (error) {
      add(`${name} : ÉCHEC, ${errorLine(error)}`);
    }
  };

  const space = await navigator.storage?.estimate?.().catch(() => undefined);
  if (space?.quota) add(`Espace permis au navigateur : ${Math.round(space.quota / 1e9)} Go`);

  await attempt("Essai des codecs", async () => {
    add("");
    add("Codecs (encodage / décodage) :");
    for (const result of await testCodecs())
      add(`  ${result.name} : ${scrub(result.encode)} / ${scrub(result.decode)}`);
  });

  let info: Awaited<ReturnType<typeof readSource>>["info"] | undefined;
  await attempt("Lecture de la vidéo choisie", async () => {
    add("");
    add(`Vidéo choisie : type ${file.type || "inconnu"}, ${(file.size / 1e6).toFixed(1)} Mo`);
    const source = await readSource(file);
    info = source.info;
    const seconds = ((source.info.durationUs ?? 0) / 1e6).toFixed(1);
    add(`  ${source.info.width} × ${source.info.height}, ${seconds} s, son : ${source.info.hasAudio ? "oui" : "non"}`);
    add(`  Décodage de l'image : ${scrub(source.imageDecode)} ; du son : ${scrub(source.soundDecode)}`);
  });

  await attempt("Mesure de l'écart entre image et son", async () => {
    const sync = await measureSync();
    add("");
    add(`Écart son moins image (positif : son en retard), export ${sync.format} :`);
    add(`  lu par le système : ${gaps(sync.system)}`);
    add(`  relu par RealMaker : ${gaps(sync.engine)}`);
  });

  await attempt(`Export d'une vidéo de ${DURATION_S} secondes`, async () => {
    add("");
    add(`Export de ${DURATION_S} s en 1080p :`);
    if (!info) throw new Error("vidéo illisible, export impossible");
    progress.hidden = false;
    let last = 0;
    try {
      const result = await measureExport(file, info, DURATION_S, sourceAudio, (value) => {
        progress.value = value;
        const percent = Math.floor(value * 100);
        status.textContent = `Export : ${percent} %. Gardez cette page ouverte et l'écran allumé.`;
        if (percent >= last + 5) {
          last = percent;
          stage = `Export à ${percent} %`;
          save(false);
        }
      });
      add(`  RÉUSSI en ${result.seconds} s (${result.format})`);
      add(`  Fichier : ${result.megabytes} Mo, durée ${result.durationS} s`);
    } finally {
      progress.hidden = true;
    }
  });

  add("");
  add(hidden ? `Passages en arrière-plan : ${hidden}` : "La page est restée au premier plan.");
  add("Fin de la mesure.");
  save(true);
  await cleanUp();
  release();
  document.removeEventListener("visibilitychange", onVisibility);
}

input.addEventListener("change", () => {
  const file = input.files?.[0];
  start.disabled = !file;
  element("chosen").textContent = file ? "Vidéo choisie." : "Aucune vidéo choisie.";
});

start.addEventListener("click", () => {
  const file = input.files?.[0];
  if (!file) return;
  start.disabled = true;
  input.disabled = true;
  element("previous").hidden = true;
  element("copied").textContent = "";
  void run(file)
    .catch((error) => add(`Mesure interrompue : ${errorLine(error)}`))
    .finally(() => {
      status.textContent = "Mesure terminée. Copiez le résultat ci-dessous.";
      start.disabled = false;
      input.disabled = false;
    });
});

element("copy").addEventListener("click", () => {
  const done = () => {
    element("copied").textContent = "Résultat copié.";
  };
  const manual = () => {
    report.select();
    if (document.execCommand("copy")) done();
    else element("copied").textContent = "Touchez longuement le texte, puis « Tout sélectionner » et « Copier ».";
  };
  if (navigator.clipboard) void navigator.clipboard.writeText(report.value).then(done, manual);
  else manual();
});

// Une mesure non terminée signifie que le navigateur a fermé la page : c'est un résultat en soi.
try {
  const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null") as {
    done: boolean;
    stage: string;
    lines: string[];
  } | null;
  if (saved && !saved.done) {
    lines = [...saved.lines, "", `La page s'est fermée ou rechargée pendant : ${saved.stage}.`];
    stage = saved.stage;
    element("previous").textContent =
      "La mesure précédente s'est interrompue. Copiez son résultat ci-dessous, ou relancez une mesure.";
    element("previous").hidden = false;
    show();
    void cleanUp();
  }
} catch {
  // Rien à reprendre.
}
if (!window.isSecureContext || !("VideoEncoder" in window)) {
  lines = system();
  lines.push("Ce navigateur ne permet pas de fabriquer des vidéos (ou la page n'est pas en https).");
  show();
}
