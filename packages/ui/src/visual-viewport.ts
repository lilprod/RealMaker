import { useEffect, useState } from "react";

export type ViewportBox = { height: number; top: number; keyboard: boolean };

/** La zone réellement visible : sur iOS, le clavier la réduit sans réduire la page. */
export function useVisualViewport(): ViewportBox | null {
  const [box, setBox] = useState<ViewportBox | null>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const read = () => {
      // Au-delà d'un cinquième de l'écran occupé, c'est le clavier et non une barre du navigateur.
      const keyboard = window.innerHeight - view.height * view.scale > window.innerHeight / 5;
      setBox({ height: view.height, top: view.offsetTop, keyboard });
    };
    read();
    view.addEventListener("resize", read);
    view.addEventListener("scroll", read);
    return () => {
      view.removeEventListener("resize", read);
      view.removeEventListener("scroll", read);
    };
  }, []);
  return box;
}

export function viewportStyle(box: ViewportBox | null): object {
  return box ? { "--rm-viewport-height": `${box.height}px`, "--rm-viewport-top": `${box.top}px` } : {};
}
