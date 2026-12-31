import type { Plugin } from "vite";

/**
 * Rien ne vient d'ailleurs que du site, et `connect-src` interdit tout envoi vers un serveur tiers. `blob:` sert
 * aux vignettes et aux fichiers produits sur l'appareil.
 */
const CSP = [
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

/** Balise ajoutée à la construction seulement : le serveur de développement injecte des scripts en ligne. */
export const csp = (): Plugin => ({
  name: "realmaker-csp",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
  ],
});
