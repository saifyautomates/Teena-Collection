import {
  generateId,
  isMaskedSecretSentinel,
  jsonError,
  jsonOk,
  pushAdminNotification,
  requireAdminPermission,
  sanitizeSettingsForClient,
  withDbWrite,
} from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import { sanitizeSafeHref } from "@/lib/url-safety";
import type { StoreSettings } from "@/lib/types";

const STRING_SETTINGS_KEYS: Array<keyof StoreSettings> = [
  "brandName",
  "tagline",
  "heroTitle",
  "heroSubtitle",
  "contactEmail",
  "ordersEmail",
  "contactPhone",
  "whatsappNumber",
  "storeAddress",
  "storeHours",
  "gstin",
  "freeDeliveryMessage",
  "maintenanceMessage",
  "razorpayLabel",
  "razorpayKeyId",
  "shiprocketPickupLocation",
];

const BOOLEAN_SETTINGS_KEYS: Array<keyof StoreSettings> = [
  "freeDeliveryEnabled",
  "enableOpenBox",
  "maintenanceMode",
  "razorpayEnabled",
  "shiprocketEnabled",
  "shiprocketAutoPush",
  "codEnabled",
  "featureHoverSwap",
  "featurePromoBadges",
  "featureSizeGuide",
  "featureImageMagnifier",
  "featureUrgencyBadges",
  "featureSwatches",
  "featureStickyCart",
  "notificationLowStockAlerts",
  "notificationPosAlerts",
  "notificationOrderAlerts",
];

function parseNonNegativeNumber(value: unknown, fallback: number): number | null {
  if (value === undefined) return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export async function PUT(req: Request) {
  const auth = await requireAdminPermission(req, "settings:write");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as Record<string, unknown>;

    let nextMapsUrl: string | undefined;
    if (body.mapsUrl !== undefined) {
      const rawMaps = String(body.mapsUrl ?? "").trim();
      if (rawMaps === "") {
        nextMapsUrl = "";
      } else {
        const safeMaps = sanitizeSafeHref(rawMaps, "");
        if (!safeMaps || (!safeMaps.startsWith("http://") && !safeMaps.startsWith("https://"))) {
          return jsonError("Invalid Maps URL. Provide a valid http:// or https:// URL.", 400);
        }
        nextMapsUrl = safeMaps;
      }
    }

    const result = await withDbWrite((db) => {
      const freeDeliveryThreshold = parseNonNegativeNumber(
        body.freeDeliveryThreshold,
        db.settings.freeDeliveryThreshold,
      );
      const standardShippingCharge = parseNonNegativeNumber(
        body.standardShippingCharge,
        db.settings.standardShippingCharge,
      );
      const codFee = parseNonNegativeNumber(body.codFee, db.settings.codFee);
      const codMinOrder = parseNonNegativeNumber(
        body.codMinOrder,
        db.settings.codMinOrder,
      );
      const codMaxOrder = parseNonNegativeNumber(
        body.codMaxOrder,
        db.settings.codMaxOrder,
      );
      const urgencyRaw = parseNonNegativeNumber(
        body.urgencyDispatchCutoffHour,
        db.settings.urgencyDispatchCutoffHour,
      );
      const lowStockThresholdRaw = parseNonNegativeNumber(
        body.defaultLowStockThreshold,
        db.settings.defaultLowStockThreshold ?? 5,
      );

      if (
        freeDeliveryThreshold === null ||
        standardShippingCharge === null ||
        codFee === null ||
        codMinOrder === null ||
        codMaxOrder === null ||
        urgencyRaw === null ||
        lowStockThresholdRaw === null ||
        lowStockThresholdRaw < 1
      ) {
        return { error: "Numeric settings must be valid numbers (Low-stock threshold >= 1).", status: 400 as const };
      }

      const nextSettings: StoreSettings = {
        ...db.settings,
        freeDeliveryThreshold,
        standardShippingCharge,
        codFee,
        codMinOrder,
        codMaxOrder,
        urgencyDispatchCutoffHour: Math.min(23, Math.floor(urgencyRaw)),
        defaultLowStockThreshold: Math.max(1, Math.floor(lowStockThresholdRaw)),
      };

      for (const key of STRING_SETTINGS_KEYS) {
        if (body[key] !== undefined && typeof body[key] === "string") {
          (nextSettings[key] as string) = body[key];
        }
      }

      for (const key of BOOLEAN_SETTINGS_KEYS) {
        if (body[key] !== undefined) {
          (nextSettings[key] as boolean) = Boolean(body[key]);
        }
      }

      if (nextMapsUrl !== undefined) {
        nextSettings.mapsUrl = nextMapsUrl;
      }

      if (
        body.razorpayKeySecret !== undefined &&
        !isMaskedSecretSentinel(body.razorpayKeySecret)
      ) {
        nextSettings.razorpayKeySecret = String(body.razorpayKeySecret).trim();
      }

      if (
        body.razorpayWebhookSecret !== undefined &&
        !isMaskedSecretSentinel(body.razorpayWebhookSecret)
      ) {
        nextSettings.razorpayWebhookSecret = String(body.razorpayWebhookSecret).trim();
      }

      db.settings = nextSettings;

      pushAdminNotification(db, {
        channel: "system",
        title: "Store Settings Updated",
        description: `${auth.admin.name} updated boutique settings${body.maintenanceMode !== undefined ? ` (Maintenance: ${nextSettings.maintenanceMode ? "ON" : "OFF"})` : ""}.`,
        targetTab: "settings",
      });

      db.activities.unshift({
        id: generateId("act"),
        type: "settings",
        title: "Updated Store Settings",
        detail: `${auth.admin.name} updated boutique settings${body.maintenanceMode !== undefined ? ` (Maintenance: ${nextSettings.maintenanceMode ? "ON" : "OFF"})` : ""}.`,
        actor: auth.admin.name,
        createdAt: nowISO(),
      });

      return {
        settings: sanitizeSettingsForClient(db.settings),
        notifications: db.notifications.slice(0, 30),
        status: 200 as const,
      };
    });

    if ("error" in result && result.error) {
      return jsonError(result.error, result.status);
    }

    return jsonOk({ settings: result.settings, notifications: result.notifications });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to update settings", 400);
  }
}

export async function PATCH(req: Request) {
  return PUT(req);
}
