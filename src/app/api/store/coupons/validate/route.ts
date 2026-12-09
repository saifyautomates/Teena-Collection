import { jsonError } from "@/lib/db";

const GONE_MESSAGE =
  "Online checkout coupons are discontinued. In-store coupons are applied by staff at our physical boutique counter.";

export async function GET() {
  return jsonError(GONE_MESSAGE, 410);
}

export async function POST() {
  return jsonError(GONE_MESSAGE, 410);
}
