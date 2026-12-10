// Hardware barcode scanner sanitization & UPC-A/EAN-13 candidate helpers

/**
 * Sanitizes raw scanned input:
 * 1. Strips non-printable ASCII control characters (STX, ETX, ESC, etc.)
 * 2. Strips ISO/IEC 15424 AIM symbology identifiers (e.g. ]e0, ]C1, ]A0, ]Q3, ]d2)
 * 3. Trims leading/trailing whitespace
 */
export function sanitizeBarcode(raw: string): string {
  if (!raw) return "";
  let clean = raw.trim();
  // eslint-disable-next-line no-control-regex
  clean = clean.replace(/[\x00-\x1F\x7F-\x9F]/g, "");
  clean = clean.replace(/^\][a-zA-Z0-9]{2,3}/, "");
  return clean.trim();
}

/**
 * Generates barcode candidates to match UPC-A (12 digits) and EAN-13 (13 digits).
 * Hardware scanners set to EAN-13 often prepend a 0 to 12-digit UPC-A barcodes.
 */
export function getBarcodeCandidates(raw: string): string[] {
  const clean = sanitizeBarcode(raw);
  if (!clean) return [];

  const candidates: string[] = [clean];

  if (clean.length === 13 && clean.startsWith("0")) {
    const withoutZero = clean.slice(1);
    if (!candidates.includes(withoutZero)) {
      candidates.push(withoutZero);
    }
  }

  if (clean.length === 12 && /^\d+$/.test(clean)) {
    const withZero = "0" + clean;
    if (!candidates.includes(withZero)) {
      candidates.push(withZero);
    }
  }

  return candidates;
}
