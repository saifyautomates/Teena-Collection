import crypto from "node:crypto";

export type GoogleAuthMode = "oauth" | "service_account" | "none";
export type StorageDriver = "google" | "json";

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export interface ServiceAccountCredentials {
  clientEmail: string;
  privateKey: string;
  tokenUri: string;
}

export class GoogleApiError extends Error {
  status: number;
  bodyText: string;

  constructor(message: string, status: number, bodyText = "") {
    super(message);
    this.name = "GoogleApiError";
    this.status = status;
    this.bodyText = bodyText;
  }
}

export const GOOGLE_REQUIRED_SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
] as const;

const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
const TOKEN_EXPIRY_BUFFER_MS = 60_000;
const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

interface GlobalGoogleAuthState {
  accessToken: string | null;
  expiresAtMs: number;
  mode: GoogleAuthMode;
  rawEnvKey: string;
  credentialFingerprint: string;
  inflightRefresh: Promise<string> | null;
}

const globalForGoogleAuth = globalThis as typeof globalThis & {
  __teenaGoogleAuthState?: GlobalGoogleAuthState;
};

function getAuthState(): GlobalGoogleAuthState {
  if (!globalForGoogleAuth.__teenaGoogleAuthState) {
    globalForGoogleAuth.__teenaGoogleAuthState = {
      accessToken: null,
      expiresAtMs: 0,
      mode: "none",
      rawEnvKey: "",
      credentialFingerprint: "",
      inflightRefresh: null,
    };
  }
  return globalForGoogleAuth.__teenaGoogleAuthState;
}

function getOAuthCredentials(): OAuthCredentials | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || "";
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim() || "";
  if (clientId && clientSecret && refreshToken) {
    return { clientId, clientSecret, refreshToken };
  }
  return null;
}

function normalizePrivateKey(raw: string): string {
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1);
  }
  return trimmed.replace(/\\n/g, "\n").trim();
}

function parseServiceAccountJson(raw: string): ServiceAccountCredentials | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let jsonText = trimmed;
  if (!trimmed.startsWith("{")) {
    try {
      jsonText = Buffer.from(trimmed, "base64").toString("utf8").trim();
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const clientEmail =
      typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
    const privateKey =
      typeof parsed.private_key === "string"
        ? normalizePrivateKey(parsed.private_key)
        : "";
    const tokenUri =
      typeof parsed.token_uri === "string" && parsed.token_uri.trim()
        ? parsed.token_uri.trim()
        : DEFAULT_TOKEN_URI;

    if (!clientEmail || !privateKey) return null;
    return { clientEmail, privateKey, tokenUri };
  } catch {
    return null;
  }
}

function getServiceAccountCredentials(): ServiceAccountCredentials | null {
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    const parsed = parseServiceAccountJson(rawJson);
    if (parsed) return parsed;
  }

  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || "";
  const rawPrivateKey = process.env.GOOGLE_PRIVATE_KEY || "";
  const privateKey = rawPrivateKey ? normalizePrivateKey(rawPrivateKey) : "";

  if (clientEmail && privateKey) {
    return {
      clientEmail,
      privateKey,
      tokenUri: DEFAULT_TOKEN_URI,
    };
  }

  return null;
}

function getRawEnvCredentialKey(): string {
  return [
    process.env.GOOGLE_OAUTH_CLIENT_ID || "",
    process.env.GOOGLE_OAUTH_CLIENT_SECRET || "",
    process.env.GOOGLE_OAUTH_REFRESH_TOKEN || "",
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "",
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "",
    process.env.GOOGLE_PRIVATE_KEY || "",
  ].join("\0");
}

function computeCredentialFingerprint(state?: GlobalGoogleAuthState): string {
  const rawEnvKey = getRawEnvCredentialKey();
  if (state && state.rawEnvKey === rawEnvKey && state.credentialFingerprint) {
    return state.credentialFingerprint;
  }

  let fp = "none";
  const oauth = getOAuthCredentials();
  if (oauth) {
    fp = crypto
      .createHash("sha256")
      .update(`oauth:${oauth.clientId}:${oauth.clientSecret}:${oauth.refreshToken}`)
      .digest("hex");
  } else {
    const sa = getServiceAccountCredentials();
    if (sa) {
      fp = crypto
        .createHash("sha256")
        .update(`sa:${sa.clientEmail}:${sa.privateKey}:${sa.tokenUri}`)
        .digest("hex");
    }
  }

  if (state) {
    state.rawEnvKey = rawEnvKey;
  }
  return fp;
}

export function getGoogleAuthMode(): GoogleAuthMode {
  if (getOAuthCredentials()) return "oauth";
  if (getServiceAccountCredentials()) return "service_account";
  return "none";
}

export function hasGoogleCredentials(): boolean {
  return getGoogleAuthMode() !== "none";
}

export function resolveStorageDriver(): StorageDriver {
  const raw = process.env.DB_STORAGE_DRIVER?.trim().toLowerCase() || "auto";
  if (raw === "json") {
    return "json";
  }
  if (raw === "google") {
    if (!hasGoogleCredentials()) {
      throw new Error(
        "DB_STORAGE_DRIVER=google is configured, but no Google credentials were found. Set GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET + GOOGLE_OAUTH_REFRESH_TOKEN (recommended for @gmail.com Drive) or GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_PRIVATE_KEY.",
      );
    }
    return "google";
  }
  if (raw === "auto" || raw === "") {
    return hasGoogleCredentials() ? "google" : "json";
  }
  throw new Error(
    `Invalid DB_STORAGE_DRIVER="${process.env.DB_STORAGE_DRIVER}". Expected "auto", "google", or "json".`,
  );
}

