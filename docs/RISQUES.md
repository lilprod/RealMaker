# Risques

Gravité et probabilité : F faible, M moyenne, É élevée.

| # | Risque | P | G | Parade | Responsable |
|---|---|---|---|---|---|
| 1 | Export mobile trop lent, instable ou trop gourmand | É | É | Mesure en phase 1, repli natif (Orchestration §3) | `moteur-video`, `plateformes` |
| 2 | Encodage H.264 ou AAC absent sur certains navigateurs ou systèmes, notamment Linux | É | M | `Exporter.supported()` teste réellement ; repli WebM/Opus annoncé clairement | `moteur-video` |
| 3 | Décalage progressif entre image et son | M | É | Temps entiers, test automatique sur 10 minutes, vidéos à cadence variable dans les médias de test | `moteur-video` |
| 4 | Perte du travail de l'utilisateur | M | É | Écriture atomique, copie précédente, tests d'arrêt brutal | `architecte`, `plateformes` |
| 5 | Sous-titres médiocres : bruit, accents, noms propres, chansons | É | M | Voix isolées de la musique, correction rapide, jeu de test mesuré ; ne pas promettre les paroles chantées | `sous-titres` |
| 6 | Transcription lente sur téléphone modeste | É | M | Petit modèle par défaut, arrière-plan, annulation | `sous-titres` |
| 7 | Vidéos de téléphone particulières : HDR, rotation, HEVC, cadence variable | É | M | Une vidéo de chaque type dans `fixtures/` ; message clair si non lisible | `moteur-video` |
| 8 | Navigateur qui efface les projets | M | É | Stockage persistant, avertissement, export du projet | `plateformes` |
| 9 | Licences : codecs, modèles, voix, musiques, polices | M | É | Inventaire automatique, avis juridique avant vente | Vous, `qualite` |
| 10 | Refus par les stores | M | M | Permissions justifiées, politique de confidentialité, essai TestFlight et test interne | `plateformes` |
| 11 | Périmètre qui s'étend | É | M | Phases fermes ; toute idée nouvelle va en phase 4+ | Orchestrateur |
| 12 | Interface trop chargée | M | É | Une action principale par écran, essai avec des débutants à la pause B | `design`, `interface` |
