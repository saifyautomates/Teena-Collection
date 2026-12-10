import {
  withDbWrite,
  jsonOk,
  jsonError,
  generateId,
  assertSameOrigin,
  detectDeviceMetadata,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { VisitorLog } from "@/lib/types";

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const HOSTNAME_REGEX = /^[a-zA-Z0-9.-]{1,253}$/;
const VISITOR_RATE_LIMITS = new Map<string, { count: number; resetAt: number }>();

function isVisitorRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = VISITOR_RATE_LIMITS.get(ip);
  if (!entry || entry.resetAt <= now) {
    if (VISITOR_RATE_LIMITS.size > 2000) VISITOR_RATE_LIMITS.clear();
    VISITOR_RATE_LIMITS.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 60;
}

function isValidVisitorPath(path: string): boolean {
  if (!path || path.length > 500 || CONTROL_CHAR_REGEX.test(path)) return false;
  return path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\");
}

function isValidReferrer(referrer: string): boolean {
  if (!referrer || referrer.length > 500 || CONTROL_CHAR_REGEX.test(referrer)) return false;
  if (referrer === "Direct") return true;
  if (HOSTNAME_REGEX.test(referrer)) return true;
  try {
    const parsed = new URL(referrer);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const originErr = assertSameOrigin(req);
    if (originErr) return originErr;
    const { ip } = detectDeviceMetadata(req);
    if (isVisitorRateLimited(ip)) {
      return jsonError("Too many requests.", 429);
    }
    const body = await req.json();
    const path = String(body?.path || "/").trim() || "/";
    const device: "Mobile" | "Desktop" = body?.device === "Mobile" ? "Mobile" : "Desktop";
    const referrer = String(body?.referrer || "Direct").trim() || "Direct";
    const city = String(body?.city || "Kota").trim() || "Kota";
    const rawDuration = body?.durationSec === undefined ? 30 : Number(body.durationSec);

    if (!isValidVisitorPath(path)) {
      return jsonError("Invalid visitor path.", 400);
    }
    if (!isValidReferrer(referrer)) {
      return jsonError("Invalid visitor referrer.", 400);
    }
    if (city.length > 100 || CONTROL_CHAR_REGEX.test(city)) {
      return jsonError("Invalid visitor city.", 400);
    }
    if (!Number.isFinite(rawDuration) || rawDuration < 0 || rawDuration > 86400) {
      return jsonError("Invalid visitor duration.", 400);
    }

    const durationSec = Math.max(1, Math.min(86400, Math.round(rawDuration)));

    const visitor = await withDbWrite((db) => {
      const entry: VisitorLog = {
        id: generateId("vis"),
        path,
        device,
        referrer,
        city,
        durationSec,
        createdAt: nowISO(),
      };
      db.visitors.unshift(entry);
      if (db.visitors.length > 500) {
        db.visitors = db.visitors.slice(0, 500);
      }
      return entry;
    });

    return jsonOk({ visitor }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to record visitor", 400);
  }
}
