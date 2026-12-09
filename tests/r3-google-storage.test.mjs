import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { register } from "node:module";
import net from "node:net";
import path from "node:path";

const ROOT_DIR = process.cwd();

// Enable Node's native ESM loader to resolve extensionless relative `.ts` imports
// and `@/` path aliases used by `src/lib/*.ts` and `src/app/api/**` under Next.js.
const tsResolverSource = `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC_ROOT = ${JSON.stringify(path.join(ROOT_DIR, "src"))};

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/server") {
    return nextResolve("next/server.js", context);
  }
  if (specifier.startsWith("@/")) {
    const base = path.join(SRC_ROOT, specifier.slice(2));
    for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
      if (fs.existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier) && context.parentURL?.startsWith("file:")) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const base = path.resolve(parentDir, specifier);
    for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
      if (fs.existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(tsResolverSource)}`, import.meta.url);
const SHEETS_DB_PATH = path.join(ROOT_DIR, "src", "lib", "google-sheets-db.ts");
const DRIVE_PATH = path.join(ROOT_DIR, "src", "lib", "google-drive.ts");
const MEDIA_ROUTE_PATH = path.join(
  ROOT_DIR,
  "src",
  "app",
  "api",
  "media",
  "drive",
  "[fileId]",
  "route.ts",
);

function parseEnvFile(envPath) {
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

function getMergedGoogleEnv() {
  const envLocal = parseEnvFile(path.join(ROOT_DIR, ".env.local"));
  return { ...envLocal, ...process.env };
}

function hasGoogleCredentials() {
  const env = getMergedGoogleEnv();
  const hasOAuth =
    Boolean(env.GOOGLE_OAUTH_CLIENT_ID) &&
    Boolean(env.GOOGLE_OAUTH_CLIENT_SECRET) &&
    Boolean(env.GOOGLE_OAUTH_REFRESH_TOKEN);
  const hasSaJson = Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const hasSaKey =
    Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL) && Boolean(env.GOOGLE_PRIVATE_KEY);
  return hasOAuth || hasSaJson || hasSaKey;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Could not allocate free port")));
        return;
      }
      const { port } = addr;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

function extractSessionCookieHeader(res) {
  const pairs = [];
  for (const raw of getSetCookies(res.headers)) {
    const pair = raw.split(";")[0]?.trim();
    if (pair && !pair.endsWith("=")) pairs.push(pair);
  }
  return pairs.join("; ");
}

async function waitForServerReady(baseUrl, child, logs) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Next server exited early with code ${child.exitCode}.\nLogs:\n${logs.join("")}`,
      );
    }
    try {
      const res = await fetch(`${baseUrl}/api/store/bootstrap`);
      if (res.ok) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Next server at ${baseUrl}.\nLogs:\n${logs.join("")}`);
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (proc.exitCode === null) proc.kill("SIGKILL");
      resolve();
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

// ---------------------------------------------------------------------------
// 1. Mocked Google Drive & Sheets Contracts (SPEC.md §5)
// ---------------------------------------------------------------------------

