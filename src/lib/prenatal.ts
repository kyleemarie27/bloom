import { prenatalChange, prenatalRoutine, slotFor } from "../../shared/food";
import { api } from "./api";
import { useStore } from "./store";

/**
 * The food side of "Took my prenatal" (Today's check-in and the Log page share it): with a routine
 * saved, a tap logs it as the day's prenatal entry and un-tapping removes it. The caller saves the
 * check-in flag itself. Failures are quiet: the flag is saved, and Nourish catches up on the next load.
 */
export function usePrenatalFood() {
  const { meals, combos, reload } = useStore();
  const routine = prenatalRoutine(combos);
  const apply = async (date: string, on: boolean) => {
    const change = prenatalChange(meals, date, on, routine, slotFor(new Date()));
    if (!change.add && !change.remove.length) return;
    try {
      if (change.add) await api.saveMeal(change.add);
      for (const id of change.remove) await api.deleteMeal(id);
      await reload();
    } catch { /* see above */ }
  };
  return { routine, apply };
}
