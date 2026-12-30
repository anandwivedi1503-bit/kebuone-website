export function rentalUnitLimit(rentalMode: string) {
  switch (String(rentalMode || "")) {
    case "Hourly": return 72;
    case "Daily": return 30;
    case "Weekly": return 4;
    case "Monthly": return 6;
    default: return 1;
  }
}

export function rentalUnitLabel(rentalMode: string) {
  switch (String(rentalMode || "")) {
    case "Hourly": return "hours";
    case "Daily": return "days";
    case "Weekly": return "weeks";
    case "Monthly": return "months";
    default: return "units";
  }
}

/** Limits for one staff-created plan extension or renewal action. */
export function renewalUnitLimit(mode: unknown) {
  switch (String(mode || "")) {
    case "Daily": return 30;
    case "Weekly": return 52;
    case "Monthly": return 36;
    default: return 0;
  }
}

export function rentalEndAtStart(
  startedAt: Date,
  rentalMode: string,
  rentalHours?: number,
  rentToOwnMonths?: number,
  rentalUnits?: number,
  unitLimitOverride?: number
) {
  const end = new Date(startedAt);
  const rawUnits = rentalMode === "Hourly" ? rentalHours : rentalUnits;
  const configuredLimit = rentalUnitLimit(rentalMode);
  const maxUnits = Number.isInteger(unitLimitOverride) && Number(unitLimitOverride) > 0
    ? Number(unitLimitOverride)
    : configuredLimit;
  const units = Math.min(
    maxUnits,
    Math.max(1, Math.round(Number(rawUnits) || 1))
  );
  switch (String(rentalMode || "")) {
    case "Hourly":
      end.setHours(end.getHours() + units);
      return end;
    case "Daily":
      end.setDate(end.getDate() + units);
      return end;
    case "Weekly":
      end.setDate(end.getDate() + 7 * units);
      return end;
    case "Monthly":
      // Match the app's schedule: one monthly rental is a 30-day period.
      end.setDate(end.getDate() + 30 * units);
      return end;
    case "Rent To Own":
      end.setMonth(end.getMonth() + Math.max(1, Math.round(Number(rentToOwnMonths) || 20)));
      return end;
    default:
      return null;
  }
}
