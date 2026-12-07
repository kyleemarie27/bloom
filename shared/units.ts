/** Bloom is for people in the US: everything stored metric where the source is, shown in US units. */
export const LB_PER_KG = 2.20462;
export const kgToLb = (kg: number) => Math.round(kg * LB_PER_KG);
/** A temperature difference (Oura's deviation is °C) in °F: "+0.4°F". */
export function tempDeltaF(c: number, digits = 1): string {
  const f = c * 1.8;
  const r = Number(f.toFixed(digits));
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(digits)}°F`;
}
