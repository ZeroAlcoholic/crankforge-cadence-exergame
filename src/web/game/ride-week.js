/**
 * This week's ride days, for the seven dots on the title screen. A week is Monday to Sunday in
 * the rider's own time zone. A missed day is simply an empty dot: nothing is lost by it.
 */
const KEEP_DAYS = 14;
const LABELS = ['一', '二', '三', '四', '五', '六', '日'];

/** Local calendar day as YYYY-MM-DD (toISOString would give the UTC day, a day off in the morning). */
export function dayKey(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function addRideDay(days, date) {
  return [...new Set([...(days || []), dayKey(date)])].sort().slice(-KEEP_DAYS);
}

/** @returns {{ label: string, done: boolean, today: boolean }[]} Monday first */
export function weekDots(days, now) {
  const done = new Set(days || []);
  const sinceMonday = (now.getDay() + 6) % 7;
  return LABELS.map((label, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday + i);
    return { label, done: done.has(dayKey(d)), today: i === sinceMonday };
  });
}