describe("R3: Google Drive & Sheets Storage Contracts (Mocked)", () => {
  const m3ModulesReady =
    fs.existsSync(SHEETS_DB_PATH) &&
    fs.existsSync(DRIVE_PATH) &&
    fs.existsSync(MEDIA_ROUTE_PATH);

  test(
    "R3-mock: 48k cell-size guard rejects oversized serialized cells before calling Google Sheets API",
    { skip: !m3ModulesReady && "Awaiting Milestone 3 (src/lib/google-sheets-db.ts)" },
    async () => {
      const sheetsMod = await import("../src/lib/google-sheets-db.ts");
      assert.equal(typeof sheetsMod.validateSerializedTabs, "function");
      assert.equal(typeof sheetsMod.serializeDatabaseToTabs, "function");
      assert.equal(typeof sheetsMod.writeDatabaseChangesToSheets, "function");

      const beforeDb = sheetsMod.createSeededFallbackDb();
      const afterDb = structuredClone(beforeDb);
      afterDb.products[0].description = "A".repeat(48_001);

      const tabs = sheetsMod.serializeDatabaseToTabs(afterDb);
      assert.throws(
        () => sheetsMod.validateSerializedTabs(tabs),
        /48,?000|50,?000|cell|limit|too large/i,
      );

      // Verify writeDatabaseChangesToSheets rejects BEFORE issuing any fetch call
      const originalFetch = globalThis.fetch;
      let fetchCalled = false;
      globalThis.fetch = async () => {
        fetchCalled = true;
        throw new Error("fetch must not be called when cell limit is exceeded");
      };
      try {
        await assert.rejects(
          () =>
            sheetsMod.writeDatabaseChangesToSheets(
              "mock-sheet-id",
              beforeDb,
              afterDb,
              {},
            ),
          /48,?000|50,?000|cell|limit|too large/i,
        );
        assert.equal(fetchCalled, false, "Google Sheets API must not be called on oversized cell");
      } finally {
        globalThis.fetch = originalFetch;
      }
    },
  );

  test(
    "R3-mock: UNFORMATTED_VALUE coercion preserves numeric-looking phones/barcodes/SKUs as strings",
    { skip: !m3ModulesReady && "Awaiting Milestone 3 (src/lib/google-sheets-db.ts)" },
    async () => {
      const sheetsMod = await import("../src/lib/google-sheets-db.ts");
      const { asString, asBool, asNumber, deserializeTabsToDatabase, SHEET_HEADERS } = sheetsMod;

      assert.equal(asString(9876543210), "9876543210");
      assert.equal(asString(8904112345678), "8904112345678");
      assert.equal(asString(null), "");
      assert.equal(asString(undefined), "");

      assert.equal(asBool(true), true);
      assert.equal(asBool("TRUE"), true);
      assert.equal(asBool("true"), true);
      assert.equal(asBool(false), false);
      assert.equal(asBool("FALSE"), false);

      assert.equal(asNumber(1999, 0), 1999);
      assert.equal(asNumber("2499", 0), 2499);
      assert.equal(asNumber("not-a-number", 42), 42);

      const productRow = new Array(SHEET_HEADERS.products.length).fill("");
      productRow[0] = "prod-num";
      productRow[1] = 100200; // numeric SKU
      productRow[2] = 8904112345678; // numeric barcode
      productRow[3] = "Numeric SKU Saree";
      productRow[4] = "numeric-sku-saree";
      productRow[9] = "4999";
      productRow[18] = "TRUE";

      const parsed = deserializeTabsToDatabase({
        admins: [
          [...SHEET_HEADERS.admins],
          ["adm-1", "Staff", "", 9876543210, "admin", "active", "scrypt:a:b", "2026-01-01"],
        ],
        products: [[...SHEET_HEADERS.products], productRow],
      });
      assert.equal(typeof parsed.admins?.[0]?.phone, "string");
      assert.equal(parsed.admins?.[0]?.phone, "9876543210");
      assert.equal(typeof parsed.products?.[0]?.sku, "string");
      assert.equal(parsed.products?.[0]?.sku, "100200");
      assert.equal(typeof parsed.products?.[0]?.barcode, "string");
      assert.equal(parsed.products?.[0]?.barcode, "8904112345678");
      assert.equal(parsed.products?.[0]?.price, 4999);
      assert.equal(parsed.products?.[0]?.isActive, true);
    },
  );

  test(
    "R3-mock: atomic batchUpdate executes before orphan batchClear and never clears if batchUpdate fails",
    { skip: !m3ModulesReady && "Awaiting Milestone 3 (src/lib/google-sheets-db.ts)" },
    async () => {
      const sheetsMod = await import("../src/lib/google-sheets-db.ts");
      const authMod = await import("../src/lib/google-auth.ts");
      const originalFetch = globalThis.fetch;
      const savedEnv = {
        GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID,
        GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
        GOOGLE_OAUTH_REFRESH_TOKEN: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
      };

      const callSequence = [];
      let failUpdate = false;

      process.env.GOOGLE_OAUTH_CLIENT_ID = "mock-client-id";
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = "mock-client-secret";
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN = "mock-refresh-token";
      authMod.invalidateGoogleAccessToken();

      globalThis.fetch = async (url, init = {}) => {
        const u = String(url);
        if (u.includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "mock-token", expires_in: 3600 }), {
            status: 200,
          });
        }
        if (u.includes("values:batchUpdate")) {
          callSequence.push("batchUpdate");
          if (failUpdate) {
            return new Response(JSON.stringify({ error: { message: "Simulated Sheets failure" } }), {
              status: 400,
            });
          }
          return new Response(JSON.stringify({ totalUpdatedCells: 8 }), { status: 200 });
        }
        if (u.includes("values:batchClear")) {
          callSequence.push("batchClear");
          return new Response(JSON.stringify({ clearedRanges: ["'admins'!A4:ZZ5"] }), { status: 200 });
        }
        return originalFetch(url, init);
      };

      try {
        const beforeDb = sheetsMod.createSeededFallbackDb();
        const afterDb = structuredClone(beforeDb);
        // Shrink admins by 1 row so orphan trailing row clearing is triggered
        afterDb.admins = afterDb.admins.slice(0, Math.max(1, beforeDb.admins.length - 1));
        assert.ok(afterDb.admins.length < beforeDb.admins.length);

        const res = await sheetsMod.writeDatabaseChangesToSheets(
          "mock-sheet-id",
          beforeDb,
          afterDb,
          { admins: beforeDb.admins.length + 1 },
        );
        assert.deepEqual(res.dirtyTabs, ["admins"]);
        assert.deepEqual(callSequence, ["batchUpdate", "batchClear"]);

        callSequence.length = 0;
        failUpdate = true;
        await assert.rejects(() =>
          sheetsMod.writeDatabaseChangesToSheets(
            "mock-sheet-id",
            beforeDb,
            afterDb,
            { admins: beforeDb.admins.length + 1 },
          ),
        );
        assert.deepEqual(
          callSequence,
          ["batchUpdate"],
          "batchClear must NEVER run when batchUpdate fails",
        );
      } finally {
        globalThis.fetch = originalFetch;
        authMod.invalidateGoogleAccessToken();
        for (const [k, v] of Object.entries(savedEnv)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    },
  );

  test(
    "R3-mock: resolveStorageDriver enforces strict google mode and ensureDriveResources deduplicates cold start with supportsAllDrives=true",
    { skip: !m3ModulesReady && "Awaiting Milestone 3 (src/lib/google-auth.ts & google-drive.ts)" },
    async () => {
      const authMod = await import("../src/lib/google-auth.ts");
      const driveMod = await import("../src/lib/google-drive.ts");
      const originalFetch = globalThis.fetch;
      const savedEnv = {
        DB_STORAGE_DRIVER: process.env.DB_STORAGE_DRIVER,
        GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID,
        GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
        GOOGLE_OAUTH_REFRESH_TOKEN: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
        GOOGLE_DRIVE_FOLDER_ID: process.env.GOOGLE_DRIVE_FOLDER_ID,
        GOOGLE_IMAGES_FOLDER_ID: process.env.GOOGLE_IMAGES_FOLDER_ID,
        GOOGLE_SPREADSHEET_ID: process.env.GOOGLE_SPREADSHEET_ID,
      };

      try {
        delete process.env.GOOGLE_OAUTH_CLIENT_ID;
        delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
        delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
        delete process.env.GOOGLE_DRIVE_FOLDER_ID;
        delete process.env.GOOGLE_IMAGES_FOLDER_ID;
        delete process.env.GOOGLE_SPREADSHEET_ID;

        process.env.DB_STORAGE_DRIVER = "auto";
        assert.equal(authMod.resolveStorageDriver(), "json");

        process.env.DB_STORAGE_DRIVER = "google";
        assert.throws(
          () => authMod.resolveStorageDriver(),
          /DB_STORAGE_DRIVER=google.*no Google credentials/i,
        );

        process.env.GOOGLE_OAUTH_CLIENT_ID = "mock-client-id";
        process.env.GOOGLE_OAUTH_CLIENT_SECRET = "mock-client-secret";
        process.env.GOOGLE_OAUTH_REFRESH_TOKEN = "mock-refresh-token";
        assert.equal(authMod.resolveStorageDriver(), "google");

        process.env.DB_STORAGE_DRIVER = "json";
        assert.equal(authMod.resolveStorageDriver(), "json");

        authMod.invalidateGoogleAccessToken();
        driveMod.clearDriveResourcesCache();

        const driveUrls = [];
        globalThis.fetch = async (url) => {
          const u = String(url);
          if (u.includes("oauth2.googleapis.com/token")) {
            return new Response(JSON.stringify({ access_token: "mock-token", expires_in: 3600 }), {
              status: 200,
            });
          }
          if (u.startsWith("https://www.googleapis.com/drive/v3/files?")) {
            driveUrls.push(u);
            if (u.includes("q=")) {
              return new Response(JSON.stringify({ files: [] }), { status: 200 });
            }
            if (u.includes("supportsAllDrives=true")) {
              const idx = driveUrls.filter((x) => !x.includes("q=")).length;
              const ids = ["folder-teena-1", "folder-images-2", "sheet-teena-3"];
              return new Response(JSON.stringify({ id: ids[idx - 1], name: "created" }), {
                status: 200,
              });
            }
          }
          throw new Error(`Unexpected fetch URL in mocked Drive test: ${u}`);
        };

        // Trigger concurrent cold starts: lock must serialize into exactly 1 set of Drive calls
        const [r1, r2, r3] = await Promise.all([
          driveMod.ensureDriveResources(),
          driveMod.ensureDriveResources(),
          driveMod.ensureDriveResources(),
        ]);

        assert.equal(r1.folderId, "folder-teena-1");
        assert.equal(r1.imagesFolderId, "folder-images-2");
        assert.equal(r1.spreadsheetId, "sheet-teena-3");
        assert.deepEqual(r2, r1);
        assert.deepEqual(r3, r1);

        // 3 list lookups + 3 creates = 6 Drive calls total, all with supportsAllDrives=true
        assert.equal(driveUrls.length, 6);
        for (const u of driveUrls) {
          assert.match(u, /supportsAllDrives=true/);
        }
        const listUrls = driveUrls.filter((u) => u.includes("q="));
        assert.equal(listUrls.length, 3);
        for (const u of listUrls) {
          assert.match(u, /includeItemsFromAllDrives=true/);
        }
      } finally {
        globalThis.fetch = originalFetch;
        driveMod.clearDriveResourcesCache();
        authMod.invalidateGoogleAccessToken();
        for (const [k, v] of Object.entries(savedEnv)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    },
  );

  test(
    "R3-mock: /api/media/drive/[fileId] serves HTTP 206 Partial Content for Range requests",
    { skip: !m3ModulesReady && "Awaiting Milestone 3 (src/app/api/media/drive/[fileId]/route.ts)" },
    async () => {
      const os = await import("node:os");
      const authMod = await import("../src/lib/google-auth.ts");
      const driveMod = await import("../src/lib/google-drive.ts");
      const mediaRoute = await import("../src/app/api/media/drive/[fileId]/route.ts");

      const originalFetch = globalThis.fetch;
      const savedEnv = {
        GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID,
        GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
        GOOGLE_OAUTH_REFRESH_TOKEN: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
        GOOGLE_DRIVE_FOLDER_ID: process.env.GOOGLE_DRIVE_FOLDER_ID,
        GOOGLE_IMAGES_FOLDER_ID: process.env.GOOGLE_IMAGES_FOLDER_ID,
        GOOGLE_SPREADSHEET_ID: process.env.GOOGLE_SPREADSHEET_ID,
      };

      const fileId = `mockDriveMedia_${Date.now()}`;
      const imagesFolderId = "mock-images-folder-id";
      const payloadBytes = Buffer.from("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ");
      const cacheDir = path.join(os.tmpdir(), "teena-drive-media");

      process.env.GOOGLE_OAUTH_CLIENT_ID = "mock-client-id";
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = "mock-client-secret";
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN = "mock-refresh-token";
      process.env.GOOGLE_DRIVE_FOLDER_ID = "mock-root-folder-id";
      process.env.GOOGLE_IMAGES_FOLDER_ID = imagesFolderId;
      process.env.GOOGLE_SPREADSHEET_ID = "mock-sheet-id";
      authMod.invalidateGoogleAccessToken();
      driveMod.clearDriveResourcesCache();

      globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "mock-token", expires_in: 3600 }), {
            status: 200,
          });
        }
        if (u.includes(`/drive/v3/files/${fileId}?`) && u.includes("alt=media")) {
          return new Response(payloadBytes, {
            status: 200,
            headers: { "content-type": "video/mp4" },
          });
        }
        if (u.includes(`/drive/v3/files/${fileId}?`)) {
          return new Response(
            JSON.stringify({
              id: fileId,
              name: "clip.mp4",
              mimeType: "video/mp4",
              size: String(payloadBytes.byteLength),
              trashed: false,
              parents: [imagesFolderId],
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected fetch URL in media route test: ${u}`);
      };

      try {
        // 1. Full GET -> 200 OK
        const fullRes = await mediaRoute.GET(
          new Request(`http://127.0.0.1:3000/api/media/drive/${fileId}`),
          { params: Promise.resolve({ fileId }) },
        );
        assert.equal(fullRes.status, 200);
        assert.equal(fullRes.headers.get("accept-ranges"), "bytes");
        assert.equal(fullRes.headers.get("content-type"), "video/mp4");
        assert.equal(fullRes.headers.get("content-length"), String(payloadBytes.byteLength));
        const fullBody = Buffer.from(await fullRes.arrayBuffer());
        assert.deepEqual(fullBody, payloadBytes);

        // 2. Range GET -> 206 Partial Content with sliced body
        const rangeRes = await mediaRoute.GET(
          new Request(`http://127.0.0.1:3000/api/media/drive/${fileId}`, {
            headers: { Range: "bytes=4-15" },
          }),
          { params: Promise.resolve({ fileId }) },
        );
        assert.equal(rangeRes.status, 206);
        assert.equal(rangeRes.headers.get("accept-ranges"), "bytes");
        assert.equal(
          rangeRes.headers.get("content-range"),
          `bytes 4-15/${payloadBytes.byteLength}`,
        );
        assert.equal(rangeRes.headers.get("content-length"), "12");
        const rangeBody = Buffer.from(await rangeRes.arrayBuffer());
        assert.deepEqual(rangeBody, payloadBytes.subarray(4, 16));

        // 3. Range HEAD -> 206 Partial Content with empty body
        const headRangeRes = await mediaRoute.HEAD(
          new Request(`http://127.0.0.1:3000/api/media/drive/${fileId}`, {
            method: "HEAD",
            headers: { Range: "bytes=0-9" },
          }),
          { params: Promise.resolve({ fileId }) },
        );
        assert.equal(headRangeRes.status, 206);
        assert.equal(
          headRangeRes.headers.get("content-range"),
          `bytes 0-9/${payloadBytes.byteLength}`,
        );
        assert.equal(headRangeRes.headers.get("content-length"), "10");
        assert.equal((await headRangeRes.arrayBuffer()).byteLength, 0);

        // 4. Invalid Range -> 416 Range Not Satisfiable
        const invalidRangeRes = await mediaRoute.GET(
          new Request(`http://127.0.0.1:3000/api/media/drive/${fileId}`, {
            headers: { Range: "bytes=9999-10000" },
          }),
          { params: Promise.resolve({ fileId }) },
        );
        assert.equal(invalidRangeRes.status, 416);
        assert.equal(
          invalidRangeRes.headers.get("content-range"),
          `bytes */${payloadBytes.byteLength}`,
        );
      } finally {
        globalThis.fetch = originalFetch;
        driveMod.clearDriveResourcesCache();
        authMod.invalidateGoogleAccessToken();
        for (const [k, v] of Object.entries(savedEnv)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
        await fsp.unlink(path.join(cacheDir, `${fileId}.bin`)).catch(() => undefined);
        await fsp.unlink(path.join(cacheDir, `${fileId}.meta.json`)).catch(() => undefined);
      }
    },
  );
});

