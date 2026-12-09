import { jsonError } from "@/lib/db";

const GONE_MESSAGE =
  "Online product reviews are discontinued. Teena Collection is available exclusively at our physical boutique.";

export async function GET() {
  return jsonError(GONE_MESSAGE, 410);
}

export async function POST() {
  return jsonError(GONE_MESSAGE, 410);
}
