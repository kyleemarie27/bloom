import { prenatalChange, prenatalParts, slotFor, type Combo, type MealItem, type PrenatalPart } from "../../shared/food";
import type { PregLog } from "../../shared/types";
import { api } from "./api";
import { useStore } from "./store";

/** The taps the check-in shows: one for the whole routine, or a morning and an evening one when it's split. */
export interface PrenatalTap { part: PrenatalPart; label: string; flag: "prenatal" | "prenatalPm"; routine: Combo | null }

export function prenatalTaps(parts: ReturnType<typeof prenatalParts>): PrenatalTap[] {
  if (parts.split) return [
    { part: "am", label: "Morning prenatal", flag: "prenatal", routine: parts.am },
    { part: "pm", label: "Evening prenatal", flag: "prenatalPm", routine: parts.pm },
  ];
  return [{ part: "all", label: "prenatal", flag: "prenatal", routine: parts.am ?? parts.pm }];
}

/**
 * The food side of "Took my prenatal" (Today's check-in and the Log page share it): with a routine
 * saved, a tap logs it as the day's prenatal entry and un-tapping removes it. The caller saves the
 * check-in flag itself. Failures are quiet: the flag is saved, and Nourish catches up on the next load.
 */
export function usePrenatalFood() {
  const { meals, combos, reload } = useStore();
  const parts = prenatalParts(combos);
  const taps = prenatalTaps(parts);
  const apply = async (date: string, on: boolean, tap: PrenatalTap = taps[0]) => {
    const change = prenatalChange(meals, date, on, tap.routine, slotFor(new Date()), tap.part);
    if (!change.add && !change.remove.length) return;
    try {
      if (change.add) await api.saveMeal(change.add);
      for (const id of change.remove) await api.deleteMeal(id);
      await reload();
    } catch { /* see above */ }
  };
  /** After the routine is edited: redo today's entries for the parts already ticked. */
  const relog = async (date: string, preg: PregLog | null | undefined, am: MealItem[], pm: MealItem[]) => {
    const old = meals.filter((m) => m.date === date && m.source === "prenatal" && typeof m.id === "number").map((m) => m.id as number);
    for (const id of old) await api.deleteMeal(id);
    const split = am.length > 0 && pm.length > 0;
    if (preg?.prenatal && (am.length || pm.length)) {
      await api.saveMeal({ date, slot: split ? "breakfast" : slotFor(new Date()), items: split ? am : am.length ? am : pm, source: "prenatal" });
    }
    if (split && preg?.prenatalPm) await api.saveMeal({ date, slot: "dinner", items: pm, source: "prenatal" });
  };
  return { parts, taps, routine: parts.am ?? parts.pm, apply, relog };
}
