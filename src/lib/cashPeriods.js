const TIME_ZONE = "America/Santo_Domingo";

export function santoDomingoDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type) => parts.find((entry) => entry.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new RangeError("Unable to resolve Santo Domingo date");
  return `${year}-${month}-${day}`;
}

function shiftDate(value, days) {
  const [year, month, day] = value.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

export function cashHistoryDateRange(period, customFrom = "", customTo = "", now = new Date()) {
  const today = santoDomingoDate(now);
  if (period === "all") return { from: null, to: null, error: null };
  if (period === "today") return { from: today, to: today, error: null };
  if (period === "last7") return { from: shiftDate(today, -6), to: today, error: null };
  if (period === "month") return { from: `${today.slice(0, 7)}-01`, to: today, error: null };
  if (
    period !== "custom" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(customFrom) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(customTo)
  ) {
    return { from: null, to: null, error: "Selecciona un intervalo de fechas válido." };
  }
  if (customFrom > customTo)
    return { from: null, to: null, error: "La fecha inicial debe ser anterior a la fecha final." };
  return { from: customFrom, to: customTo, error: null };
}