// ---------------------------------------------------------------------------
// 2. Live DB_STORAGE_DRIVER=google E2E Persistence Test (Gated by Credentials)
// ---------------------------------------------------------------------------

describe("R3: Live Google Drive & Sheets E2E Persistence", () => {
  const credsReady = hasGoogleCredentials();
  const driverReady = fs.existsSync(SHEETS_DB_PATH) && fs.existsSync(DRIVE_PATH);

  test(
    "R3-live: DB_STORAGE_DRIVER=google persists records & uploaded media inside 'teena collection' across server restarts",
    {
      skip:
        (!credsReady && "Google credentials not configured in env/.env.local") ||
        (!driverReady && "Awaiting Milestone 3 Google storage modules"),
    },
    async () => {
      const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
      await fsp.access(nextBin);

      const mergedEnv = getMergedGoogleEnv();
      const startServer = async () => {
        const port = await getFreePort();
        const baseUrl = `http://127.0.0.1:${port}`;
        const logs = [];
        const proc = spawn(
          process.execPath,
          [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"],
          {
            cwd: ROOT_DIR,
            env: {
              ...mergedEnv,
              NODE_ENV: "production",
              PORT: String(port),
              HOSTNAME: "127.0.0.1",
              DB_STORAGE_DRIVER: "google",
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        proc.stdout.on("data", (d) => logs.push(d.toString()));
        proc.stderr.on("data", (d) => logs.push(d.toString()));
        await waitForServerReady(baseUrl, proc, logs);
        return { baseUrl, proc };
      };

      const markerSubject = `R3 Live Google Check ${Date.now()}`;
      let uploadedDriveUrl = "";
      let uploadedAssetId = "";
      let createdQueryId = "";

      const srv1 = await startServer();
      try {
        const loginRes = await fetch(`${srv1.baseUrl}/api/admin/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            emailOrPhone: "jackxparrowww@gmail.com",
            password: "312027",
          }),
        });
        assert.equal(loginRes.status, 200);
        const cookieHeader = extractSessionCookieHeader(loginRes);
        assert.ok(cookieHeader.includes("teena_admin_session="));

        // Verify storage status reports google driver + folder + spreadsheet
        const statusRes = await fetch(`${srv1.baseUrl}/api/admin/storage/status`, {
          headers: { cookie: cookieHeader },
        });
        assert.equal(statusRes.status, 200);
        const statusJson = await statusRes.json();
        assert.equal(statusJson?.data?.driver, "google");
        assert.ok(statusJson?.data?.folderId, "teena collection folderId must be populated");
        assert.ok(statusJson?.data?.spreadsheetId, "spreadsheetId must be populated");

        // Persist a query record to Google Sheets
        const qRes = await fetch(`${srv1.baseUrl}/api/store/queries`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "R3 Persistence Probe",
            phone: "9876543210",
            subject: markerSubject,
            message: "Testing Google Sheets persistence across restart.",
          }),
        });
        assert.equal(qRes.status, 201);
        const qJson = await qRes.json();
        createdQueryId = qJson?.data?.query?.id || "";
        assert.ok(createdQueryId);

        // Upload a tiny valid 1x1 PNG to Google Drive `teena collection/images`
        const tinyPng = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        );
        const form = new FormData();
        form.append("file", new Blob([tinyPng], { type: "image/png" }), "r3-probe.png");
        form.append("name", `R3 Probe ${Date.now()}`);

        const upRes = await fetch(`${srv1.baseUrl}/api/admin/upload`, {
          method: "POST",
          headers: { cookie: cookieHeader },
          body: form,
        });
        assert.equal(upRes.status, 201);
        const upJson = await upRes.json();
        uploadedDriveUrl = upJson?.data?.url || "";
        uploadedAssetId = upJson?.data?.mediaAsset?.id || upJson?.data?.asset?.id || "";
        assert.match(uploadedDriveUrl, /^\/api\/media\/drive\/[A-Za-z0-9_-]+$/);

        // Serve full (200) and partial Range (206)
        const mediaFull = await fetch(`${srv1.baseUrl}${uploadedDriveUrl}`);
        assert.equal(mediaFull.status, 200);
        assert.equal(mediaFull.headers.get("accept-ranges"), "bytes");

        const mediaRange = await fetch(`${srv1.baseUrl}${uploadedDriveUrl}`, {
          headers: { Range: "bytes=0-15" },
        });
        assert.equal(mediaRange.status, 206);
        assert.match(mediaRange.headers.get("content-range") || "", /^bytes 0-15\//);
      } finally {
        await stopServer(srv1.proc);
      }

      // Restart fresh server (empty in-memory cache) and verify persistence from Google Sheets & Drive
      const srv2 = await startServer();
      try {
        const loginRes2 = await fetch(`${srv2.baseUrl}/api/admin/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            emailOrPhone: "jackxparrowww@gmail.com",
            password: "312027",
          }),
        });
        assert.equal(loginRes2.status, 200);
        const cookie2 = extractSessionCookieHeader(loginRes2);

        const bootRes2 = await fetch(`${srv2.baseUrl}/api/admin/bootstrap`, {
          headers: { cookie: cookie2 },
        });
        assert.equal(bootRes2.status, 200);
        const bootJson2 = await bootRes2.json();
        const persistedQuery = (bootJson2?.data?.queries || []).find(
          (q) => q.id === createdQueryId && q.subject === markerSubject,
        );
        assert.ok(persistedQuery, "Query persisted to Google Sheets must survive server restart");

        const persistedAsset = (bootJson2?.data?.mediaAssets || []).find(
          (m) => m.id === uploadedAssetId,
        );
        assert.ok(persistedAsset, "MediaAsset persisted to Google Sheets must survive restart");

        const mediaAfterRestart = await fetch(`${srv2.baseUrl}${uploadedDriveUrl}`);
        assert.equal(mediaAfterRestart.status, 200);

        // Best-effort cleanup of probe records
        if (createdQueryId) {
          await fetch(`${srv2.baseUrl}/api/admin/queries/${createdQueryId}`, {
            method: "DELETE",
            headers: { cookie: cookie2 },
          }).catch(() => undefined);
        }
        if (uploadedAssetId) {
          await fetch(`${srv2.baseUrl}/api/admin/media/${uploadedAssetId}`, {
            method: "DELETE",
            headers: { cookie: cookie2 },
          }).catch(() => undefined);
        }
      } finally {
        await stopServer(srv2.proc);
      }
    },
  );
});
