/** Borne la valeur et l'aligne sur le pas, sans traîner d'erreurs d'arrondi flottant. */
export function snap(value: number, min: number, max: number, step: number): number {
  const stepped = min + Math.round((value - min) / step) * step;
  const decimals = Math.max(decimalsOf(step), decimalsOf(min));
  return Math.min(max, Math.max(min, Number(stepped.toFixed(decimals))));
}

function decimalsOf(n: number): number {
  const [mantissa = "", exponent] = String(n).split("e");
  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent ?? 0));
}

/** Saisie libre : virgule ou point, signe moins typographique accepté. `null` si illisible. */
export function parseNumber(text: string): number | null {
  const normalized = text.trim().replace(",", ".").replace("−", "-");
  if (normalized === "") return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
