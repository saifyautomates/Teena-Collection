/**
 * Pure JS + Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata' }) date utilities.
 * Zero external dependencies.
 */

export const IST_TIMEZONE = "Asia/Kolkata";
export const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function toEpochMs(dateInput: string | number | Date | null | undefined): number {
  if (dateInput === null || dateInput === undefined) return Number.NaN;
  if (typeof dateInput === "number") return dateInput;
  if (dateInput instanceof Date) return dateInput.getTime();
  const str = String(dateInput).trim();
  if (!str) return Number.NaN;
  const normalized = str.includes(" ") && !str.includes("T") ? str.replace(" ", "T") : str;
  return new Date(normalized).getTime();
}

export function istToUtcMs(
  year: number,
  monthIndex: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
): number {
  return Date.UTC(year, monthIndex, day, hour, minute, second, millisecond) - IST_OFFSET_MS;
}

export function parseDateParts(
  dateStr: string,
): { year: number; month: number; day: number } | null {
  const parts = String(dateStr || "")
    .trim()
    .split("-")
    .map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return { year: parts[0], month: parts[1] - 1, day: parts[2] };
}

export function formatEpochToISTDateKey(epochMs: number): string {
  const ist = new Date(epochMs + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getISTDateKey(dateInput: string | number | Date = Date.now()): string {
  const ms = toEpochMs(dateInput);
  if (Number.isNaN(ms)) return "";
  return formatEpochToISTDateKey(ms);
}

export function getISTHour(dateInput: string | number | Date = Date.now()): number {
  const ms = toEpochMs(dateInput);
  if (Number.isNaN(ms)) return 0;
  const ist = new Date(ms + IST_OFFSET_MS);
  return ist.getUTCHours();
}

export function getISTDateParts(dateInput: string | number | Date = Date.now()): {
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  minute: number;
} {
  const ms = toEpochMs(dateInput);
  const safeMs = Number.isNaN(ms) ? Date.now() : ms;
  const ist = new Date(safeMs + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    monthIndex: ist.getUTCMonth(),
    day: ist.getUTCDate(),
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
  };
}

export function formatISTDate(
  dateInput: string | number | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions,
): string {
  const ms = toEpochMs(dateInput);
  if (Number.isNaN(ms)) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: IST_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      ...options,
    }).format(new Date(ms));
  } catch {
    const p = getISTDateParts(ms);
    return `${String(p.day).padStart(2, "0")} ${MONTH_NAMES[p.monthIndex]} ${p.year}`;
  }
}

export function formatISTTime(dateInput: string | number | Date | null | undefined): string {
  const ms = toEpochMs(dateInput);
  if (Number.isNaN(ms)) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: IST_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(ms));
  } catch {
    const p = getISTDateParts(ms);
    const h12 = p.hour % 12 || 12;
    const ampm = p.hour >= 12 ? "PM" : "AM";
    return `${h12}:${String(p.minute).padStart(2, "0")} ${ampm}`;
  }
}

export function formatISTDateTime(dateInput: string | number | Date | null | undefined): string {
  const ms = toEpochMs(dateInput);
  if (Number.isNaN(ms)) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: IST_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return `${formatISTDate(ms)}, ${formatISTTime(ms)}`;
  }
}

export function formatShortISTDayLabel(dateKey: string): string {
  const parts = parseDateParts(dateKey);
  if (!parts) return dateKey;
  return `${String(parts.day).padStart(2, "0")} ${MONTH_NAMES[parts.month]}`;
}

export function formatRelativeTime(
  dateInput: string | number | Date | null | undefined,
  nowInput: string | number | Date = Date.now(),
): string {
  const targetMs = toEpochMs(dateInput);
  if (Number.isNaN(targetMs)) return "—";
  const nowMs = toEpochMs(nowInput);
  const diffSec = Math.floor((nowMs - targetMs) / 1000);

  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatISTDate(targetMs);
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function slugify(text: string): string {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Interactive slug sanitizer for controlled inputs so typing hyphens ("festive-")
 * is not stripped before the user finishes typing the next word.
 */
export function sanitizeSlugInput(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "");
}
