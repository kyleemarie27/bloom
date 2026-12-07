import { addDays, diffDays } from "./dates";
import type { Today } from "./cycle";
import type { Prediction } from "./prediction";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/**
 * One plain line on where her cycle is today, for the Daily Duel's writer. Built from the prediction
 * (which reads all the evidence) when there is one, else the engine. It says outright whether the
 * fertile window is ahead, open or past, so the questions can't get the timing backwards.
 */
export function duelNow(info: Today, p: Prediction | null): string {
  const today = info.date;
  if (!info.cycleDay) return "Just getting started with tracking";
  const parts = [`Cycle day ${info.cycleDay}`];
  const ovDate = p ? (p.ovulation !== "not_yet" ? p.ovulationDate : null) : info.ovulationConfirmed ? info.ovulation : null;
  const ovState = p ? p.ovulation : info.ovulationConfirmed ? "confirmed" : "not_yet";
  const windowStart = p ? addDays(p.likely.start, -5) : info.fertileStart;
  const windowEnd = p ? p.likely.end : info.fertileEnd;
  const period = p?.period?.start ?? info.nextPeriod;

  if (ovDate && ovDate <= today) {
    const dpo = diffDays(today, ovDate);
    parts.push(`ovulation ${ovState === "confirmed" ? "confirmed" : "likely"} on ${md(ovDate)} (${dpo} ${dpo === 1 ? "day" : "days"} past ovulation)`);
    parts.push("this cycle's fertile window has already passed; now in the two-week wait");
  } else if (windowStart && windowEnd && today < windowStart) {
    parts.push(`fertile window not open yet; expected to open around ${md(windowStart)}`);
  } else if (windowStart && windowEnd && today <= windowEnd) {
    parts.push(`fertile window open now${p ? `, ovulation likely ${md(p.likely.start)} to ${md(p.likely.end)}` : ""}`);
  } else if (windowEnd && today > windowEnd) {
    parts.push("this cycle's fertile window has passed");
  }
  if (period) {
    parts.push(today >= period ? `period was due ${md(period)}; a pregnancy test now would be accurate` : `next period expected around ${md(period)}`);
  }
  return parts.join(". ") + ".";
}
