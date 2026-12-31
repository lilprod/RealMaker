/**
 * Pictogrammes dessinés ici, au trait, dans le style de Lucide : `lucide-react` n'est pas une dépendance de
 * l'éditeur. La classe `lucide` leur applique la taille et l'épaisseur définies par `@realmaker/ui`.
 */
const paths = {
  back: "M15 5l-7 7 7 7",
  undo: "M9 6L4 11l5 5M4 11h10a6 6 0 0 1 6 6v1",
  redo: "M15 6l5 5-5 5M20 11H10a6 6 0 0 0-6 6v1",
  play: "M7 4.5v15l12-7.5z",
  pause: "M8 5v14M16 5v14",
  previous: "M17 5l-9 7 9 7zM6 5v14",
  next: "M7 5l9 7-9 7zM18 5v14",
  split: "M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4",
  trimStart: "M14 4v16M14 6h6M14 18h6M4 12h6M7 9l3 3-3 3",
  trimEnd: "M10 4v16M10 6H4M10 18H4M20 12h-6M17 9l-3 3 3 3",
  left: "M19 12H5M11 6l-6 6 6 6",
  right: "M5 12h14M13 6l6 6-6 6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  film: "M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4",
  image: "M4 5h16v14H4zM4 16l5-5 5 5 3-3 3 3M15 9h.01",
  music: "M9 18V6l10-2v12M9 18a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0zM19 16a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0z",
  text: "M5 7V5h14v2M12 5v14M9 19h6",
  captions: "M4 6h16v12H4zM7 14h4M13 14h4M7 11h7",
  upload: "M12 16V4M7 9l5-5 5 5M4 17v3h16v-3",
  offline: "M3 4l18 16M8 15a6 6 0 0 1 6-1M5 11.5a11 11 0 0 1 4-2.3M13 9a11 11 0 0 1 6 2.5M12 19h.01",
  alert: "M12 4l9 16H3zM12 10v4M12 17h.01",
  check: "M5 13l4 4 10-10",
  format: "M7 3h10v18H7z",
};

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="lucide"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
