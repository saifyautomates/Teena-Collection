import { withDbWrite, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { VisitorLog } from "@/lib/types";

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const HOSTNAME_REGEX = /^[a-zA-Z0-9.-]{1,253}$/;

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
    const body = await req.json();
    const path = String(body?.path || "/").trim() || "/";
    const device: "Mobile" | "Desktop" = body?.device === "Mobile" ? "Mobile" : "Desktop";
    const referrer = String(body?.referrer || "Direct").trim() || "Direct";
    const city = String(body?.city || "Jaipur").trim() || "Jaipur";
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
