import { useState } from "react";
import { createPortal } from "react-dom";
import { WeightSheet, WorkoutSheet } from "./Body";
import { FoodSheet } from "./Food";
import { useStore } from "../lib/store";

/**
 * Food, weight and a workout, logged from wherever she's checking in: three quiet buttons that open
 * the same sheets everywhere. Main account only (the partner never logs or sees these).
 */
export function QuickLog({ date }: { date: string }) {
  const { goals } = useStore();
  const [sheet, setSheet] = useState<"" | "food" | "weight" | "workout">("");
  if (!goals) return null;
  return (
    <div className="quick-log" role="group" aria-label="Log">
      <button onClick={() => setSheet("food")}><span>+</span>Food</button>
      <button onClick={() => setSheet("weight")}><span>+</span>Weight</button>
      <button onClick={() => setSheet("workout")}><span>+</span>Workout</button>
      {/* Opened at the top of the page, so nothing around the buttons styles the sheet. */}
      {sheet && createPortal(
        sheet === "food" ? <FoodSheet date={date} onClose={() => setSheet("")} />
          : sheet === "weight" ? <WeightSheet onClose={() => setSheet("")} />
          : <WorkoutSheet date={date} onClose={() => setSheet("")} />,
        document.body,
      )}
    </div>
  );
}
