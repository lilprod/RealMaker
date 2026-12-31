# Design

## 1. Intention
Un outil calme et précis où **la vidéo est la seule chose colorée à l'écran**. L'inspiration vient d'Apple par la retenue, la finesse des détails et la fluidité, pas par la copie de ses écrans.

Trois principes :
1. **Une action principale par écran.** Le reste est accessible, jamais imposé.
2. **On touche ce qu'on modifie.** Sélectionner un élément affiche ses réglages, et rien d'autre.
3. **Rien n'est grave.** Tout s'annule ; pas de confirmation pour une action annulable.

## 2. Fondations

| Élément | Règle |
|---|---|
| Thème | Sombre par défaut dans l'éditeur, clair disponible, suit le système ailleurs |
| Fonds, texte, accent, alerte | Valeurs des deux thèmes ci-dessous ; trois niveaux de fond, sans dégradé |
| Usage de l'accent | Un or doux, réservé à la sélection, à la tête de lecture et à l'action principale |
| Usage de l'alerte | Toujours accompagnée d'un texte ou d'une icône |
| Police | `system-ui`, avec Inter en repli |
| Tailles | 12, 13, 15, 17, 22, 28, 40 px ; graisses 400, 500, 600 |
| Espacement | Multiples de 4 ; marges de 16 (mobile) et 24 (ordinateur) |
| Rayons | 6 clips, 10 contrôles, 16 panneaux |
| Flou d'arrière-plan | Panneaux flottants et souris seulement ; fond opaque au toucher, jamais au-dessus de la vidéo en lecture |
| Icônes | Lucide, trait 1,5 px |
| Mouvement | 120 ms (retour), 240 ms (panneaux) ; suit `prefers-reduced-motion` |

Les valeurs font foi dans `packages/ui/src/tokens.css` :

| Couleur | Sombre | Clair |
|---|---|---|
| Fonds | `#0B0B0D`, `#141416`, `#1C1C1F` | `#ECECEF`, `#F7F7F8`, `#FFFFFF` |
| Texte principal, secondaire | `#F5F5F7`, `#A1A1A6` | `#1D1D1F`, `#55555B` |
| Accent, texte sur l'accent | `#E3B677`, `#0B0B0D` | `#855A1E`, `#FFFFFF` |
| Alerte | `#FF6961` | `#B3261E` |
| Contour de contrôle, filet, clip | `#737378`, `#2C2C30`, `#27272B` | `#77777E`, `#D8D8DD`, `#DCDCE1` |

**À ne pas utiliser :** la police SF Pro hors des appareils Apple, les SF Symbols, les noms et visuels d'Apple. Leurs licences l'interdisent ou les limitent à ses plateformes. `system-ui` affiche déjà la police native sur chaque système.

## 3. Écrans
**Accueil :** projets récents en grandes vignettes, un bouton « Nouveau projet ».

**Éditeur, ordinateur :**
```
┌────────────────────────────────────────────────────┐
│ ‹ Projet        ↶ ↷        9:16 ▾        Exporter  │
├──────────┬──────────────────────────┬──────────────┤
│ Médias   │                          │ Réglages de  │
│ Texte    │          Aperçu          │ la sélection │
│ Musique  │                          │              │
│ Sous-t.  │        ◁  ▷  ▷|          │              │
├──────────┴──────────────────────────┴──────────────┤
│ Timeline : sous-titres, vidéo, voix, musique       │
└────────────────────────────────────────────────────┘
```
**Éditeur, téléphone :** aperçu en haut, timeline au milieu, barre d'outils en bas à portée du pouce. Les réglages s'ouvrent dans une feuille qui laisse l'aperçu visible. La tête de lecture reste au centre et la timeline défile dessous.

**Export :** un choix simple (« Pour les réseaux », « Meilleure qualité », « Fichier léger »), le détail technique replié.

## 4. Interactions
- Aimantation aux bords, à la tête de lecture et aux mots des sous-titres, avec repère visible et vibration sur mobile.
- Pincer pour zoomer ; sur ordinateur, Ctrl/Cmd + molette.
- Pendant le rognage, l'aperçu montre l'image du bord déplacé.
- Sous-titres : cliquer sur un mot y amène la lecture ; corriger se fait dans le texte, comme dans un document.
- Raccourcis : Espace lecture, S diviser, Suppr supprimer, Ctrl/Cmd+Z annuler, ←/→ image par image, J/K/L navigation.

## 5. États
Chaque écran définit : vide, chargement, erreur, plein, hors ligne.
- **Vide :** une phrase et une action.
- **Attente :** progression réelle et bouton Annuler dès 1 seconde ; le montage reste possible pendant une transcription.
- **Erreur :** ce qui s'est passé, puis quoi faire. Pas de code technique ni de « Oups ».

## 6. Accessibilité
Contraste de 4,5:1 pour le texte et 3:1 pour les contrôles ; cibles de 44 px au toucher et 28 px à la souris ; focus toujours visible ; noms accessibles sur toutes les icônes. Tout glissement a un équivalent au clavier et sans glisser (WCAG 2.5.7).

## 7. Ton
Vouvoiement, phrases courtes, verbes d'action. « Exporter », pas « Lancer le rendu ». « Vidéo allégée », pas « proxy ».
