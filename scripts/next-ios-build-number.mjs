import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const origin = "https://api.appstoreconnect.apple.com";
const knownBuild = 617;

function tokenFor({ keyId, issuerId, privateKey }) {
  if (!keyId || !issuerId || !privateKey) throw new Error("Missing App Store Connect API credentials");
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const payload = `${encode({ alg: "ES256", kid: keyId, typ: "JWT" })}.${encode({ iss: issuerId, iat: now, exp: now + 600, aud: "appstoreconnect-v1" })}`;
  const signer = createSign("SHA256");
  signer.update(payload);
  const signature = signer.sign({ key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${payload}.${signature}`;
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function nextBuildNumber({ token, bundleId, fetchImpl = fetch, maxAttempts = 3, retryDelayMs = 2000 }) {
  if (!token || !bundleId) throw new Error("Missing API token or iOS bundle ID");
  async function fetchWithRetry(url) {
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
        if (response.ok) return response;
        const error = new Error(`App Store Connect request failed (HTTP ${response.status})`);
        if (!RETRYABLE_STATUS.has(response.status) || attempt === maxAttempts) throw error;
        lastError = error;
      } catch (error) {
        if (attempt === maxAttempts || /HTTP 4\d\d/.test(error?.message || "") && !/HTTP 429/.test(error.message)) {
          throw error;
        }
        lastError = error;
      }
      await sleep(retryDelayMs * attempt);
    }
    throw lastError;
  }
  async function pages(path) {
    let url = new URL(path, origin);
    const seen = new Set();
    const items = [];
    while (url) {
      if (url.origin !== origin || seen.has(url.href)) throw new Error("Invalid App Store Connect pagination URL");
      seen.add(url.href);
      const response = await fetchWithRetry(url);
      const body = await response.json();
      if (!Array.isArray(body.data)) throw new Error("Invalid App Store Connect response");
      items.push(...body.data);
      url = body.links?.next ? new URL(body.links.next, origin) : null;
    }
    return items;
  }

  const query = new URLSearchParams({ "filter[bundleId]": bundleId, limit: "200" });
  const apps = await pages(`/v1/apps?${query}`);
  const matches = apps.filter((app) => app.attributes?.bundleId === bundleId);
  if (matches.length !== 1 || !matches[0].id) throw new Error("iOS app not uniquely found in App Store Connect");
  const app = encodeURIComponent(matches[0].id);
  const [uploads, builds] = await Promise.all([
    pages(`/v1/apps/${app}/buildUploads?filter%5Bplatform%5D=IOS&limit=200`),
    pages(`/v1/apps/${app}/builds?limit=200`),
  ]);
  let max = knownBuild;
  for (const value of [...uploads.map((item) => item.attributes?.cfBundleVersion), ...builds.map((item) => item.attributes?.version)]) {
    if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new Error("An App Store Connect build number is not a supported integer");
    }
    max = Math.max(max, Number(value));
  }
  if (!Number.isSafeInteger(max + 1)) throw new Error("Build number exceeds safe integer range");
  return max + 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const token = tokenFor({
      keyId: process.env.APPLE_API_KEY_ID,
      issuerId: process.env.APPLE_API_ISSUER_ID,
      privateKey: Buffer.from(process.env.APPLE_API_KEY_P8 || "", "base64").toString("utf8"),
    });
    const { appId } = JSON.parse(readFileSync(new URL("../capacitor.config.json", import.meta.url), "utf8"));
    console.log(`IOS_BUILD_NUMBER=${await nextBuildNumber({ token, bundleId: appId })}`);
  } catch (error) {
    console.error(`Unable to determine iOS build number: ${error.message}`);
    process.exitCode = 1;
  }
}