export function invalidateGoogleAccessToken(): void {
  const state = getAuthState();
  state.accessToken = null;
  state.expiresAtMs = 0;
}

function createServiceAccountJwt(sa: ServiceAccountCredentials): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: sa.clientEmail,
    scope: GOOGLE_REQUIRED_SCOPES.join(" "),
    aud: sa.tokenUri || DEFAULT_TOKEN_URI,
    exp: nowSec + 3600,
    iat: nowSec,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.privateKey).toString("base64url");

  return `${signingInput}.${signature}`;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestTokenWithRetry(
  url: string,
  params: URLSearchParams,
): Promise<{ accessToken: string; expiresInSec: number }> {
  const maxAttempts = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      });

      const text = await response.text();
      if (!response.ok) {
        if (TRANSIENT_STATUS_CODES.has(response.status) && attempt < maxAttempts) {
          await sleep(250 * 2 ** (attempt - 1));
          continue;
        }
        throw new GoogleApiError(
          `Google OAuth token exchange failed (${response.status}): ${text}`,
          response.status,
          text,
        );
      }

      const parsed = JSON.parse(text) as {
        access_token?: string;
        expires_in?: number;
      };
      if (!parsed.access_token) {
        throw new Error("Google OAuth token response did not contain access_token.");
      }
      return {
        accessToken: parsed.access_token,
        expiresInSec: Number(parsed.expires_in || 3600),
      };
    } catch (err) {
      if (err instanceof GoogleApiError && !TRANSIENT_STATUS_CODES.has(err.status)) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxAttempts) {
        await sleep(250 * 2 ** (attempt - 1));
      }
    }
  }

  throw lastError || new Error("Google OAuth token exchange failed.");
}

async function refreshAccessTokenInternal(
  fingerprint: string,
): Promise<{ accessToken: string; expiresAtMs: number; mode: GoogleAuthMode }> {
  const oauth = getOAuthCredentials();
  if (oauth) {
    const params = new URLSearchParams({
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
      refresh_token: oauth.refreshToken,
      grant_type: "refresh_token",
    });
    const { accessToken, expiresInSec } = await requestTokenWithRetry(
      DEFAULT_TOKEN_URI,
      params,
    );
    const state = getAuthState();
    const expiresAtMs = Date.now() + expiresInSec * 1000;
    state.accessToken = accessToken;
    state.expiresAtMs = expiresAtMs;
    state.mode = "oauth";
    state.credentialFingerprint = fingerprint;
    return { accessToken, expiresAtMs, mode: "oauth" };
  }

  const sa = getServiceAccountCredentials();
  if (sa) {
    const assertion = createServiceAccountJwt(sa);
    const params = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    });
    const { accessToken, expiresInSec } = await requestTokenWithRetry(
      sa.tokenUri || DEFAULT_TOKEN_URI,
      params,
    );
    const state = getAuthState();
    const expiresAtMs = Date.now() + expiresInSec * 1000;
    state.accessToken = accessToken;
    state.expiresAtMs = expiresAtMs;
    state.mode = "service_account";
    state.credentialFingerprint = fingerprint;
    return { accessToken, expiresAtMs, mode: "service_account" };
  }

  throw new Error(
    "Google credentials are not configured. Set OAuth2 or Service Account environment variables.",
  );
}

export async function getGoogleAccessToken(forceRefresh = false): Promise<string> {
  const state = getAuthState();
  const fingerprint = computeCredentialFingerprint(state);

  if (state.credentialFingerprint !== fingerprint) {
    state.accessToken = null;
    state.expiresAtMs = 0;
    state.inflightRefresh = null;
    state.credentialFingerprint = fingerprint;
  }

  if (
    !forceRefresh &&
    state.accessToken &&
    state.expiresAtMs - TOKEN_EXPIRY_BUFFER_MS > Date.now()
  ) {
    return state.accessToken;
  }

  if (!state.inflightRefresh) {
    state.inflightRefresh = refreshAccessTokenInternal(fingerprint)
      .then((res) => res.accessToken)
      .finally(() => {
        state.inflightRefresh = null;
      });
  }

  return state.inflightRefresh;
}

export async function googleFetchResponse(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const maxAttempts = 3;
  let forceTokenRefresh = false;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const token = await getGoogleAccessToken(forceTokenRefresh);
    forceTokenRefresh = false;

    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);

    try {
      const response = await fetch(url, {
        ...init,
        headers,
      });

      if (response.status === 401 && attempt < maxAttempts) {
        invalidateGoogleAccessToken();
        forceTokenRefresh = true;
        continue;
      }

      if (TRANSIENT_STATUS_CODES.has(response.status) && attempt < maxAttempts) {
        await sleep(300 * 2 ** (attempt - 1));
        continue;
      }

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        throw new GoogleApiError(
          `Google API request failed (${response.status} ${response.statusText}) for ${url}: ${bodyText}`,
          response.status,
          bodyText,
        );
      }

      return response;
    } catch (err) {
      if (err instanceof GoogleApiError && !TRANSIENT_STATUS_CODES.has(err.status)) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxAttempts) {
        await sleep(300 * 2 ** (attempt - 1));
      }
    }
  }

  throw lastError || new Error(`Google API request failed for ${url}`);
}

export async function googleFetchJson<T = unknown>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
  }
  const response = await googleFetchResponse(url, {
    ...init,
    headers,
  });
  const text = await response.text();
  if (!text) {
    return {} as T;
  }
  return JSON.parse(text) as T;
}
