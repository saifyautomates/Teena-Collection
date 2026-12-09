const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const DECODED_SVG_CONTROL_CHAR_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const SAFE_HREF_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const SAFE_MEDIA_PROTOCOLS = new Set(["http:", "https:"]);
const RASTER_DATA_IMAGE_REGEX =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SVG_DATA_IMAGE_REGEX =
  /^data:image\/svg\+xml(?:;[a-z0-9=_-]+)*(?:;base64)?,([\s\S]*)$/i;
const DANGEROUS_SVG_PATTERNS = [
  /<script\b/i,
  /<foreignobject\b/i,
  /<iframe\b/i,
  /<object\b/i,
  /<embed\b/i,
  /<animate\b/i,
  /<set\b/i,
  /<use\b/i,
  /<handler\b/i,
  /<\?xml-stylesheet/i,
  /<!entity\b/i,
  /&#(?:\d+|x[0-9a-f]+);/i,
  /\bon[a-z]+\s*=/i,
  /(?:xlink:)?href\s*=\s*["']?\s*(?:javascript|vbscript|data)\s*:/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
];

function decodeSvgDataUrlPayload(url: string): string | null {
  const match = url.match(SVG_DATA_IMAGE_REGEX);
  if (!match) return null;

  const isBase64 = /;base64,/i.test(url.slice(0, url.indexOf(",") + 1));
  const rawPayload = match[1] ?? "";

  try {
    if (isBase64) {
      const normalized = rawPayload.replace(/\s+/g, "");
      if (typeof Buffer !== "undefined") {
        return Buffer.from(normalized, "base64").toString("utf8");
      }
      if (typeof atob === "function") {
        return atob(normalized);
      }
      return null;
    }
    return decodeURIComponent(rawPayload);
  } catch {
    return null;
  }
}

function isRelativeRootPath(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\");
}

export function isSafeHref(url: unknown): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return false;

  if (trimmed.startsWith("#")) return true;
  if (isRelativeRootPath(trimmed)) return true;

  try {
    const parsed = new URL(trimmed);
    return SAFE_HREF_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

export function sanitizeSafeHref(url: unknown, fallback = "#"): string {
  if (typeof url !== "string") return fallback;
  const trimmed = url.trim();
  return isSafeHref(trimmed) ? trimmed : fallback;
}

export interface SafeMediaUrlOptions {
  allowInlineSvg?: boolean;
  fallback?: string;
}

export function isSafeMediaUrl(
  url: unknown,
  options: Omit<SafeMediaUrlOptions, "fallback"> = {},
): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return false;

  if (isRelativeRootPath(trimmed)) return true;

  if (RASTER_DATA_IMAGE_REGEX.test(trimmed)) {
    return true;
  }

  if (options.allowInlineSvg && /^data:image\/svg\+xml/i.test(trimmed)) {
    const decoded = decodeSvgDataUrlPayload(trimmed);
    if (!decoded || DECODED_SVG_CONTROL_CHAR_REGEX.test(decoded)) return false;
    const lowerCheck = `${trimmed}\n${decoded}`;
    if (DANGEROUS_SVG_PATTERNS.some((pattern) => pattern.test(lowerCheck))) {
      return false;
    }
    return /<svg\b/i.test(decoded);
  }

  try {
    const parsed = new URL(trimmed);
    return SAFE_MEDIA_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

export function sanitizeSafeMediaUrl(
  url: unknown,
  options: SafeMediaUrlOptions = {},
): string {
  const { allowInlineSvg = false, fallback = "" } = options;
  if (typeof url !== "string") return fallback;
  const trimmed = url.trim();
  return isSafeMediaUrl(trimmed, { allowInlineSvg }) ? trimmed : fallback;
}
