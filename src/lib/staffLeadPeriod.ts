const DAY_MS = 24 * 60 * 60 * 1000;

export function istDateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(value);
}

export function istDateRange(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return null;
  const start = new Date(`${from}T00:00:00+05:30`);
  const end = new Date(`${to}T00:00:00+05:30`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || istDateKey(start) !== from || istDateKey(end) !== to) return null;
  const endExclusive = new Date(end.getTime() + DAY_MS);
  return { $gte: start, $lt: endExclusive };
}
