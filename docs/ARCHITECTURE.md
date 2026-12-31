# Architecture

## 1. Vue d'ensemble
```
apps/web   apps/desktop (Electron)   apps/mobile (Capacitor)
      \            |                     /
       assemblent les modules et fournissent PlatformAdapter
                   |
            packages/editor  ──  packages/ui
            (écrans)             (composants)
                   |
            @realmaker/contracts  (types et interfaces, sans logique métier)
        /          |            \              \
     core        engine        audio        captions
  (commandes,   (décodage,    (mixage,     (transcription,
  historique)  effets, export) voix)       styles, SRT)
```
Un module ne connaît les autres que par les interfaces de `contracts`. Chacun se développe et se teste avec des implémentations factices.

## 2. Technologies

| Besoin | Choix | Licence |
|---|---|---|
| Langage, interface, construction | TypeScript, React, Vite | Apache-2.0, MIT |
| Validation du format de projet | Zod | MIT |
| Ordinateur | Electron | MIT |
| Mobile | Capacitor, avec greffons natifs si nécessaire | MIT |
| Décodage et encodage | WebCodecs (accélération matérielle) | API du navigateur |
| Lecture et écriture MP4/WebM | Mediabunny | MPL-2.0 |
| Effets | WebGL 2 ; WebGPU non requis | API du navigateur |
| Son | Web Audio, AudioWorklet | API du navigateur |
| Transcription | Whisper par transformers.js, en worker ; WebGPU, sinon WASM | Apache-2.0 (code) ; licence du modèle à vérifier |
| Tests | Vitest, Playwright | MIT, Apache-2.0 |

FFmpeg n'est pas prévu : sa version avec H.264 logiciel (x264) est sous GPL.

## 3. Flux
**Modifier :** `editor` émet une `Command` → `core` l'applique, valide le projet, l'ajoute à l'historique → les abonnés reçoivent le nouveau projet. Le projet est immuable.

**Lire :** `AudioPlayer` donne l'heure ; `PreviewPlayer` affiche l'image correspondante et saute des images s'il est en retard. Le son n'attend jamais l'image.

**Exporter :** `Exporter` compose chaque image avec le même code que l'aperçu, demande le son à `AudioRenderer` et les sous-titres à `CaptionRenderer`, puis écrit au fil de l'eau.

**Transcrire :** `Transcriber` mixe les seules voix (sans musique), les découpe aux silences, transcrit, puis rend des sous-titres datés sur la timeline.

`engine` reçoit `AudioPlayer`, `AudioRenderer` et `CaptionRenderer` à la construction. `audio` et `captions` reçoivent `MediaReader`.

## 4. Temps
Entiers en microsecondes partout. L'image n° `n` commence à `round(n × 1e6 × den / num)` : calculer depuis `n`, jamais par additions successives, sinon le son dérive.

## 5. Stockage

| | Médias | Projets |
|---|---|---|
| Web | Copie dans OPFS | IndexedDB |
| Ordinateur | Chemin du fichier d'origine | Dossier de l'utilisateur |
| Mobile | Copie dans l'espace de l'application | Espace de l'application |

- Écriture atomique (fichier temporaire puis renommage), avec une version précédente conservée.
- Le web demande le stockage persistant ; sans accord, prévenir que le navigateur peut effacer les projets.
- Toute évolution du format augmente `SCHEMA_VERSION` et s'accompagne d'une migration testée sur un ancien fichier.

## 6. Performances
- Décodage, composition, export et transcription hors du fil principal.
- `VideoFrame.close()` systématique : une image oubliée bloque vite le décodeur.
- Taille des files d'attente bornée, surtout sur mobile où le système ferme l'application trop gourmande.
- Web : en-têtes COOP et COEP pour le WASM multifil ; prévoir le repli sans eux.

## 7. Sécurité
- Electron : `contextIsolation` et `sandbox` actifs, `nodeIntegration` désactivé, API minimale et validée dans le preload, aucune page distante.
- CSP stricte. Fichiers de projet et sous-titres importés traités comme non fiables : validés, jamais injectés en HTML.
- Modèles téléchargés contrôlés par empreinte.
- Paquets signés ; mises à jour vérifiées avant installation.
