/**
 * Politique de sécurité commune : rien ne vient d'ailleurs que de l'application, et `connect-src` interdit
 * tout envoi vers un serveur tiers. `blob:` sert aux vignettes et aux fichiers produits sur l'appareil.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "worker-src 'self'",
  "connect-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");
