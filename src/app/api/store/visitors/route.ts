import { withDbWrite, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { VisitorLog } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const path = String(body?.path || "/").trim() || "/";
    const device: "Mobile" | "Desktop" = body?.device === "Mobile" ? "Mobile" : "Desktop";
    const referrer = String(body?.referrer || "Direct").trim() || "Direct";
    const city = String(body?.city || "Jaipur").trim() || "Jaipur";
    const durationSec = Math.max(1, Math.round(Number(body?.durationSec || 30)));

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
