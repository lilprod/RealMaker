/** Place un élément de la couche supérieure près de son ancre, sans sortir de la zone visible. */
export function place(floating: HTMLElement, anchor: Element, preferred: "below" | "above"): void {
  const margin = Number.parseFloat(getComputedStyle(floating).getPropertyValue("scroll-margin-top")) || 0;
  const a = anchor.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = floating;
  const view = window.visualViewport;
  const left = view?.offsetLeft ?? 0;
  const top = view?.offsetTop ?? 0;
  const right = left + (view?.width ?? document.documentElement.clientWidth);
  const bottom = top + (view?.height ?? document.documentElement.clientHeight);
  const below = a.bottom + margin;
  const above = a.top - margin - height;
  const first = preferred === "below" ? below : above;
  const other = preferred === "below" ? above : below;
  const fits = (y: number) => y >= top && y + height <= bottom;
  const y = fits(first) ? first : fits(other) ? other : Math.max(top, bottom - height - margin);
  const x = Math.min(Math.max(a.left, left + margin), right - width - margin);
  floating.style.left = `${x}px`;
  floating.style.top = `${y}px`;
}
