# RealMaker

Application de montage vidéo (ordinateur, web, mobile). **Finalité : permettre à une personne sans formation de produire une vidéo soignée, sous-titrée et prête à publier, depuis n'importe quel appareil.**

## Règles communes
- Ne modifie que les dossiers de ta fiche. Problème ailleurs : signale-le.
- `packages/contracts/` est gelé : tout changement passe par l'orchestrateur.
- Ne lis que les documents cités dans ta fiche.
- Pile : TypeScript strict, pnpm, React, Vite, Vitest, Playwright. Nouvelle dépendance : la demander, avec sa licence. GPL et AGPL refusées.
- Un module n'importe les autres que par `@realmaker/contracts`. Seuls `apps/` assemblent les implémentations ; `editor` peut aussi importer `ui`, et `core` dans ses tests. `fixtures` est réservé aux tests et à `apps/`.
- Aucun média, texte ou nom de fichier de l'utilisateur ne quitte l'appareil ni n'entre dans un journal.
- Textes visibles : clés de traduction, français et anglais. Code et identifiants en anglais, commentaires en français.
- Détail mineur ambigu : le plus simple, et signale-le. Contrat ou périmètre : arrête-toi et demande.
- Ne désactive jamais un test, n'invente jamais un résultat. Ce qui n'a pas été essayé sur un vrai appareil est « non vérifié ».
- Après chaque étape : `scripts/sauvegarde.sh "<agent> : <ce qui est fait>" <tes dossiers>`. Aucune autre commande Git qui écrit.

## Commandes
`pnpm install` · `pnpm typecheck` · `pnpm test` · tout vérifier : `pnpm check` · médias de test : `pnpm fixtures:media` · un seul module : `pnpm --filter @realmaker/<module> test`

## Rapport final (25 lignes maximum, sans recopier de code)
1. Livré  2. Preuves : commandes et résultats réels  3. Non fait ou non vérifié  4. Problèmes hors périmètre  5. Décisions prises
