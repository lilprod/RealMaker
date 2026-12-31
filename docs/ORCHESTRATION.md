# Guide de l'orchestrateur

L'orchestrateur est la session principale : il lance les agents, tient `packages/contracts/`, les fichiers de la racine (après le socle) et `docs/`, installe les dépendances et intègre les travaux.

## 1. Agents et modèles

| Agent | Dossiers | Modèle | Effort | Pourquoi |
|---|---|---|---|---|
| `architecte` | `packages/core/`, `fixtures/`, `.github/`, racine en phase 0 | opus | high | Une erreur d'historique ou de sauvegarde détruit le travail de l'utilisateur |
| `moteur-video` | `packages/engine/` | opus | high | Partie la plus incertaine ; défauts de synchronisation difficiles à voir |
| `audio` | `packages/audio/` | sonnet | high | Domaine connu, beaucoup de cas limites, résultat mesurable |
| `sous-titres` | `packages/captions/` | sonnet | high | Modèle existant à intégrer ; découpage et alignement délicats, mesurables |
| `design` | `packages/ui/` | sonnet | medium | Règles déjà écrites, contrôle visuel |
| `interface` | `packages/editor/` | sonnet | high | Timeline riche en cas limites, couverte par des tests |
| `plateformes` | `apps/` | sonnet | medium | Intégration documentée ; monter à opus pour un greffon natif d'export |
| `qualite` | `tests/`, `docs/qualite/` | sonnet | medium | Doit analyser et reproduire, pas seulement exécuter |
| `verificateur` | aucun, lecture seule | haiku | défaut | Exécute des commandes et résume les journaux |

**Escalade :** après deux échecs sur un même problème, relancer ce seul problème un cran au-dessus, avec l'erreur exacte et ce qui a été tenté.

## 2. Phases

| Phase | Agents | Pour passer à la suite |
|---|---|---|
| **0. Socle** | `architecte` | Installation, types et tests passent en CI ; historique et sauvegarde testés ; médias de test disponibles |
| **1. Tranche risquée** | `moteur-video` et `design`, puis `interface` et `plateformes` | Importer, couper, exporter en 1080p sur web, ordinateur et **vrais téléphones** ; mesures du §3 relevées |
| *Pause A* | Vous | Décision : export mobile web ou natif |
| **2. V1 essayable** | `audio`, `sous-titres`, `interface`, `moteur-video`, `plateformes`, puis `qualite` | Toutes les fonctions de phase 2 ; exigences du cahier §5 mesurées |
| *Pause B* | Vous et 5 débutants | Critère de réussite du cahier §1 |
| **3. Version complète** | Les mêmes, en parallèle | Toutes les fonctions de phase 3 |
| **4. Qualité** | `qualite` et `verificateur` signalent, les propriétaires corrigent | Aucun défaut bloquant ou majeur ouvert |
| **5. Livraison** | `plateformes` | Paquets signés, installés et mis à jour sur chaque système ; fiches des stores prêtes |

En phase 1, `moteur-video` lit et exporte avec un son simple ; `audio` le remplace en phase 2. Intégrer, vérifier et enregistrer après chaque phase.

## 3. Risque principal
**L'export vidéo sur téléphone.** Mesurer en phase 1, sur un iPhone et un Android réels, un export 1080p de 3 minutes : réussite, durée, mémoire, écart image/son, échauffement.
- Réussi dans les limites du cahier §5 : continuer.
- Sinon : greffon Capacitor natif (AVFoundation et Media3) derrière la même interface `Exporter`. Les effets doivent alors être réécrits en natif : c'est un surcoût important, à décider à la pause A.

## 4. Ce que seul un humain peut fournir
- Un **Mac avec Xcode** pour construire et essayer la version iPhone ; un iPhone et un Android.
- Comptes Apple Developer et Google Play ; certificat de signature Windows.
- Avis juridique sur les codecs ; choix définitif du nom, après recherche de marque.
- Essais des pauses A et B.

## 5. Règles de lancement
- Lancer seulement avec l'accord de l'utilisateur, une phase à la fois.
- Avant la phase 0 : `git config projet.signature "<signature de commit>"`, lue par `scripts/sauvegarde.sh`.
- Message : `Phase <n>. Fais les étapes <x> de ta fiche. Particularité : <s'il y en a une>.`
- Correction : `Problème : <attendu / obtenu>. Pour le reproduire : <commande>. Déjà tenté : <…>. Corrige la cause et ajoute un test.`
- Reprendre un agent pour corriger son propre travail ; en lancer un neuf pour un autre sujet.
- Modifier un contrat : geler les agents concernés, changer, vérifier types et tests, noter dans `DECISIONS.md`, prévenir.
- Vérifier soi-même les affirmations importantes avant de les transmettre.
