/** Textes propres à l'application web ; ceux de l'éditeur sont dans `@realmaker/editor`. */
const fr = {
  "storage.notPersisted":
    "Ce navigateur peut effacer vos projets s'il manque de place. Exportez vos vidéos sans tarder.",
  "storage.dismiss": "J'ai compris",
  "unsupported.title": "Ce navigateur ne permet pas de monter des vidéos.",
  "unsupported.action": "Mettez-le à jour, ou ouvrez RealMaker avec Chrome, Edge ou Safari récent.",
};
export type TextKey = keyof typeof fr;
const en: Record<TextKey, string> = {
  "storage.notPersisted": "This browser may delete your projects when space runs low. Export your videos soon.",
  "storage.dismiss": "Got it",
  "unsupported.title": "This browser cannot edit videos.",
  "unsupported.action": "Update it, or open RealMaker with a recent Chrome, Edge or Safari.",
};

export const text = (key: TextKey) => (navigator.language.toLowerCase().startsWith("fr") ? fr : en)[key];
