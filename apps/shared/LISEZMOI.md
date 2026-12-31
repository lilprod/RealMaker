# Code partagé entre les applications

Ce dossier n'est pas un module (pas de `package.json`) : il est lu par l'alias `@shared` de Vite, Vitest et
TypeScript. Il n'importe aucune bibliothèque à l'exécution : tout ce dont il a besoin lui est passé par
l'application, qui seule déclare ses dépendances. Seuls des `import type` sont permis (et `node:` côté tests).
