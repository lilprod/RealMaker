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
| 10 | Changer la vitesse garde l'extrait source et adapte la durée | C'est ce qu'attend l'utilisateur ; l'interface décale la suite dans le même `batch` |
| 11 | Historique limité à 1 000 étapes | Mémoire bornée, sans gêne en pratique |
| 12 | Tolérance de fin de source constante, 3 µs | Avec 1 µs, un clip entier accéléré était refusé ; avec une tolérance liée à la vitesse, le ralentir échouait |
| 13 | Style des maquettes validé, thème clair à accent brun doré compris | Accord de l'utilisateur sur les maquettes de la phase 1 |
| 14 | Essais iPhone d'abord dans Safari ; application Capacitor créée après la pause A | Pas de Mac disponible, et la mesure décide si l'export mobile reste web ou devient natif |
| 15 | Windows fabriqué et essayé sur une machine Windows de GitHub | L'environnement de développement est sous Linux |
| 16 | Page de mesure publiée seule sur Vercel (projet `realmaker-mesure`), sans connexion exigée, depuis un commit fixé | Accord de l'utilisateur pour la mesure sur iPhone ; à supprimer après la pause A |
