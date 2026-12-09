import {
  forceRefreshStorageCache,
  getStorageStatus,
  jsonError,
  jsonOk,
  requireAdminAuth,
} from "@/lib/db";

export async function GET(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const status = await getStorageStatus({ ensureResources: true });
    return jsonOk(status);
  } catch (err) {
    return jsonError((err as Error).message || "Failed to read storage status.", 500);
  }
}

export async function POST(req: Request) {
  const auth = await requireAdminAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const status = await forceRefreshStorageCache();
    return jsonOk({
      ...status,
      refreshed: true,
    });
  } catch (err) {
    return jsonError((err as Error).message || "Failed to refresh storage cache.", 500);
  }
}
