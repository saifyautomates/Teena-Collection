import { normalizePhone } from "@/lib/db";

export function parseIndianPhone(
  raw: unknown,
): { ok: true; digits10: string; normalized: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? "").trim();
  const rawDigits = trimmed.replace(/\D/g, "");

  let digits10 = "";
  if (rawDigits.length === 10) {
    digits10 = rawDigits;
  } else if (rawDigits.length === 11 && rawDigits.startsWith("0")) {
    digits10 = rawDigits.slice(1);
  } else if (rawDigits.length === 12 && rawDigits.startsWith("91")) {
    digits10 = rawDigits.slice(2);
  } else {
    return {
      ok: false,
      error: "Phone number must be a valid 10-digit Indian mobile number.",
    };
  }

  return {
    ok: true,
    digits10,
    normalized: normalizePhone(digits10),
  };
}
