import { withDbWrite, jsonOk, jsonError, generateId } from "@/lib/db";
import { nowISO } from "@/lib/date-utils";
import type { Review } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const productId = String(body?.productId || "").trim();
    const customerName = String(body?.customerName || "").trim();
    const title = String(body?.title || "").trim();
    const comment = String(body?.comment || "").trim();
    const ratingNum = Math.min(5, Math.max(1, Math.round(Number(body?.rating || 5)))) as
      | 1
      | 2
      | 3
      | 4
      | 5;

    if (!productId || !customerName || !comment) {
      return jsonError("Product, name, and review comment are required.", 400);
    }

    const review = await withDbWrite((db) => {
      const product = db.products.find((p) => p.id === productId);
      if (!product) {
        throw new Error("Product not found.");
      }
      const ts = nowISO();
      const newReview: Review = {
        id: generateId("rev"),
        productId: product.id,
        productName: product.name,
        customerName,
        customerPhone: body?.customerPhone ? String(body.customerPhone).trim() : undefined,
        rating: ratingNum,
        title: title || `${ratingNum}-Star Boutique Review`,
        comment,
        images: Array.isArray(body?.images) ? body.images.map(String) : [],
        verifiedPurchase: Boolean(body?.verifiedPurchase),
        status: "pending",
        createdAt: ts,
      };
      db.reviews.unshift(newReview);

      db.notifications.unshift({
        id: generateId("notif"),
        channel: "online",
        title: `New Review Pending Approval`,
        description: `${customerName} rated ${product.name} ${ratingNum}/5.`,
        targetTab: "reviews",
        targetFilter: "pending",
        entityId: newReview.id,
        isRead: false,
        createdAt: ts,
      });

      return newReview;
    });

    return jsonOk({ review }, 201);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to submit review", 400);
  }
}
