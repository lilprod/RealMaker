# Cahier des charges

## 1. Finalité
Permettre à une personne sans formation de produire une vidéo soignée, sous-titrée et prête à publier, depuis n'importe quel appareil.

**Critère de réussite :** 4 personnes sur 5 n'ayant jamais monté de vidéo exportent, sans aide et en moins de 10 minutes, une vidéo verticale d'une minute avec musique et sous-titres.

## 2. Utilisateurs
- **Créateur occasionnel**, sur téléphone : rapide, vertical, sous-titré.
- **Indépendant ou petite entreprise**, sur ordinateur : présentations, publicités, plusieurs formats d'une même vidéo.
- **Formateur ou enseignant** : voix enregistrée, sous-titres exacts, vidéos longues.

## 3. Fonctions
Phases : **1** tranche technique, **2** V1 essayable, **3** version complète, **4+** après la publication.

| Réf. | Fonction | Phase |
|---|---|---|
| M1 | Importer vidéos, sons et images ; glisser-déposer sur ordinateur | 1 |
| M2 | Couper, diviser, déplacer, supprimer, avec aimantation | 1 |
| M3 | Annuler et rétablir sans limite pratique | 1 |
| M4 | Formats 16:9, 9:16, 1:1, 4:5, modifiables en cours de montage | 1 |
| M5 | Plusieurs pistes vidéo ; position, taille, rotation, opacité | 2 |
| M6 | Vitesse de 0,25× à 4×, hauteur du son conservée | 2 |
| M7 | Titres et textes animés | 3 |
| M8 | Modèles de projet prêts à remplir | 3 |
| E1 | Réglages : luminosité, contraste, saturation, température | 2 |
| E2 | Flou, netteté, vignettage, grain | 3 |
| E3 | Transitions : fondu, fondu au noir, glissements, zoom | 3 |
| A1 | Musique : volume, fondus, forme d'onde | 2 |
| A2 | Enregistrer sa voix en regardant la vidéo | 2 |
| A3 | Baisse automatique de la musique sous la voix | 2 |
| A4 | Réduction du bruit | 3 |
| A5 | Voix de synthèse, français et anglais | 3 |
| A6 | Bibliothèque de musiques libres de droits, avec attribution | 3 |
| S1 | Sous-titres générés à partir des paroles, français et anglais | 2 |
| S2 | Correction du texte et des temps, division et fusion | 2 |
| S3 | Styles : simple, encadré, mot à mot | 2 |
| S4 | Import et export SRT et VTT | 2 |
| S5 | Autres langues ; paroles de chansons, sans garantie de qualité | 3 |
| X1 | Export MP4 en 1080p, avec progression et annulation | 1 |
| X2 | Export 4K, WebM, choix de la qualité et de la cadence | 3 |
| X3 | Partage ou enregistrement dans la galerie sur mobile | 2 |
| G1 | Sauvegarde automatique et reprise après un plantage | 2 |
| G2 | Fichier déplacé : proposer de le retrouver | 2 |
| G3 | Copies allégées pour les vidéos lourdes | 3 |
| G4 | Prise en main guidée, avec un projet d'exemple | 3 |
| G5 | Raccourcis clavier et aide associée | 2 |
| C1 | Comptes, synchronisation, abonnements, collaboration | 4+ |
| C2 | Traduction des sous-titres, images clés, étalonnage avancé, fond vert | 4+ |

## 4. Exclu de la version complète
Montage multicaméra, plugins tiers, génération de vidéo par IA, clonage de voix, publication directe sur les réseaux sociaux.

## 5. Exigences mesurables

| Domaine | Exigence |
|---|---|
| Aperçu | 30 images/s en 1080p avec 2 pistes vidéo et sous-titres, sur les appareils de référence |
| Réactivité | Tout geste d'édition visible en moins de 100 ms ; projet de 200 clips compris |
| Synchronisation | Écart image/son inférieur à 40 ms à la fin d'un export de 10 minutes |
| Export | 1080p en temps réel ou mieux sur ordinateur ; au plus 2× la durée sur téléphone |
| Fidélité | L'export est identique à l'aperçu, aux différences d'encodage près |
| Transcription | Au plus 15 % de mots erronés sur le jeu de test (parole claire, français et anglais) |
| Sauvegarde | Au plus 5 secondes de travail perdues après un arrêt brutal |
| Hors ligne | Tout fonctionne sans réseau, une fois le modèle de transcription téléchargé |
| Accessibilité | WCAG 2.2 niveau AA ; montage simple possible entièrement au clavier |
| Confidentialité | Aucun média envoyé ; aucune mesure d'usage sans accord |

**Appareils de référence** (valeurs proposées, à confirmer avec ceux dont vous disposez) : portable de 2021 à 8 Go de mémoire, iPhone 13, Android de milieu de gamme de 2022 à 6 Go.

**Navigateurs :** deux dernières versions de Chrome, Edge et Safari. Firefox : édition assurée, export selon les codecs disponibles.

## 6. Conformité
- **RGPD :** traitement local, donc pas de collecte par défaut ; politique de confidentialité obligatoire pour les stores.
- **Licences :** inventaire automatique des dépendances, polices, modèles et musiques. Les brevets H.264, HEVC et AAC demandent un avis juridique avant la commercialisation.
- **Voix de synthèse :** seulement des voix dont la licence permet l'usage commercial.
