# Décisions

| # | Décision | Raison |
|---|---|---|
| 1 | Base commune TypeScript, Electron et Capacitor | Un seul moteur et une seule interface ; trois applications natives coûteraient bien plus. Contrepartie : risque sur l'export mobile |
| 2 | Traitement sur l'appareil, sans serveur | Vie privée, hors ligne, aucun coût d'hébergement. Contrepartie : dépend de la puissance de l'appareil |
| 3 | WebCodecs et Mediabunny plutôt que FFmpeg | Accélération matérielle et licences compatibles avec une application commerciale |
| 4 | Temps en microsecondes entières | Unité de WebCodecs ; pas d'erreur d'arrondi cumulée |
| 5 | Toute modification passe par une commande | Annulation, sauvegarde et, plus tard, collaboration reposent sur un seul mécanisme |
| 6 | Le son est l'horloge maîtresse | Une image sautée se remarque peu, un son haché s'entend |
| 7 | Transition portée par le clip entrant, sans chevauchement | Format plus simple à valider ; voir `TransitionSchema` |
| 8 | Comptes, cloud et abonnements après la publication | Inutiles pour prouver la valeur du produit |
| 9 | Français et anglais dès le départ | Ajouter la traduction après coup oblige à reprendre tous les écrans |
