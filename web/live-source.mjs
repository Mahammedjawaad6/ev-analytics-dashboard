import { parseCsv } from "./data.mjs";

export const MAX_LIVE_CSV_BYTES = 50 * 1024 * 1024;
export const LIVE_FETCH_TIMEOUT_MS = 15_000;

function isPrivateHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;

  if (/^127(?:\.\d{1,3}){3}$/.test(host) ||
      /^10(?:\.\d{1,3}){3}$/.test(host) ||
      /^192\.168(?:\.\d{1,3}){2}$/.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}$/.test(host) ||
      /^169\.254(?:\.\d{1,3}){2}$/.test(host) ||
      /^0\.0\.0\.0$/.test(host)) {
    return true;
  }

  if (host.startsWith("[") || host.includes(":")) {
    const ipv6 = host.replace(/^\[|\]$/g, "").toLowerCase();
    return ipv6 === "::1" ||
      ipv6.startsWith("fe8") ||
      ipv6.startsWith("fe9") ||
      ipv6.startsWith("fea") ||
      ipv6.startsWith("feb") ||
      ipv6.startsWith("fc") ||
      ipv6.startsWith("fd");
  }
  return false;
}

export function normalizeLiveCsvUrl(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Enter a valid public HTTPS CSV URL.");
  }

  if (url.protocol !== "https:") {
    throw new Error("Live CSV sources must use HTTPS.");
  }
  if (url.username || url.password) {
    throw new Error("Do not include credentials in a live CSV URL.");
  }
  if (isPrivateHostname(url.hostname)) {
    throw new Error("Live CSV sources must not target local or private network addresses.");
  }
  return url.href;
}

export async function fetchLiveCsv(url, fetchImpl = globalThis.fetch) {
  let response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LIVE_FETCH_TIMEOUT_MS);
  try {
    response = await fetchImpl(url, {
      cache: "no-store",
      headers: { Accept: "text/csv" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`The CSV server returned HTTP ${response.status}.`);
    }
    const contentLength = Number(response.headers?.get?.("content-length") || 0);
    if (contentLength > MAX_LIVE_CSV_BYTES) {
      throw new Error("The live CSV is too large. Maximum size is 50 MB.");
    }
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_LIVE_CSV_BYTES) {
      throw new Error("The live CSV is too large. Maximum size is 50 MB.");
    }
    return parseCsv(text);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The live CSV request timed out.");
    }
    if (error instanceof Error &&
        (error.message.startsWith("The CSV server returned") ||
         error.message.startsWith("The live CSV is too large"))) {
      throw error;
    }
    throw new Error(
      "Could not fetch the CSV. Check the URL, network, and whether its server allows cross-origin (CORS) access.",
      { cause: error },
    );
  } finally {
    clearTimeout(timeout);
  }
}
