import { Buffer } from "node:buffer";
import process from "node:process";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createRecoveryVault, createVaultKeys, newRecoveryCode, unwrapVaultKey, vaultCrypto } from "../../src/utils/vaultCrypto.js";

// The landing page's "use without an account": the whole app, data on this device.
const USE_LOCAL = /^(usa senza account|use without an account)$/i;
const startLocalMode = async (page, path) => {
  await page.getByRole("button", { name: USE_LOCAL }).first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  if (path) {
    await page.evaluate((target) => {
      window.history.pushState({}, "", `/${target}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, path);
    await expect(page).toHaveURL(new RegExp(`/${path}$`));
  }
};
// What the local mode keeps in IndexedDB (records by kind, then id).
const readLocalData = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open("ducat-local", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("data");
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const read = request.result.transaction("data").objectStore("data").get("snapshot");
    read.onerror = () => reject(read.error);
    read.onsuccess = () => {
      request.result.close();
      resolve(read.result?.records ?? null);
    };
  };
}));

test("landing starts the local mode without serious accessibility violations", async ({ page }) => {
  const pageErrors = [];
  const consoleErrors = [];
  const firstPartyFailures = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource:")) {
      consoleErrors.push(message.text());
    }
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === "http://127.0.0.1:4173" && response.status() >= 400) {
      firstPartyFailures.push(`${response.status()} ${url.pathname}`);
    }
  });
  await page.goto(".");
  await expect(page).toHaveTitle(/Ducat/i);
  const preview = page.getByRole("img", { name: /panoramica di ducat/i });
  await expect(preview).toHaveCount(2);
  await expect.poll(() => preview.evaluateAll((images) => images.every((image) => image.naturalWidth > 0))).toBe(true);
  const security = page.getByRole("region", { name: "I tuoi movimenti, leggibili solo da te" });
  await expect(security).toContainText("prima di sincronizzarli");
  await expect(security.getByRole("link", { name: "Leggi l’informativa privacy" })).toHaveAttribute("href", "/privacy");
  const faq = page.getByRole("region", { name: "Domande frequenti" });
  const question = faq.getByText("A cosa serve il codice di recupero?", { exact: true });
  const answer = faq.getByText(/Ti permette di aprire l’archivio se non hai accesso/);
  await expect(answer).toBeHidden();
  await question.click();
  await expect(answer).toBeVisible();
  await question.click();
  await expect(answer).toBeHidden();
  await expect(faq.getByRole("link", { name: /centro di supporto/i })).toHaveAttribute("href", /support\/#italiano$/);
  const useLocal = page.getByRole("button", { name: USE_LOCAL }).first();
  await expect(useLocal).toBeVisible();
  await page.locator(".animate-page-in").evaluateAll((elements) =>
    Promise.all(elements.flatMap((element) => element.getAnimations().map((animation) => animation.finished)))
  );

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["critical", "serious"].includes(violation.impact))).toEqual([]);

  await expect(page.locator("#try")).toHaveCount(0);
  await useLocal.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // Starting without an account opens completely clean, with no sample movements.
  await expect(page.getByTestId("local-samples-notice")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Stipendio/ })).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(firstPartyFailures).toEqual([]);
});

test("the 3-step onboarding from the landing page starts local mode completely clean", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(".");
  await page.getByRole("button", { name: "Inizia in un minuto" }).first().click();
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole("heading", { level: 1, name: "I tuoi soldi, finalmente chiari." })).toBeVisible();

  // Contrast is measured on the settled step, not halfway through its entrance.
  const serious = async () => {
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map((animation) => animation.finished)));
    return (await new AxeBuilder({ page }).analyze()).violations
      .filter((violation) => ["critical", "serious"].includes(violation.impact)).map((violation) => violation.id);
  };

  expect(await serious()).toEqual([]);
  await page.getByRole("button", { name: "Iniziamo" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Leggibili solo da te" })).toBeVisible();
  await page.getByRole("button", { name: "Tieni premuto per cifrare" }).press("Enter");
  await expect(page.getByText("Archivio cifrato", { exact: true })).toBeVisible();
  expect(await serious()).toEqual([]);
  await page.getByRole("button", { name: "Continua" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Scegli come iniziare" })).toBeVisible();
  await expect(page.getByText("Account cloud", { exact: true })).toBeVisible();
  await expect(page.getByText("Senza account", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await serious()).toEqual([]);
  await page.getByRole("button", { name: "Continua senza account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const records = await readLocalData(page);
  expect(Object.keys(records?.transactions || {})).toEqual([]);
  expect(Object.keys(records?.recurring || {})).toEqual([]);
  await expect(page.getByTestId("local-samples-notice")).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("unsafe deep links fall back to home", { tag: "@desktop-only" }, async ({ page }) => {
  await page.goto("does-not-exist");
  await expect(page).toHaveURL(/\/$/);
});

test("auth pages load the account client without errors", async ({ page }) => {
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource:")) problems.push(message.text());
  });
  await page.goto("login");
  await expect(page.locator("#email")).toBeVisible();
  await page.goto("reset-password");
  await expect(page.getByText(/link (non è valido|is invalid)/i)).toBeVisible();
  await expect(page.getByRole("link", { name: /nuovo link|new link/i })).toBeVisible();
  // Waiting for the email confirmation: the app shows the verification page.
  await page.evaluate(() => localStorage.setItem("ducat-pending-verification", "ada@example.com"));
  await page.goto("dashboard");
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByText("ada@example.com")).toBeVisible();
  expect(problems).toEqual([]);
});

const ADD_BUTTON = /^(nuovo movimento|new transaction)$/i;
const CATEGORY_BUTTON = /^(categoria|category): /i;
const CATEGORY_SHEET = /^(seleziona una categoria|select a category)$/i;

const transactionCategory = async (page, dialog, name) => {
  const trigger = dialog.getByRole("button", { name: CATEGORY_BUTTON });
  if (await trigger.isVisible()) {
    await trigger.click();
    const sheet = page.getByRole("dialog", { name: CATEGORY_SHEET });
    return sheet.getByRole("button", { name });
  }
  return dialog.getByRole("radio", { name });
};

const mockVaultAccount = (uid, keys) => {
  const authUser = { id: uid, email: "vault@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { lang: "it" } };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const token = Buffer.from(JSON.stringify({ sub: uid, exp: expires_at, role: "authenticated", session_id: "vault-test-session" })).toString("base64url");
  const session = { access_token: `eyJhbGciOiJIUzI1NiJ9.${token}.dGVzdA`, refresh_token: "fixture", expires_at, user: authUser };
  const records = new Map();
  const pairings = new Map();
  const writes = [];
  let revision = 0;
  let active = Boolean(keys);
  let pairingRequestsMigrated = true;
  let automaticPairing = false;
  let pairingKeyCheck = null;
  let keyProof = null;
  let recoveryUpdatedAt = null;
  const devices = new Map();
  const passkeys = new Map();
  const resets = [];
  const proven = (proof) => {
    if (!/^[0-9a-f]{64}$/.test(proof || "") || !active || keys?.v !== 2) return false;
    keyProof ??= proof;
    return keyProof === proof;
  };
  const listRows = (route, rows) => {
    const params = new URL(route.request().url()).searchParams;
    const id = params.get("id")?.slice(3);
    const selected = id ? rows.filter((row) => row.id === id) : rows;
    if (route.request().method() === "HEAD") {
      return route.fulfill({ status: 200, headers: {
        "content-range": `${selected.length ? `0-${selected.length - 1}` : "*"}/${selected.length}`,
        "access-control-expose-headers": "Content-Range",
      }, body: "" });
    }
    return route.fulfill({ json: selected });
  };
  const prepare = async (tab, sessionId) => {
    const browserSession = sessionId ? {
      ...session,
      access_token: session.access_token.replace(token, Buffer.from(JSON.stringify({
        sub: uid, exp: expires_at, role: "authenticated", session_id: sessionId,
      })).toString("base64url")),
    } : session;
    await tab.addInitScript((auth) => {
      if (!localStorage.getItem("ducat-auth")) localStorage.setItem("ducat-auth", JSON.stringify(auth));
    }, browserSession);
    await tab.routeWebSocket("**/realtime/v1/websocket*", () => {});
    await tab.route((url) => url.pathname.startsWith("/rest/v1/") || url.pathname.startsWith("/auth/v1/"), async (route) => {
      const endpoint = new URL(route.request().url()).pathname.split("/").at(-1);
      if (endpoint === "vault_accounts") {
        const select = new URL(route.request().url()).searchParams.get("select");
        const row = { keys, active, revision, pairing_key_check: pairingKeyCheck, recovery_updated_at: recoveryUpdatedAt, user_id: uid };
        const values = Object.fromEntries(select.split(",").map((column) => column.trim()).map((column) => [column, row[column]]));
        return route.fulfill({ json: keys ? [values] : [] });
      }
      if (endpoint === "vault_devices") return listRows(route, [...devices.values()]);
      if (endpoint === "vault_passkeys") return listRows(route, [...passkeys.values()]);
      if (endpoint === "register_vault_device") {
        const { p_id, p_ciphertext, p_proof } = route.request().postDataJSON();
        if (!proven(p_proof)) return route.fulfill({ json: false });
        const now = new Date().toISOString();
        devices.set(p_id, { id: p_id, ciphertext: p_ciphertext, created_at: devices.get(p_id)?.created_at ?? now, last_seen_at: now });
        return route.fulfill({ json: true });
      }
      if (endpoint === "remove_vault_device") {
        const { p_id, p_proof } = route.request().postDataJSON();
        return route.fulfill({ json: proven(p_proof) && devices.delete(p_id) });
      }
      if (endpoint === "add_vault_passkey") {
        const { p_id, p_rp_id, p_salt, p_wrapped, p_label, p_proof } = route.request().postDataJSON();
        if (!proven(p_proof) || passkeys.has(p_id)) return route.fulfill({ json: false });
        passkeys.set(p_id, { id: p_id, rp_id: p_rp_id, salt: p_salt, wrapped: p_wrapped, label: p_label, created_at: new Date().toISOString() });
        return route.fulfill({ json: true });
      }
      if (endpoint === "remove_vault_passkey") {
        const { p_id, p_proof } = route.request().postDataJSON();
        return route.fulfill({ json: proven(p_proof) && passkeys.delete(p_id) });
      }
      if (endpoint === "rotate_vault_recovery") {
        const { p_expected, p_keys, p_proof } = route.request().postDataJSON();
        if (!proven(p_proof) || keys.recovery !== p_expected || p_keys.recovery === p_expected
          || p_keys.id !== (keys.id || keys.recovery)) return route.fulfill({ json: false });
        keys = p_keys;
        recoveryUpdatedAt = new Date().toISOString();
        return route.fulfill({ json: true });
      }
      if (endpoint === "reset_vault") {
        resets.push(route.request().headers().authorization);
        keys = null;
        active = false;
        revision = 0;
        keyProof = null;
        for (const store of [records, devices, passkeys, pairings]) store.clear();
        return route.fulfill({ json: true });
      }
      if (endpoint === "token" && new URL(route.request().url()).searchParams.get("grant_type") === "password") {
        const { password } = route.request().postDataJSON();
        if (password !== "login password") return route.fulfill({ status: 400, json: { error: "invalid_grant", error_code: "invalid_credentials", msg: "Invalid login credentials" } });
        return route.fulfill({ json: { ...session, token_type: "bearer", expires_in: 3600 } });
      }
      if (endpoint === "start_vault") {
        if (keys) return route.fulfill({ json: false });
        ({ p_keys: keys } = route.request().postDataJSON());
        return route.fulfill({ json: true });
      }
      if (endpoint === "vault_pairings") {
        const params = new URL(route.request().url()).searchParams;
        if (!pairingRequestsMigrated && (params.has("rejected_at") || params.get("select")?.includes("rejected_at"))) {
          return route.fulfill({ status: 400, json: { code: "42703", message: "column rejected_at does not exist" } });
        }
        const id = params.get("id")?.slice(3);
        const row = pairings.get(id);
        if (row && !pairingRequestsMigrated) {
          const legacy = { ...row };
          delete legacy.rejected_at;
          return route.fulfill({ json: [legacy] });
        }
        const pending = [...pairings.values()].filter((request) => !request.ciphertext && !request.rejected_at);
        return route.fulfill({ json: id ? (row ? [row] : []) : pending });
      }
      if (endpoint.endsWith("_automatic") && !automaticPairing) {
        return route.fulfill({ status: 404, json: { code: "PGRST202", message: "Function not found" } });
      }
      if (endpoint === "start_vault_pairing" || endpoint === "start_vault_pairing_automatic") {
        const { p_id, p_receiver } = route.request().postDataJSON();
        pairings.set(p_id, {
          id: p_id, expires_at: new Date(Date.now() + 600_000).toISOString(),
          receiver_public: p_receiver, sender_public: null, ciphertext: null, rejected_at: null,
          request_session: endpoint.endsWith("_automatic") ? sessionId : null,
        });
        return route.fulfill({ json: true });
      }
      if (endpoint === "approve_vault_pairing" || endpoint === "approve_vault_pairing_automatic") {
        const { p_id, p_sender, p_receiver, p_ciphertext, p_key_check } = route.request().postDataJSON();
        const request = pairings.get(p_id);
        if (request?.receiver_public !== p_receiver || request.ciphertext || request.rejected_at) return route.fulfill({ json: false });
        const automatic = endpoint.endsWith("_automatic");
        if (automatic && (!request.request_session || request.request_session === sessionId)) return route.fulfill({ json: false });
        if (automatic) pairingKeyCheck = p_key_check;
        Object.assign(request, { sender_public: p_sender, ciphertext: p_ciphertext, automatic_approval: automatic });
        return route.fulfill({ json: true });
      }
      if (endpoint === "reject_vault_pairing") {
        const request = pairings.get(route.request().postDataJSON().p_id);
        if (!request || request.ciphertext || request.rejected_at) return route.fulfill({ json: false });
        request.rejected_at = new Date().toISOString();
        return route.fulfill({ json: true });
      }
      if (endpoint === "remove_vault_pairing") {
        pairings.delete(route.request().postDataJSON().p_id);
        return route.fulfill({ status: 204 });
      }
      if (endpoint === "read_vault_legacy") return route.fulfill({ json: [] });
      if (endpoint === "finish_vault") {
        active = true;
        return route.fulfill({ json: true });
      }
      if (endpoint === "read_vault_changes") {
        const { p_after, p_id, p_through } = route.request().postDataJSON();
        return route.fulfill({ json: [...records.values()].filter((row) => row.revision <= p_through
          && (row.revision > p_after || (p_id !== null && row.revision === p_after && row.id > p_id))) });
      }
      if (endpoint === "write_vault") {
        const payload = route.request().postDataJSON();
        if (payload.p_revision !== revision) return route.fulfill({ json: false });
        revision += 1;
        writes.push(payload);
        for (const record of payload.p_changes) records.set(record.id, { ...record, revision });
        return route.fulfill({ json: true });
      }
      if (endpoint === "logout") return route.fulfill({ status: 204 });
      if (endpoint === "user") return route.fulfill({ json: authUser });
      if (endpoint === "profiles") return route.fulfill({ json: [{ username: "Ada", display_name: "Ada", email: authUser.email }] });
      return route.fulfill({ status: 404, json: { message: `Unexpected test request: ${endpoint}` } });
    });
  };
  return {
    prepare, records, writes, devices, passkeys, resets, getKeys: () => keys,
    setPairingRequestsMigrated: (value) => { pairingRequestsMigrated = value; },
    enableAutomaticPairing: () => { automaticPairing = true; },
    addCollidingPairing: () => {
      const original = [...pairings.values()][0];
      const number = BigInt(`0x${original.id}`);
      const collision = (number < 1000n ? number + 1000n : number - 1000n).toString(16).padStart(16, "0");
      pairings.set(collision, { ...original, id: collision });
      return () => pairings.delete(collision);
    },
  };
};

test("unlocks an archive on two devices and persists offline writes only as ciphertext", async ({ page, browser, context }) => {
  const uid = "00000000-0000-4000-8000-0000000000aa";
  const passphrase = "a separate archive passphrase";
  const code = newRecoveryCode();
  const keys = await createVaultKeys(uid, passphrase, code);
  const key = await unwrapVaultKey(uid, keys, passphrase);
  const archive = await vaultCrypto(uid, key);
  key.fill(0);
  const { prepare, records, writes } = mockVaultAccount(uid, keys);
  await prepare(page);
  await page.goto("transactions");
  await page.getByLabel("Passphrase dell’archivio").fill("wrong passphrase");
  await page.getByRole("button", { name: /^sblocca$/i }).click();
  await expect(page.getByRole("alert")).toContainText(/non è valido/);
  await page.getByLabel("Passphrase dell’archivio").fill(passphrase);
  await page.getByRole("button", { name: /^sblocca$/i }).click();
  const description = "Movimento inserito offline";
  await expect(page.getByRole("button", { name: ADD_BUTTON }).first()).toBeVisible();
  // An empty archive saves its account currency once, from the device region (it-IT → EUR).
  await expect.poll(() => writes.length).toBe(1);
  const [settings] = [...records.values()];
  expect(await archive.open(settings.ciphertext, "record", settings.id)).toMatchObject({ value: { currency: "EUR" } });
  await context.setOffline(true);
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("12,50");
  await (await transactionCategory(page, dialog, /^(trasporti|transportation)$/i)).click();
  await dialog.locator("#transaction-description").fill(description);
  await dialog.getByRole("button", { name: /12,50|12\.50/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: new RegExp(description) })).toBeVisible();
  expect(writes).toHaveLength(1);
  const persistedQueue = await page.evaluate((userId) => new Promise((resolve, reject) => {
    const request = indexedDB.open("ducat-encrypted-archive");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const record = db.transaction("accounts").objectStore("accounts").get(`${userId}:queue`);
      record.onsuccess = () => { db.close(); resolve(record.result); };
      record.onerror = () => reject(record.error);
    };
  }), uid);
  expect(persistedQueue).not.toContain(description);
  expect(JSON.stringify(await archive.open(persistedQueue, "queue"))).toContain(description);
  await context.setOffline(false);
  await expect.poll(() => writes.length).toBe(2);
  const opened = await Promise.all([...records.values()].map((record) => archive.open(record.ciphertext, "record", record.id)));
  expect(JSON.stringify(writes)).not.toContain(description);
  expect(opened.find((record) => record.value?.description === description)).toMatchObject({ value: { description, amount_minor: 1250, currency: "EUR" } });

  const second = await browser.newContext({ locale: "it-IT", baseURL: page.url() });
  try {
    const tab = await second.newPage();
    await prepare(tab);
    await tab.goto("/reset-password");
    await expect(tab.locator("#new-password")).toBeVisible();
    await tab.goto(page.url());
    await tab.getByRole("button", { name: "Usa il codice di recupero" }).click();
    await tab.getByLabel("Codice di recupero", { exact: true }).fill(code);
    await tab.getByRole("button", { name: /^sblocca$/i }).click();
    await expect(tab.getByRole("button", { name: new RegExp(description) })).toContainText("12,50");
  } finally {
    await second.close();
  }
});

test("activates an archive with a device PIN and resumes or recovers on demand", async ({ page, browser, context }) => {
  test.skip(process.env.VITE_ENABLE_ENCRYPTED_VAULT !== "true", "New activation is opt-in for test builds");
  test.setTimeout(90_000);
  const uid = "00000000-0000-4000-8000-0000000000bb";
  const pin = "012345";
  const fixture = mockVaultAccount(uid);
  const fillPin = async (tab, value) => {
    await tab.getByLabel("Scegli un PIN di recupero di 6 cifre").fill(value);
    await tab.getByLabel("Conferma il PIN").fill(value);
  };
  const unlock = (tab) => tab.getByRole("button", { name: /^sblocca$/i }).click();
  const ready = (tab) => expect(tab.getByRole("button", { name: ADD_BUTTON }).first()).toBeVisible();
  // Approving a device lives in the profile's "Encrypted archive" sheet.
  const openApproveDevice = async () => {
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByTestId("row-archive").click();
    await page.getByTestId("row-approve-device").click();
  };

  await fixture.prepare(page);
  await page.goto("transactions");
  const recoveryCode = await page.locator("#archive-recovery-code").innerText();
  expect(recoveryCode).toMatch(/^[a-f0-9-]{71}$/);
  await fillPin(page, pin);
  await page.getByLabel("Ho salvato il codice di recupero").check();
  await expect(page.getByLabel("Ricorda lo sblocco su questo dispositivo")).toBeChecked();
  await page.getByRole("button", { name: "Attiva la cifratura" }).click();
  await ready(page);
  expect(fixture.getKeys()).toEqual({ v: 2, recovery: expect.stringMatching(/^[A-Za-z0-9+/]{80}$/) });
  await page.reload();
  await ready(page);

  const anotherTab = await context.newPage();
  await fixture.prepare(anotherTab);
  await anotherTab.goto(page.url());
  await ready(anotherTab);
  await anotherTab.close();

  await page.evaluate((userId) => new Promise((resolve, reject) => {
    const request = indexedDB.open("ducat-encrypted-archive");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("accounts", "readwrite");
      transaction.objectStore("accounts").delete(`${userId}:device-unlock`);
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = () => reject(transaction.error);
    };
  }), uid);
  await page.reload();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.getByLabel("PIN del dispositivo", { exact: true }).fill("999999");
    await unlock(page);
    await expect(page.getByRole("alert")).toContainText(attempt === 4 ? /esaurito i tentativi/ : /PIN del dispositivo è errato/);
  }
  await page.reload();
  await expect(page.getByLabel("Codice di recupero", { exact: true })).toBeVisible();
  await page.getByLabel("Codice di recupero", { exact: true }).fill(recoveryCode);
  await fillPin(page, "135791");
  await page.getByLabel("Ricorda lo sblocco su questo dispositivo").uncheck();
  await unlock(page);
  await ready(page);
  await page.reload();
  await page.getByLabel("PIN del dispositivo", { exact: true }).fill("135791");
  await page.getByLabel("Ricorda lo sblocco su questo dispositivo").uncheck();
  await unlock(page);
  await ready(page);

  fixture.enableAutomaticPairing();
  const second = await browser.newContext({ locale: "it-IT", baseURL: page.url() });
  try {
    const tab = await second.newPage();
    await fixture.prepare(tab, "pairing-requester");
    await tab.goto("transactions");
    await tab.getByRole("button", { name: "Approva da un altro dispositivo" }).click();
    const request = tab.getByRole("dialog");
    const pairingCode = await request.getByTestId("pairing-request-code").innerText();
    expect(pairingCode).toMatch(/^\d{3}$/);
    await expect(request.getByRole("status")).toContainText("In attesa di approvazione");

    await page.goto("profile");
    await page.getByLabel("PIN del dispositivo", { exact: true }).fill("135791");
    await page.getByLabel("Ricorda lo sblocco su questo dispositivo").uncheck();
    await unlock(page);
    await openApproveDevice();
    const source = page.getByRole("dialog");
    const codeInput = source.getByLabel("Codice di abbinamento");
    const approve = source.getByRole("button", { name: "Approva un dispositivo" });
    await codeInput.fill(pairingCode === "999" ? "998" : "999");
    await approve.click();
    await expect(source.getByRole("alert")).toContainText("Nessuna richiesta attiva");

    const removeCollision = fixture.addCollidingPairing();
    await codeInput.fill(pairingCode);
    await approve.click();
    await expect(source.getByRole("alert")).toContainText("Più richieste hanno questo codice");
    removeCollision();

    await source.getByRole("button", { name: "Rifiuta richiesta" }).click();
    await expect(request.getByRole("alert")).toHaveText("La richiesta è stata rifiutata.", { timeout: 12000 });
    await request.getByRole("button", { name: "Riprova" }).click();
    await expect(request.getByRole("status")).toContainText("In attesa di approvazione");
    const renewedCode = await request.getByTestId("pairing-request-code").innerText();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await openApproveDevice();
    await source.getByLabel("Codice di abbinamento").fill(renewedCode);
    await source.getByRole("button", { name: "Approva un dispositivo" }).click();
    await expect(source.getByText("Dispositivo approvato. Sul nuovo dispositivo scegli un PIN per l’archivio.")).toBeVisible();
    await expect(request).toBeHidden({ timeout: 15000 });
    await expect(tab.getByText("Dispositivo approvato. Scegli un PIN di recupero da usare qui.")).toBeVisible();
    await fillPin(tab, "135791");
    await tab.getByLabel("Ricorda lo sblocco su questo dispositivo").uncheck();
    await unlock(tab);
    await ready(tab);
    await tab.reload();
    await tab.getByLabel("PIN del dispositivo", { exact: true }).fill("135791");
    await tab.getByLabel("Ricorda lo sblocco su questo dispositivo").uncheck();
    await unlock(tab);
    await ready(tab);

    const authBeforeLogout = await tab.evaluate(() => localStorage.getItem("ducat-auth"));
    await tab.goto("profile");
    await tab.getByLabel("PIN del dispositivo", { exact: true }).fill("135791");
    await tab.getByLabel("Ricorda lo sblocco su questo dispositivo").uncheck();
    await unlock(tab);
    await tab.getByRole("button", { name: "Logout", exact: true }).first().click();
    await expect(tab).toHaveURL(/\/$/);
    await tab.evaluate((saved) => {
      const auth = JSON.parse(saved);
      const [header, payload, signature] = auth.access_token.split(".");
      const claims = JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")));
      claims.session_id = "new-login-session";
      auth.access_token = [header, btoa(JSON.stringify(claims)).replace(/=+$/, ""), signature].join(".");
      localStorage.setItem("ducat-auth", JSON.stringify(auth));
    }, authBeforeLogout);
    await tab.goto("transactions");
    await tab.getByLabel("PIN del dispositivo", { exact: true }).fill("135791");
    await unlock(tab);
    await ready(tab);
  } finally {
    await second.close();
  }
});

test("replaces the recovery code, lists devices, recovers with a passkey and resets the archive", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "The virtual authenticator runs once, on desktop Chromium");
  test.setTimeout(120_000);
  const uid = "00000000-0000-4000-8000-0000000000dd";
  const code = newRecoveryCode();
  const { secret, keys } = await createRecoveryVault(uid, code);
  const fixture = mockVaultAccount(uid, keys);
  // WebAuthn needs a domain: "localhost" is a secure origin, an IP address is not a valid RP ID.
  const context = await browser.newContext({ locale: "it-IT", baseURL: "http://localhost:4173/" });
  const page = await context.newPage();
  const ready = () => expect(page.getByRole("button", { name: ADD_BUTTON }).first()).toBeVisible();
  const fillPin = async (value) => {
    await page.getByLabel("Scegli un PIN di recupero di 6 cifre").fill(value);
    await page.getByLabel("Conferma il PIN").fill(value);
  };
  const forgetLocal = (names) => page.evaluate(({ userId, keys: entries }) => new Promise((resolve, reject) => {
    const request = indexedDB.open("ducat-encrypted-archive");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("accounts", "readwrite");
      for (const name of entries) transaction.objectStore("accounts").delete(`${userId}:${name}`);
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = () => reject(transaction.error);
    };
  }), { userId: uid, keys: names });
  // The recovery options live in the "Encrypted archive" sheet of the profile.
  const openArchive = async () => {
    await page.getByTestId("row-archive").click();
    return page.getByRole("dialog", { name: "Archivio cifrato" });
  };
  const openRow = async (testId) => {
    // Wait for any closing sheet to leave before opening the archive again.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openArchive();
    await page.getByTestId(testId).click();
    return page.getByRole("dialog");
  };
  try {
    await fixture.prepare(page);
    await page.goto("transactions");
    await page.getByLabel("Codice di recupero", { exact: true }).fill(code);
    await fillPin("246810");
    await page.getByRole("button", { name: /^sblocca$/i }).click();
    await ready();
    await expect.poll(() => fixture.devices.size).toBe(1);

    // The devices that open the archive, with this one marked.
    await page.reload();
    await ready();
    await page.goto("profile");
    // The advice to add a passkey shows on the archive row itself.
    await expect(page.getByTestId("row-archive")).toContainText("Aggiungi una passkey di recupero");
    let sheet = await openRow("row-recovery-devices");
    await expect(sheet.getByTestId("vault-device")).toHaveCount(1);
    await expect(sheet.getByTestId("vault-device")).toContainText("Questo dispositivo");
    await expect(sheet.getByRole("button", { name: "Rimuovi" })).toHaveCount(0);
    expect(JSON.stringify([...fixture.devices.values()])).not.toMatch(/chrome|mac|linux|web/i);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await openArchive();
    await expect(page.getByTestId("row-recovery-passkeys")).toContainText("Consigliata");
    await page.keyboard.press("Escape");

    // A new recovery code, with the printable kit.
    sheet = await openRow("row-recovery-code");
    await sheet.getByRole("button", { name: "Genera un nuovo codice" }).click();
    const replacement = await sheet.getByTestId("new-recovery-code").innerText();
    expect(replacement).toMatch(/^([0-9a-f]{8}-){7}[0-9a-f]{8}$/);
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Scarica il kit di recupero (PDF)" }).click();
    const kit = await download;
    expect(kit.suggestedFilename()).toMatch(/^ducat-recovery-kit-\d{4}-\d{2}-\d{2}\.pdf$/);
    await sheet.getByRole("button", { name: "Sostituisci il codice" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Conferma di aver salvato il nuovo codice.");
    expect(fixture.getKeys()).toEqual(keys);
    await sheet.getByLabel("Ho salvato il nuovo codice").check();
    await sheet.getByRole("button", { name: "Sostituisci il codice" }).click();
    await expect(page.getByText("Codice sostituito. Il codice precedente non apre più l’archivio.")).toBeVisible();
    const rotated = fixture.getKeys();
    expect(rotated).toEqual({ v: 2, recovery: expect.stringMatching(/^[A-Za-z0-9+/]{80}$/), id: keys.recovery });
    expect(await unwrapVaultKey(uid, rotated, replacement, true)).toEqual(secret);
    await expect(unwrapVaultKey(uid, rotated, code, true)).rejects.toBeDefined();
    await page.keyboard.press("Escape");
    await openArchive();
    await expect(page.getByTestId("row-recovery-code")).toContainText("Sostituito il");
    await page.keyboard.press("Escape");

    // A recovery passkey on a virtual authenticator with PRF support.
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
      protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true,
    } });
    sheet = await openRow("row-recovery-passkeys");
    await sheet.getByRole("button", { name: "Aggiungi una passkey" }).click();
    await expect(page.getByText("Passkey aggiunta. Puoi usarla dalla schermata di sblocco.")).toBeVisible();
    await expect(sheet.getByTestId("vault-passkey")).toHaveCount(1);
    expect([...fixture.passkeys.values()][0]).toMatchObject({ rp_id: "localhost" });
    expect(JSON.stringify([...fixture.passkeys.values()])).not.toContain(Buffer.from(secret).toString("base64"));
    await page.keyboard.press("Escape");
    await openArchive();
    await expect(page.getByTestId("row-recovery-passkeys")).toContainText("1 passkey configurata");
    await page.keyboard.press("Escape");

    // A device without its PIN recovers with the passkey and sets a new one.
    await forgetLocal(["pin", "device-unlock"]);
    await page.goto("transactions");
    await page.getByRole("button", { name: "Usa una passkey" }).click();
    await expect(page.getByText("Passkey verificata. Scegli il PIN da usare qui.")).toBeVisible();
    await fillPin("135790");
    await page.getByRole("button", { name: /^sblocca$/i }).click();
    await ready();

    // Removed from another device: the next unlock forgets the local access.
    await expect.poll(() => fixture.devices.size).toBe(1);
    fixture.devices.clear();
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("Questo dispositivo è stato rimosso", { timeout: 10_000 });
    await expect(page.getByLabel("Codice di recupero", { exact: true })).toBeVisible();

    // Every way in is lost: the explicit reset, with its warning.
    await page.getByRole("button", { name: "Hai perso l’accesso all’archivio?" }).click();
    sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("note")).toContainText("Lo storico verrà eliminato per sempre");
    await sheet.getByLabel("Password di accesso").fill("login password");
    await sheet.getByRole("button", { name: "Elimina lo storico e reimposta" }).click();
    await expect(sheet.getByRole("alert")).toContainText("scrivi ELIMINA");
    expect(fixture.resets).toHaveLength(0);
    await sheet.getByLabel("Ho capito che lo storico verrà eliminato e non potrà essere recuperato").check();
    await sheet.getByLabel("Per confermare, scrivi ELIMINA").fill("elimina");
    await sheet.getByLabel("Password di accesso").fill("wrong password");
    await sheet.getByRole("button", { name: "Elimina lo storico e reimposta" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Verifica la password");
    expect(fixture.getKeys()).not.toBeNull();
    await sheet.getByLabel("Password di accesso").fill("login password");
    await sheet.getByRole("button", { name: "Elimina lo storico e reimposta" }).click();
    await expect(page.getByText("Archivio reimpostato. Ora puoi crearne uno nuovo.")).toBeVisible();
    expect(fixture.resets).toHaveLength(1);
    expect(fixture.getKeys()).toBeNull();
    expect(fixture.devices.size + fixture.passkeys.size + fixture.records.size).toBe(0);
    if (process.env.VITE_ENABLE_ENCRYPTED_VAULT === "true") {
      await expect(page.getByRole("heading", { name: "Proteggi il tuo archivio" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Scarica il kit di recupero (PDF)" })).toBeEnabled();
    }
  } finally {
    await context.close();
  }
});

test("a sign-up waiting for the confirmation can try the app with local data", async ({ page }) => {
  await page.goto(".");
  await page.evaluate(() => localStorage.setItem("ducat-pending-verification", "ada@example.com"));
  await page.goto("verify-email");
  await page.getByRole("button", { name: /esplora ducat mentre aspetti|explore ducat while you wait/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("status").filter({ hasText: "ada@example.com" })).toBeVisible();
  // The profile of the local mode leads to the confirmation.
  await page.goto("profile");
  await expect(page).toHaveURL(/\/profile$/);
  await page.getByTestId("row-local-confirm").click();
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.getByRole("button", { name: /continua su questo dispositivo|continue on this device/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("status").filter({ hasText: "ada@example.com" })).toBeVisible();
  await page.getByRole("button", { name: /^(conferma email|confirm email)$/i }).first().click();
  await expect(page).toHaveURL(/\/verify-email$/);
});

test("transaction fields remain readable on mobile before and after focus", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile form regression");
  await page.goto(".");
  await startLocalMode(page);
  await page.getByRole("button", { name: ADD_BUTTON }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: /other date|altra data/i }).click();
  for (const id of ["transaction-amount", "transaction-description", "transaction-date"]) {
    const field = dialog.locator(`#${id}`);
    const size = async () => parseFloat(await field.evaluate((element) => getComputedStyle(element).fontSize));
    expect(await size()).toBeGreaterThanOrEqual(16);
    await field.focus();
    expect(await size()).toBeGreaterThanOrEqual(16);
  }
  await dialog.locator("#transaction-amount").fill("12.50");
  await dialog.locator("#transaction-description").fill("Pranzo");
  await expect(dialog.locator("#transaction-description")).toHaveValue("Pranzo");
  const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewport).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/);
});

test("adds, edits and deletes a transaction without an account", async ({ page, isMobile }) => {
  await page.goto(".");
  await startLocalMode(page, "transactions");
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("12,50");
  await (await transactionCategory(page, dialog, /^(transportation|trasporti)$/i)).click();
  await dialog.locator("#transaction-description").fill("Biglietto treno");
  await dialog.getByRole("button", { name: /12,50|12\.50/ }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("button", { name: /Biglietto treno/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText("12,50");

  await row.click();
  if (isMobile) {
    await page.getByRole("dialog").getByRole("button", { name: /^(edit|modifica)$/i }).click();
  }
  const editor = isMobile ? page.getByRole("dialog") : page.getByRole("complementary", { name: /edit transaction|modifica movimento/i });
  await editor.locator("input[inputmode=decimal]").fill("15");
  await editor.getByRole("button", { name: /save changes|salva modifiche/i }).click();
  await expect(page.getByRole("button", { name: /Biglietto treno/ })).toContainText("15,00");

  await page.getByRole("button", { name: /Biglietto treno/ }).click();
  if (isMobile) {
    await page.getByRole("dialog").getByRole("button", { name: /^(delete|elimina)$/i }).click();
  } else {
    await page.getByRole("complementary").getByRole("button", { name: /^(delete|elimina)$/i }).click();
  }
  await page.getByRole("dialog").getByRole("button", { name: /elimina definitivamente|delete permanently/i }).click();
  // Optimistic delete: the row disappears at once, and the toast can undo it.
  await expect(page.getByRole("button", { name: /Biglietto treno/ })).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: /^(annulla|undo)$/i }).click();
  await expect(page.getByRole("button", { name: /Biglietto treno/ })).toHaveCount(1);

  await page.getByRole("button", { name: /Biglietto treno/ }).click();
  if (isMobile) {
    await page.getByRole("dialog").getByRole("button", { name: /^(delete|elimina)$/i }).click();
  } else {
    await page.getByRole("complementary").getByRole("button", { name: /^(delete|elimina)$/i }).click();
  }
  await page.getByRole("dialog").getByRole("button", { name: /elimina definitivamente|delete permanently/i }).click();
  await expect(page.getByRole("button", { name: /Biglietto treno/ })).toHaveCount(0);
});

for (const colorScheme of ["light", "dark"]) {
  test(`app pages have no serious accessibility violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto(".");
    await startLocalMode(page, "transactions");
    const closeToast = page.getByRole("button", { name: /chiudi notifica|close notification/i }).first();
    if (await closeToast.isVisible()) {
      await closeToast.click();
      await expect(closeToast).toBeHidden();
    }
    for (const path of ["dashboard", "transactions", "analytics", "recurring", "budgets"]) {
      await page.evaluate((target) => {
        window.history.pushState({}, "", `/${target}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }, path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations.filter((violation) => ["critical", "serious"].includes(violation.impact));
      expect(serious.map((violation) => `${path}: ${violation.id} ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
    }
  });
}

test("pages never scroll horizontally on mobile, even with long descriptions", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile layout regression");
  await page.goto(".");
  await startLocalMode(page);
  await page.getByRole("button", { name: ADD_BUTTON }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("1234,56");
  await dialog.locator("#transaction-description").fill("Canone di competenza ottobre 2026 Via La Salle 14 appartamento secondo piano interno 7");
  await dialog.getByRole("button", { name: /1\.234,56/ }).click();
  await expect(dialog).toBeHidden();
  for (const path of ["dashboard", "transactions", "analytics", "recurring", "budgets"]) {
    await page.evaluate((target) => {
      window.history.pushState({}, "", `/${target}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // <main> clips horizontal overflow, so check the cards themselves.
    const overflow = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll("main section, main .surface")]
      .map((element) => Math.ceil(element.getBoundingClientRect().right - window.innerWidth))));
    expect(overflow, `${path} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
  }
});

test("desktop dashboard uses the window and keeps quick entry fields separate", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop quick entry");
  await page.goto(".");
  await startLocalMode(page);
  await page.getByRole("link", { name: /^(panoramica|overview)$/i }).click();
  const form = page.getByRole("form", { name: /aggiunta rapida|quick add/i });
  for (const width of [1920, 1200, 1024]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(form).toBeVisible();
    await expect(form.locator("input").first()).toHaveCSS("font-size", "15px");
    if (width === 1920) expect((await form.boundingBox()).width).toBeGreaterThan(1200);
    const fields = await form.locator("input, select, button").evaluateAll(elements =>
      elements.map(el => el.getBoundingClientRect().toJSON())
    );
    for (const [index, field] of fields.entries()) {
      for (const next of fields.slice(index + 1)) {
        expect(field.right <= next.left || field.bottom <= next.top || next.right <= field.left).toBe(true);
      }
    }
  }
  await form.getByRole("textbox", { name: /importo|amount/i }).fill("6,50");
  await form.getByRole("textbox", { name: /descrizione|description/i }).fill("Caffè in stazione");
  await form.getByRole("button").click();
  await expect(page.getByRole("button", { name: /Caffè in stazione/ })).toBeVisible();
});

test("desktop workspaces keep transaction details and budget controls usable when resized", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop workspaces");
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.goto(".");
  await startLocalMode(page, "transactions");
  const sidebar = page.locator(".app-sidebar");
  expect((await sidebar.boundingBox()).width).toBeLessThan(90);

  const summary = page.locator(".transactions-sidebar .transaction-totals-card");
  await expect(summary).toBeVisible();
  const summaryWidth = (await summary.boundingBox()).width;
  await page.getByRole("button", { name: ADD_BUTTON }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("24,50");
  await dialog.locator("#transaction-description").fill("Spesa del mercato");
  await dialog.getByRole("button", { name: /24,50/ }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: /spesa del mercato/i }).click();
  const inspector = page.locator(".transaction-inspector");
  await expect(inspector).toBeVisible();
  expect((await inspector.boundingBox()).width).toBeCloseTo(summaryWidth);
  await inspector.getByRole("button", { name: /chiudi/i }).click();
  await expect(summary).toBeVisible();

  await page.setViewportSize({ width: 2000, height: 1000 });
  await sidebar.getByRole("link", { name: /budget mensili/i }).click();
  const categories = page.locator(".budget-categories");
  const totals = page.locator(".budget-summary");
  await expect(categories).toHaveCSS("display", "grid");
  const [list, total] = await Promise.all([categories.boundingBox(), totals.boundingBox()]);
  expect(list.x + list.width).toBeLessThan(total.x);
  await expect(page.getByRole("button", { name: /salva budget/i })).toHaveCount(0);
  await page.getByLabel(/budget mensile per spesa$/i).fill("40");
  await expect(page.getByRole("button", { name: /salva budget/i })).toBeVisible();
  await page.getByRole("button", { name: /^annulla$/i }).click();
  await expect(page.getByRole("button", { name: /salva budget/i })).toHaveCount(0);

  await sidebar.getByRole("link", { name: /analisi/i }).click();
  const trend = page.locator(".analytics-trend");
  const breakdown = page.locator(".category-card");
  await expect(trend).toBeVisible();
  await expect(breakdown).toBeVisible();
  const [trendBox, categoryBox] = await Promise.all([trend.boundingBox(), breakdown.boundingBox()]);
  expect(trendBox.x + trendBox.width).toBeLessThan(categoryBox.x);
});

test("a wide Mac workspace fills the space beside the sidebar and scales with preferred text", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mac window layout");
  await page.setViewportSize({ width: 2560, height: 1200 });
  await page.goto(".");
  await page.evaluate(() => localStorage.setItem("ducat-local-mode", "true"));
  await page.goto("dashboard");
  const dashboard = page.locator(".dashboard-page");
  await expect(dashboard).toBeVisible();
  for (const mode of ["desktop", "mobile"]) {
    // Both native shells supply the host independently of the layout viewport.
    await page.locator("html").evaluate((html, mode) => {
      html.dataset.mode = mode;
      html.dataset.host = "macos";
    }, mode);
    await expect(dashboard).toHaveCSS("font-size", "20px");
    const sidebar = await page.locator(".app-sidebar").boundingBox();
    const content = await dashboard.boundingBox();
    expect(content.x - sidebar.x - sidebar.width).toBeCloseTo(30);
    expect(2560 - content.x - content.width).toBeCloseTo(30);
  }
  await page.locator("html").evaluate(html => html.style.setProperty("--system-text-size", "24px"));
  await expect(dashboard).toHaveCSS("font-size", "30px");
});

// iPhone Duo: outer screen, and the inner screen in landscape and portrait.
for (const [name, viewport, columns] of [
  ["outer screen", { width: 466, height: 678 }, 1],
  ["inner screen in landscape", { width: 951, height: 669 }, 2],
  ["inner screen in portrait", { width: 669, height: 951 }, 2],
]) {
  test(`iPhone Duo ${name} uses the space without overflowing`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: "it-IT" });
    const page = await context.newPage();
    await page.goto(".");
    await page.evaluate(() => {
      localStorage.setItem("ducat-demo-enabled", "true");
      localStorage.setItem("ducat-demo-transactions", JSON.stringify([{
        id: "duo-income", type: "income", amountMinor: 1263000, currency: "EUR", description: "Stipendio",
        category: "stipendio", dateKey: new Date().toLocaleDateString("sv-SE"), isSample: false,
      }]));
    });
    await page.goto("dashboard");
    const summary = page.getByRole("region", { name: /riepilogo|summary/i });
    await expect(summary).toBeVisible();
    const money = page.locator("section[aria-labelledby='where-money-goes']");
    const recent = page.locator("section[aria-labelledby='recent-transactions']");
    const [a, b, c] = await Promise.all([summary.boundingBox(), money.boundingBox(), recent.boundingBox()]);
    // Two columns: the cards share a row; one column: they are stacked.
    expect(Math.abs(a.y - b.y) < 2).toBe(columns === 2);
    if (columns === 1) {
      expect(c.y).toBeGreaterThanOrEqual(a.y + a.height);
      expect(b.y).toBeGreaterThanOrEqual(c.y + c.height);
    } else {
      expect(c.y).toBeGreaterThanOrEqual(Math.max(a.y + a.height, b.y + b.height));
    }
    const overflow = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll("main section, main .surface, .amount")]
      .map((element) => Math.ceil(element.getBoundingClientRect().right - window.innerWidth))));
    expect(overflow).toBeLessThanOrEqual(0);
    // The balance never runs under the privacy toggle next to it.
    const amount = await summary.locator(".amount").first().evaluate((element) => element.scrollWidth - element.parentElement.clientWidth);
    expect(amount).toBeLessThanOrEqual(0);
    await context.close();
  });
}

// iPhone Duo inner screen: the overview fills the screen exactly, the rest of
// the cycle included, whether or not anything recurring is due.
for (const [name, viewport] of [
  ["landscape", { width: 951, height: 669 }],
  ["portrait", { width: 669, height: 951 }],
]) {
  for (const withRecurring of [false, true]) {
    test(`iPhone Duo inner screen in ${name}: the overview fits ${withRecurring ? "with" : "without"} payments due`, async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
      const { context, page } = await openDuoDemo(browser, viewport, duoSpending);
      const due = new Date();
      due.setDate(due.getDate() + 1);
      await page.evaluate((rules) => localStorage.setItem("ducat-demo-recurring", JSON.stringify(rules)), withRecurring ? [{
        id: "duo-rent", type: "expense", amountMinor: 65000, currency: "EUR", description: "Affitto", category: "casa",
        frequency: "monthly", anchorDateKey: due.toLocaleDateString("sv-SE"), nextIndex: 0, mode: "auto", paused: false,
      }] : []);
      await page.goto("dashboard");
      const plan = page.locator("section[aria-labelledby='plan-title']");
      await expect(plan).toBeVisible();
      await expect(page.getByTestId("plan-margin")).toBeVisible();
      if (!withRecurring) await expect(plan.getByText("Nessuna spesa in arrivo")).toBeVisible();
      const recent = page.locator("section[aria-labelledby='recent-transactions']");
      const [planBox, recentBox] = await Promise.all([plan.boundingBox(), recent.boundingBox()]);
      // Both columns run to the same bottom edge, and the page does not scroll.
      expect(Math.abs(planBox.y + planBox.height - (recentBox.y + recentBox.height))).toBeLessThan(2);
      const scroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(scroll).toBeLessThanOrEqual(1);
      await context.close();
    });
  }
}

// The cycle card picks its layout from the height of the margin: that choice
// must not change the height, or the card flips between layouts forever.
test("iPhone Duo inner screen: the cycle card settles at every height", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const { context, page } = await openDuoDemo(browser, { width: 951, height: 600 }, [
    { id: "duo-salary", type: "income", amountMinor: 200000, description: "Stipendio", category: "stipendio" },
    { id: "duo-rent", type: "expense", amountMinor: 41000, description: "Mutuo", category: "casa" },
  ]);
  await page.goto("dashboard");
  await expect(page.getByTestId("plan-margin")).toBeVisible();
  const moving = [];
  for (let height = 580; height <= 680; height += 4) {
    await page.setViewportSize({ width: 951, height });
    const moves = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const top = () => Math.round(document.querySelector("[data-testid='plan-margin']").getBoundingClientRect().top);
      for (let index = 0; index < 10; index += 1) await frame();
      let last = top();
      let count = 0;
      for (let index = 0; index < 10; index += 1) {
        await frame();
        if (top() !== last) count += 1;
        last = top();
      }
      return count;
    });
    if (moves > 1) moving.push(height);
  }
  expect(moving).toEqual([]);
  await context.close();
});

// The narrow sidebar keeps Profile and settings in view, however short the window.
test("the narrow sidebar always shows profile and settings", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const { context, page } = await openDuoDemo(browser, { width: 951, height: 669 }, duoSpending);
  await page.goto("dashboard");
  const sidebar = page.locator(".app-sidebar");
  const profile = sidebar.locator('a[href$="/profile"]');
  await expect(profile).toBeVisible();
  for (const height of [669, 560, 480]) {
    await page.setViewportSize({ width: 951, height });
    const [bar, link] = await Promise.all([sidebar.boundingBox(), profile.boundingBox()]);
    expect(link.y + link.height).toBeLessThanOrEqual(bar.y + bar.height);
  }
  await page.setViewportSize({ width: 951, height: 669 });
  // On the iPhone Duo inner screen no section needs scrolling either.
  expect(await sidebar.locator("nav").evaluate((nav) => nav.scrollHeight - nav.clientHeight)).toBeLessThanOrEqual(1);
  await profile.click();
  await expect(page).toHaveURL(/\/profile$/);
  await context.close();
});

// iPhone Duo inner screen: every onboarding step is one screen, with nothing
// to scroll (the outer screen has its own test below).
for (const [name, viewport] of [
  ["inner screen in landscape", { width: 951, height: 669 }],
  ["inner screen in portrait", { width: 669, height: 951 }],
]) {
  test(`iPhone Duo ${name}: onboarding steps fit without scrolling`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: "it-IT" });
    const page = await context.newPage();
    await page.goto("welcome");
    for (let step = 0; step < 3; step += 1) {
      const primary = page.locator(".ob-primary");
      await expect(primary).toBeVisible();
      const overflow = await page.evaluate(() => {
        const stage = document.querySelector(".ob-stage");
        return {
          page: document.documentElement.scrollHeight - window.innerHeight,
          stage: stage.scrollHeight - stage.clientHeight,
        };
      });
      expect(overflow.page, `step ${step}`).toBeLessThanOrEqual(0);
      expect(overflow.stage, `step ${step}`).toBeLessThanOrEqual(1);
      const box = await primary.boundingBox();
      expect(box.y + box.height, `step ${step}`).toBeLessThanOrEqual(viewport.height);
      if (step < 2) await primary.click();
    }
    await context.close();
  });
}

// iPhone Duo: sign-in, sign-up and password recovery fit the screen without scrolling.
for (const [name, viewport, split] of [
  ["outer screen", { width: 466, height: 678 }, false],
  ["inner screen in landscape", { width: 951, height: 669 }, true],
  ["inner screen in portrait", { width: 669, height: 951 }, false],
]) {
  test(`iPhone Duo ${name}: auth pages fit without scrolling`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
    // With motion on, the card's entrance must not make the page scrollable while it plays.
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: "it-IT", reducedMotion: "no-preference" });
    const page = await context.newPage();
    for (const path of ["login", "register", "forgot-password"]) {
      await page.goto(path);
      const submit = page.locator("form button[type='submit']");
      await expect(submit).toBeVisible();
      // Measure at the first frame of the entrance, when the card sits lowest.
      const { scrollHeight, scrollWidth } = await page.evaluate(() => {
        const animations = document.getAnimations();
        animations.forEach((animation) => { animation.pause(); animation.currentTime = 0; });
        const overflow = {
          scrollHeight: document.documentElement.scrollHeight - window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth - window.innerWidth,
        };
        animations.forEach((animation) => animation.finish());
        return overflow;
      });
      expect(scrollHeight, path).toBeLessThanOrEqual(0);
      expect(scrollWidth, path).toBeLessThanOrEqual(0);
      const box = await submit.boundingBox();
      expect(box.y + box.height, path).toBeLessThanOrEqual(viewport.height);
    }
    // Two panels: the link to sign in sits in the brand panel beside the form.
    await page.goto("register");
    const switchLink = page.getByRole("link", { name: "Accedi ora" });
    await expect(switchLink).toBeVisible();
    const [linkBox, formBox] = await Promise.all([switchLink.boundingBox(), page.locator("form").boundingBox()]);
    expect(linkBox.x + linkBox.width <= formBox.x).toBe(split);
    if (split) {
      const [password, confirm] = await Promise.all([page.locator("#password").boundingBox(), page.locator("#confirm").boundingBox()]);
      expect(Math.abs(password.y - confirm.y)).toBeLessThan(2);
    }
    await context.close();
  });
}

test("iPhone Duo outer screen: transaction actions rise from the bottom and the delete prompt fits", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const viewport = { width: 466, height: 678 };
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: "it-IT" });
  const page = await context.newPage();
  await page.goto(".");
  await page.evaluate(() => {
    localStorage.setItem("ducat-demo-enabled", "true");
    localStorage.setItem("ducat-demo-transactions", JSON.stringify([{
      id: "duo-lunch", type: "expense", amountMinor: 1250, currency: "EUR", description: "Pranzo al sacco",
      category: "alimentazione", dateKey: new Date().toLocaleDateString("sv-SE"), isSample: false,
    }]));
  });
  await page.goto("transactions");
  await page.getByRole("button", { name: /Pranzo al sacco/ }).click();

  const sheet = page.getByRole("dialog", { name: "Pranzo al sacco" });
  await expect(sheet).toBeVisible();
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = await sheet.boundingBox();
  // Full width, resting on the bottom edge.
  expect(Math.abs(box.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.width - viewport.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThanOrEqual(1);

  await sheet.getByRole("button", { name: /^elimina$/i }).click();
  const prompt = page.getByRole("dialog", { name: /eliminare questo movimento/i });
  await expect(prompt).toBeVisible();
  await prompt.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const [card, cancel, confirm, close] = await Promise.all([
    prompt.boundingBox(),
    prompt.getByRole("button", { name: /^annulla$/i }).boundingBox(),
    prompt.getByRole("button", { name: /elimina definitivamente/i }).boundingBox(),
    prompt.getByRole("button", { name: /chiudi|close/i }).boundingBox(),
  ]);
  for (const part of [card, cancel, confirm, close]) {
    expect(part.x).toBeGreaterThanOrEqual(0);
    expect(part.x + part.width).toBeLessThanOrEqual(viewport.width);
    expect(part.y + part.height).toBeLessThanOrEqual(viewport.height);
  }
  // Cancel and delete share one row.
  expect(Math.abs(cancel.y - confirm.y)).toBeLessThan(2);
  await context.close();
});

// Old-demo transactions (converted to local data on start) dated today in local time (sv-SE gives YYYY-MM-DD): the app
// files transactions by local day, not UTC.
const openDuoDemo = async (browser, viewport, transactions) => {
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: "it-IT" });
  const page = await context.newPage();
  await page.goto(".");
  await page.evaluate((items) => {
    localStorage.setItem("ducat-demo-enabled", "true");
    localStorage.setItem("ducat-demo-transactions", JSON.stringify(items));
  }, transactions.map((item) => ({ currency: "EUR", dateKey: new Date().toLocaleDateString("sv-SE"), isSample: false, ...item })));
  return { context, page };
};

const duoSpending = [
  { id: "duo-salary", type: "income", amountMinor: 653400, description: "Stipendio", category: "stipendio" },
  { id: "duo-laptop", type: "expense", amountMinor: 1234567, description: "Portatile", category: "shopping" },
  { id: "duo-bills", type: "expense", amountMinor: 43810, description: "Bollette", category: "casa" },
];

test("iPhone Duo inner screen: the new transaction form fits in two columns", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const { context, page } = await openDuoDemo(browser, { width: 951, height: 669 }, duoSpending);
  await page.goto("dashboard");
  await page.getByRole("button", { name: "Nuovo movimento" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Nuovo movimento" });
  await expect(dialog).toBeVisible();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  // The window itself has focus, not its first button.
  await expect(dialog).toBeFocused();
  const [amount, description, repeat, box] = await Promise.all([
    dialog.getByRole("textbox", { name: /importo/i }).boundingBox(),
    dialog.getByRole("textbox", { name: "Descrizione" }).boundingBox(),
    dialog.getByText("Si ripete").boundingBox(),
    dialog.boundingBox(),
  ]);
  // Amount on the left, description on the right, side by side.
  expect(description.x).toBeGreaterThan(amount.x + amount.width);
  expect(Math.abs(description.y - amount.y)).toBeLessThan(120);
  // Repeat, the last section, is in view without scrolling.
  expect(repeat.y + repeat.height).toBeLessThanOrEqual(box.y + box.height);

  await dialog.locator("#transaction-amount").fill("12,50");
  await dialog.locator("#transaction-description").fill("Biglietto");
  await page.setViewportSize({ width: 951, height: 400 });
  await dialog.getByRole("radio", { name: "Trasporti" }).click();
  await page.setViewportSize({ width: 466, height: 678 });
  const trigger = dialog.getByRole("button", { name: "Categoria: Trasporti" });
  await trigger.click();
  const sheet = page.getByRole("dialog", { name: CATEGORY_SHEET });
  await expect(sheet.getByRole("button", { name: "Trasporti" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Trasporti" }).click();
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(dialog.locator("#transaction-amount")).toHaveValue("12.50");
  await expect(dialog.locator("#transaction-description")).toHaveValue("Biglietto");
  await context.close();
});

// Desktop windows, short or tall: the new transaction form uses the width of a
// wider dialog instead of scrolling. The detail panel beside the list keeps
// one column.
for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 1100 }]) {
  test(`desktop ${viewport.width}x${viewport.height}: the new transaction form fits in two columns`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
    const context = await browser.newContext({ viewport, locale: "it-IT" });
    const page = await context.newPage();
    await page.goto(".");
    await page.evaluate(() => {
      localStorage.setItem("ducat-demo-enabled", "true");
      localStorage.setItem("ducat-demo-transactions", JSON.stringify([{
        id: "desk-lunch", type: "expense", amountMinor: 1250, currency: "EUR", description: "Pranzo",
        category: "alimentazione", dateKey: new Date().toLocaleDateString("sv-SE"), isSample: false,
      }]));
    });
    await page.goto("dashboard");
    await page.getByRole("button", { name: "Nuovo movimento" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Nuovo movimento" });
    await expect(dialog).toBeVisible();
    await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const [amount, description, repeat] = await Promise.all([
      dialog.getByRole("textbox", { name: /importo/i }).boundingBox(),
      dialog.getByRole("textbox", { name: "Descrizione" }).boundingBox(),
      dialog.getByText("Si ripete").boundingBox(),
    ]);
    expect(description.x).toBeGreaterThan(amount.x + amount.width);
    const scroll = await dialog.locator("form > div").first().evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(scroll).toBeLessThanOrEqual(0);
    expect(repeat.y + repeat.height).toBeLessThanOrEqual(viewport.height);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.goto("transactions");
    await page.getByRole("button", { name: /Pranzo/ }).click();
    const panel = page.locator(".transaction-inspector");
    await expect(panel).toBeVisible();
    const [panelAmount, panelDescription] = await Promise.all([
      panel.getByRole("textbox", { name: /importo/i }).boundingBox(),
      panel.getByRole("textbox", { name: "Descrizione" }).boundingBox(),
    ]);
    expect(panelDescription.y).toBeGreaterThan(panelAmount.y + panelAmount.height);
    await context.close();
  });
}

test("iPhone Duo outer screen: one Export button offers both formats", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const { context, page } = await openDuoDemo(browser, { width: 466, height: 678 }, duoSpending);
  await page.goto("analytics");
  await expect(page.getByRole("heading", { name: "Analisi", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Esporta CSV" })).toBeHidden();
  await page.getByRole("button", { name: "Esporta", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Esporta" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Esporta PDF" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Esporta CSV" })).toBeVisible();
  await context.close();
});

test("iPhone Duo inner screen: the four insight figures share a row without overflowing", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const { context, page } = await openDuoDemo(browser, { width: 951, height: 669 }, duoSpending);
  await page.goto("analytics");
  const tiles = page.getByRole("region", { name: /indicatori del periodo/i }).locator(":scope > div");
  await expect(tiles).toHaveCount(4);
  const boxes = await tiles.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  expect(Math.max(...boxes) - Math.min(...boxes)).toBeLessThan(2);
  // Every figure in the row shares the same horizontal baseline even when a
  // label wraps onto two lines.
  const amountTops = await tiles.locator(".amount").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  expect(Math.max(...amountTops) - Math.min(...amountTops)).toBeLessThan(2);
  // Even "€12.345,67" stays on one line inside its tile.
  const overflow = await tiles.locator(".amount").evaluateAll((items) => items.map((item) => item.scrollWidth - item.clientWidth));
  expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
  await context.close();
});

// iPhone Duo onboarding. The outer screen keeps its status bar on the right, a
// safe area Chromium cannot report: the tests reserve it by hand.
const DUO_OUTER_STATUS_BAR = "html .ob { --ob-right: 85px; }";
// Measured with the real fonts: the fallback ones are narrower and hide an overflow.
const pageOverflow = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  return {
    y: document.documentElement.scrollHeight - window.innerHeight,
    x: document.documentElement.scrollWidth - window.innerWidth,
  };
});

test("iPhone Duo outer screen: every onboarding step fits without scrolling", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  for (const [locale, viewport, labels] of [
    ["it-IT", { width: 466, height: 678 }, ["Iniziamo", "Continua"]],
    ["en-US", { width: 453, height: 667 }, ["Let’s start", "Continue"]],
  ]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("welcome");
    // Match iOS default Dynamic Type (17px root) and the Duo outer screen's right status bar.
    await page.addStyleTag({ content: `${DUO_OUTER_STATUS_BAR} html { font-size: 17px; }` });
    const progress = page.getByRole("progressbar");
    for (let step = 1; step <= 3; step += 1) {
      await expect(progress).toHaveAttribute("aria-valuenow", String(step));
      expect(await pageOverflow(page), `${locale} step ${step} page`).toEqual({ x: 0, y: 0 });
      const stageOverflow = await page.evaluate(async () => {
        await document.fonts.ready;
        const stage = document.querySelector(".ob-stage");
        return stage ? stage.scrollHeight - stage.clientHeight : 0;
      });
      expect(stageOverflow, `${locale} step ${step} stage`).toBeLessThanOrEqual(1);
      if (step < 3) await page.getByRole("button", { name: labels[step - 1] }).click();
    }
    await context.close();
  }
});

test("iPhone Duo inner screen: the onboarding splits in even columns and the archive unlocks on a tap", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const context = await browser.newContext({ viewport: { width: 951, height: 669 }, isMobile: true, hasTouch: true, locale: "it-IT", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("welcome");
  for (let step = 1; step <= 3; step += 1) {
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(step));
    expect(await pageOverflow(page), `step ${step}`).toEqual({ x: 0, y: 0 });
    if (step === 1) {
      const [copy, hero] = await Promise.all([page.locator(".ob-copy").boundingBox(), page.locator(".ob-vis .ob-hero").boundingBox()]);
      expect(Math.abs(copy.width - hero.width)).toBeLessThan(2);
      expect(hero.x - copy.x - copy.width).toBeGreaterThanOrEqual(40);
    }
    if (step === 2) {
      await page.getByRole("button", { name: "Tieni premuto per cifrare" }).press("Enter");
      await expect(page.getByText("Archivio cifrato", { exact: true })).toBeVisible();
      await expect(page.getByText("Tocca per decifrare")).toBeVisible();
      await page.locator(".ob-vault").click();
      await expect(page.getByText("I tuoi movimenti", { exact: true })).toBeVisible();
    }
    if (step < 3) await page.getByRole("button", { name: step === 1 ? "Iniziamo" : "Continua" }).click();
  }
  await context.close();
});

for (const viewport of [{ width: 2000, height: 1000 }, { width: 1440, height: 900 }]) {
  test(`on a ${viewport.width}px window the onboarding is one centred composition that holds still between steps`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
    const context = await browser.newContext({ viewport, locale: "it-IT", reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("welcome");
    const tops = [];
    for (let step = 1; step <= 3; step += 1) {
      await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(step));
      await page.evaluate(() => document.fonts.ready);
      const [bar, copy, vis, primary] = await Promise.all([".ob-top", ".ob-copy", ".ob-vis", ".ob-primary"]
        .map((selector) => page.locator(selector).boundingBox()));
      tops.push(Math.round(bar.y));
      // Words and card sit side by side, the pair centred in the window.
      expect(vis.x - copy.x - copy.width).toBeLessThanOrEqual(8 * 16 + 1);
      expect(Math.abs(copy.x - (viewport.width - vis.x - vis.width))).toBeLessThanOrEqual(2);
      // The button follows the words instead of sinking to the window's bottom edge.
      expect(viewport.height - primary.y - primary.height).toBeGreaterThan(80);
      if (step < 3) await page.getByRole("button", { name: step === 1 ? "Iniziamo" : "Continua" }).click();
    }
    expect(new Set(tops).size, `bar positions ${tops.join(", ")}`).toBe(1);
    await context.close();
  });
}

test("landing page offers platform download links on web", { tag: "@desktop-only" }, async ({ page }) => {
  // The links are fixed redirects on our domain: the page must not ask GitHub.
  const githubApiCalls = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://api.github.com/")) githubApiCalls.push(request.url());
  });
  await page.goto(".");
  const section = page.locator("#download");
  await expect(section).toBeVisible();
  await expect(section.getByRole("link", { name: /scarica \.dmg|download \.dmg/i })).toHaveAttribute(
    "href",
    "https://ducatapp.com/download/macos"
  );
  await expect(section.getByRole("link", { name: /scarica \.exe|download \.exe/i })).toHaveAttribute(
    "href",
    "https://ducatapp.com/download/windows"
  );
  await expect(section.getByRole("link", { name: /testflight/i })).toHaveAttribute(
    "href",
    "https://testflight.apple.com/join/C3BV5sCa"
  );
  await expect(section.getByRole("link", { name: /github/i })).toHaveAttribute("href", /github\.com\/solomontaiwo\/ducat\/releases\/latest/);
  expect(githubApiCalls).toEqual([]);
});

test("numbers align horizontally and vertically across Overview and Insights", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const fiveCategories = [
    { id: "aln-inc", type: "income", amountMinor: 653400, description: "Stipendio", category: "stipendio" },
    { id: "aln-1", type: "expense", amountMinor: 63800, description: "Treno", category: "trasporti" },
    { id: "aln-2", type: "expense", amountMinor: 44000, description: "Volo", category: "viaggi" },
    { id: "aln-3", type: "expense", amountMinor: 43810, description: "Bollette", category: "casa" },
    { id: "aln-4", type: "expense", amountMinor: 19000, description: "Streaming", category: "abbonamenti" },
    { id: "aln-5", type: "expense", amountMinor: 45800, description: "Spesa", category: "cibo" },
  ];
  const { context, page } = await openDuoDemo(browser, { width: 951, height: 669 }, fiveCategories);
  await page.goto("dashboard");
  const heroValues = page.getByRole("region", { name: /riepilogo del mese/i }).locator("dl dd.amount");
  await expect(heroValues).toHaveCount(2);
  const heroBottoms = await heroValues.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().bottom));
  expect(Math.abs(heroBottoms[0] - heroBottoms[1])).toBeLessThan(2);

  // The category amounts in "Where your money goes" (including "Altre categorie",
  // which has no chevron) right-align vertically in the same column. On the
  // Duo's inner screen in landscape the card caps total rows at three (two
  // categories plus "Altre categorie"), so the overview fits the screen.
  const spendingAmounts = page.locator(".spending-card .spending-figures [data-amount='true']");
  await expect(spendingAmounts).toHaveCount(3);
  const spendingRights = await spendingAmounts.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
  expect(Math.max(...spendingRights) - Math.min(...spendingRights)).toBeLessThan(2);

  await context.close();
});

for (const viewport of [{ width: 360, height: 740 }, { width: 466, height: 678 }, { width: 951, height: 669 }]) {
  test(`the cash flow fits at ${viewport.width}px and becomes an image to save`, async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
    const { context, page } = await openDuoDemo(browser, viewport, duoSpending);
    await page.goto("analytics");
    const card = page.getByTestId("cash-flow");
    const nodes = card.locator(".cash-flow-node");
    await expect(nodes.first()).toBeVisible();
    const cardBox = await card.boundingBox();
    const boxes = await nodes.evaluateAll((els) => els.map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { left, right, top, bottom };
    }));
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(cardBox.x);
      expect(box.right).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    }
    // Labels of the same side never overlap.
    for (const [index, box] of boxes.entries()) {
      for (const other of boxes.slice(index + 1)) {
        if (Math.abs(box.left - other.left) < 1) expect(other.top).toBeGreaterThanOrEqual(box.bottom - 1);
      }
    }
    await nodes.last().click();
    await expect(card.getByRole("button", { name: "Vedi movimenti" })).toBeVisible();

    await card.getByRole("button", { name: "Condividi immagine" }).click();
    const sheet = page.getByRole("dialog", { name: "Condividi immagine" });
    await expect(sheet.getByRole("switch", { name: "Mostra gli importi" })).toHaveAttribute("aria-checked", "false");
    await sheet.getByRole("radio", { name: "Storia" }).click();
    const save = sheet.getByRole("button", { name: "Salva immagine" });
    await expect(save).toBeEnabled();
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    expect(download.suggestedFilename()).toMatch(/^ducat-.*\.png$/);
    await context.close();
  });
}

test("iPhone Duo portrait uses flat single-row headers and unified Plan tab", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Sets its own viewport: one project is enough");
  const { context, page } = await openDuoDemo(browser, { width: 669, height: 951 }, duoSpending);

  // Insights keeps flat full-width single-row header with both export buttons.
  await page.goto("analytics");
  const analyticsHeader = page.locator(".mobile-glass-header:visible").first();
  await expect(analyticsHeader).toBeVisible();
  await expect(analyticsHeader).toHaveCSS("border-radius", "0px");
  await expect(page.getByRole("button", { name: "Esporta CSV" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Esporta PDF" })).toBeVisible();
  const analyticsBox = await analyticsHeader.boundingBox();
  expect(analyticsBox.height).toBeLessThanOrEqual(52);

  // Transactions keeps a clean single-row header and pairs the month switcher with the totals card.
  await page.goto("transactions");
  const txHeader = page.locator(".mobile-glass-header:visible").first();
  await expect(txHeader).toBeVisible();
  const txHeaderBox = await txHeader.boundingBox();
  expect(txHeaderBox.height).toBeLessThanOrEqual(52);
  await expect(page.locator(".transaction-period-bar .transactions-month-switcher")).toBeVisible();

  // Unified Plan tab switches cleanly between Recurring and Monthly budgets with dirty-only Save pill.
  await page.goto("plan");
  await expect(page.getByRole("heading", { level: 1, name: "Pianifica" })).toBeVisible();
  const budgetsTab = page.getByRole("tab", { name: "Budget", exact: true });
  await budgetsTab.click();
  await expect(budgetsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("budget-actions")).toHaveCount(0);
  // The Budgets section stays mounted (hidden) for instant switching: fill the field on screen.
  await page.getByLabel(/budget mensile per spesa$/i).locator("visible=true").fill("40");
  await expect(page.getByTestId("budget-actions")).toBeVisible();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByTestId("budget-actions")).toHaveCount(0);
  await context.close();
});

test("main tabs stay as they were left and switch without skeletons", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Uses the mobile tab bar");
  await page.goto(".");
  await page.evaluate(() => {
    const today = new Date();
    const items = Array.from({ length: 10 }, (_, index) => {
      const day = new Date(today.getFullYear(), today.getMonth(), Math.max(1, today.getDate() - index));
      const dateKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      return { id: `keep-${index}`, type: index % 4 ? "expense" : "income", amountMinor: 1000 + index, currency: "EUR", description: `Movimento ${index}`, category: index % 4 ? "altro" : "stipendio", dateKey, isSample: false };
    });
    localStorage.setItem("ducat-demo-enabled", "true");
    localStorage.setItem("ducat-demo-transactions", JSON.stringify(items));
  });
  await page.goto("dashboard");
  const tabBar = page.getByRole("navigation", { name: /navigazione principale|main navigation/i });
  await tabBar.getByRole("button", { name: /^(movimenti|transactions)/i }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await page.getByRole("button", { name: /^(uscite|expenses)$/i }).click();
  // Stay clear of the bottom: the list settles a few pixels shorter after it loads.
  const target = await page.evaluate(() => Math.max(0, Math.min(300, document.documentElement.scrollHeight - window.innerHeight - 40)));
  await page.evaluate((y) => window.scrollTo(0, y), target);
  await page.waitForFunction((y) => Math.abs(window.scrollY - y) < 2, target);
  const scrolled = await page.evaluate(() => window.scrollY);

  await tabBar.getByRole("button", { name: /^(panoramica|overview)/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await tabBar.getByRole("button", { name: /^(movimenti|transactions)/i }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  // Same filter and same position, with no loading placeholders.
  await expect(page.getByRole("button", { name: /^(uscite|expenses)$/i })).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs(await page.evaluate(() => window.scrollY) - scrolled)).toBeLessThan(4);
  await expect(page.locator(".skeleton:visible")).toHaveCount(0);

  // Insights was warmed up in the background: it opens without a skeleton.
  await page.waitForFunction(() => document.querySelector('[data-tab-page="/analytics"]') !== null);
  await tabBar.getByRole("button", { name: /^(analisi|insights)/i }).click();
  await expect(page).toHaveURL(/\/analytics$/);
  await expect(page.getByRole("heading", { level: 1, name: /analisi|insights/i })).toBeVisible();
  await expect(page.locator(".skeleton:visible")).toHaveCount(0);
});

test("a horizontal swipe does not change page on mobile", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Touch gesture regression");
  await page.goto(".");
  await startLocalMode(page, "transactions");
  await page.locator("main h1:visible").evaluate((element) => {
    const touch = (x) => new Touch({ identifier: 1, target: element, clientX: x, clientY: 200 });
    element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(320)], changedTouches: [touch(320)] }));
    element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [touch(40)] }));
  });
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/transactions$/);
});

const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const goTo = (page, path) => page.evaluate((target) => {
  window.history.pushState({}, "", `/${target}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}, path);

test("suggests the category and turns a movement into a recurring one", async ({ page }) => {
  await page.goto(".");
  await startLocalMode(page);
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("13,99");
  await dialog.locator("#transaction-description").fill("Netflix");
  // The suggested category is simply selected, with no separate hint.
  await expect(dialog.getByTestId("category-suggestion")).toHaveCount(0);
  const categoryTrigger = dialog.getByRole("button", { name: CATEGORY_BUTTON });
  if (await categoryTrigger.isVisible()) {
    await expect(categoryTrigger).toHaveAccessibleName("Categoria: Abbonamenti");
  } else {
    await expect(dialog.getByRole("radio", { name: /^abbonamenti$/i })).toHaveAttribute("aria-checked", "true");
  }
  await dialog.getByRole("radio", { name: /altra data/i }).click();
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  await dialog.locator("#transaction-date").fill(iso(weekAgo));
  await dialog.getByRole("switch").click();
  await dialog.getByRole("radio", { name: /^settimana$/i }).click();
  // A new rule defaults to automatic, with "ask me first" available right away.
  await expect(dialog.getByRole("radio", { name: /registra da solo/i })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByRole("radio", { name: /chiedimi prima/i })).toBeVisible();
  await dialog.getByRole("button", { name: /13,99/ }).click();
  await expect(dialog).toBeHidden();

  await goTo(page, "transactions");
  await page.getByRole("searchbox").fill("netf");
  await expect(page.getByRole("button", { name: /Netflix/ }).first()).toBeVisible();

  await goTo(page, "recurring");
  await expect(page.getByRole("heading", { level: 1, name: /ricorrenti/i })).toBeVisible();
  await page.getByRole("button", { name: /Netflix.*ogni settimana/i }).click();
  const rule = page.getByRole("dialog");
  await rule.getByRole("button", { name: /chiedimi prima di registrarlo/i }).click();
  await page.getByRole("button", { name: /Netflix.*ogni settimana/i }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /^registra da solo$/i })).toBeVisible();
});

test("budgets appear on the overview only once set", async ({ page, isMobile }) => {
  await page.goto(".");
  await startLocalMode(page, "transactions");
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("50,00");
  await dialog.locator("#transaction-description").fill("Spesa settimanale");
  await (await transactionCategory(page, dialog, /spesa/i)).click();
  await dialog.getByRole("button", { name: /50,00/ }).click();
  await expect(dialog).toBeHidden();
  await goTo(page, "dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const spending = page.getByRole("region", { name: /dove vanno i soldi/i });
  await expect(spending).toBeVisible();
  await expect(spending.getByTestId("budget-row")).toHaveCount(0);
  await goTo(page, "budgets");
  // Read-only state hides the floating save pill until an edit is made.
  await expect(page.getByTestId("budget-actions")).toHaveCount(0);
  await page.getByLabel(/budget mensile per spesa$/i).fill("40");
  if (isMobile) {
    const actions = page.getByTestId("budget-actions");
    await expect(actions).toBeVisible();
    await expect(actions).toHaveCSS("bottom", "88px");
    await actions.evaluate((element) => element.closest("main").parentElement.style.setProperty("--mobile-nav-height", "0px"));
    await expect(actions).toHaveCSS("bottom", "12px");
    await actions.evaluate((element) => element.closest("main").parentElement.style.setProperty("--mobile-nav-height", "76px"));
  }
  await page.getByRole("button", { name: /salva budget/i }).click();
  await expect(page).toHaveURL(/dashboard$/);
  // Budgets live in the spending card, against their category.
  const card = page.getByRole("region", { name: /dove vanno i soldi/i });
  await expect(card.getByTestId("budget-row")).toHaveAttribute("data-status", "over");
  await expect(card.getByRole("link", { name: /modifica limiti/i })).toBeVisible();
});

test("mobile header keeps the profile shortcut clear of other controls", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Mobile header");
  await page.goto(".");
  await startLocalMode(page, "transactions");
  const nav = page.getByRole("navigation", { name: /navigazione principale/i });
  // Overview, movements, insights, plan and the "new movement" button.
  await expect(nav.getByRole("button")).toHaveCount(5);
  for (const path of ["dashboard", "transactions", "analytics"]) {
    await goTo(page, path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const shortcut = page.locator('[data-testid="header-profile"]:visible');
    await expect(shortcut).toBeVisible();
    const box = await shortcut.boundingBox();
    const overlaps = await page.evaluate(({ x, y, width, height }) => [...document.querySelectorAll("main header *")]
      .filter((element) => !element.closest("a") && element.children.length === 0 && element.getBoundingClientRect().width > 0)
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.left < x + width && rect.right > x && rect.top < y + height && rect.bottom > y;
      }).length, box);
    expect(overlaps, `${path} header overlaps the profile shortcut`).toBe(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  }
});

test("a payday month start moves the overview period", { tag: "@desktop-only" }, async ({ page }) => {
  await page.goto(".");
  // Kept by the old demo: carried into the local data when it starts.
  await page.evaluate(() => localStorage.setItem("ducat-demo-preferences", JSON.stringify({ monthStartDay: 27 })));
  await startLocalMode(page);
  await expect(page.getByTestId("cycle-range")).toHaveText(/27 \w+ – 26 \w+/);
});

test("local data stays after a reload and leaves the device from the profile", async ({ page }) => {
  await page.goto(".");
  await startLocalMode(page);
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("8,40");
  await dialog.locator("#transaction-description").fill("Colazione al bar");
  await dialog.getByRole("button", { name: /8,40/ }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("button", { name: /Colazione al bar/ }).first()).toBeVisible();
  expect(Object.values((await readLocalData(page)).transactions).map((item) => item.description)).toContain("Colazione al bar");

  await goTo(page, "profile");
  await expect(page.getByText("Su questo dispositivo", { exact: true }).first()).toBeVisible();
  await page.getByTestId("row-delete-local").click();
  await page.getByTestId("confirm-delete-local").click();
  await expect(page).not.toHaveURL(/\/(dashboard|profile)$/);
  await expect.poll(() => readLocalData(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("ducat-local-mode"))).toBeNull();
  await page.goto("dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("a code encrypts the local data and is asked for after a reload", async ({ page }) => {
  await page.goto(".");
  // The landing explains the local mode and the way to an account.
  const localSection = page.getByTestId("landing-local");
  await expect(localSection.getByRole("heading", { name: /senza account/i }).first()).toBeVisible();
  await expect(localSection.getByText(/movimenti, ricorrenze, budget e preferenze/i)).toBeVisible();
  await startLocalMode(page, "profile");

  await page.getByTestId("row-local-passcode").click();
  await page.getByLabel("Nuovo codice").fill("barca-arancione");
  await page.getByLabel("Ripeti il codice").fill("barca-arancione");
  await page.getByTestId("local-passcode-submit").click();
  await expect(page.getByTestId("row-local-passcode")).toContainText(/attivo/i, { timeout: 15_000 });
  const stored = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("ducat-local", 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const read = request.result.transaction("data").objectStore("data").get("snapshot");
      read.onsuccess = () => { request.result.close(); resolve(JSON.stringify(read.result)); };
      read.onerror = () => reject(read.error);
    };
  }));
  expect(stored).toContain("ducat-local-sealed");
  expect(stored).not.toContain("Stipendio");

  await page.reload();
  const unlock = page.getByTestId("local-unlock");
  await expect(unlock).toBeVisible();
  await page.getByTestId("local-unlock-input").fill("codice-sbagliato");
  await page.getByRole("button", { name: "Sblocca" }).click();
  await expect(unlock.getByRole("alert")).toHaveText("Codice errato.", { timeout: 15_000 });
  await page.getByTestId("local-unlock-input").fill("barca-arancione");
  await page.getByRole("button", { name: "Sblocca" }).click();
  await expect(unlock).toBeHidden({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByTestId("row-local-passcode")).toContainText(/attivo/i);
});

test("old demo data becomes local data and survives a reload", { tag: "@desktop-only" }, async ({ page }) => {
  await page.goto(".");
  await page.evaluate(() => {
    localStorage.setItem("ducat-demo-enabled", "true");
    localStorage.setItem("ducat-demo-transactions", JSON.stringify([{
      id: "saved-restart", type: "expense", amountMinor: 1250, currency: "EUR", description: "Movimento conservato",
      category: "altro", dateKey: "2026-01-01", isSample: false,
    }]));
  });
  await page.goto("transactions");
  await page.getByRole("searchbox").fill("Movimento conservato");
  await expect(page.getByRole("button", { name: /Movimento conservato/ })).toBeVisible();
  expect(Object.keys((await readLocalData(page)).transactions)).toEqual(["local_saved-restart"]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("ducat-demo-")))).toEqual([]);
  await page.reload();
  await page.getByRole("searchbox").fill("Movimento conservato");
  await expect(page.getByRole("button", { name: /Movimento conservato/ })).toBeVisible();
});

test("inline amount calculator, privacy mode toggle and category drill-down work without an account", async ({ page }) => {
  await page.goto(".");
  await startLocalMode(page, "transactions");

  // 1. Inline calculator in TransactionForm
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("12,50+4,80");
  await expect(dialog.getByTestId("amount-calc-result")).toContainText(/17,30|17\.30/);
  await (await transactionCategory(page, dialog, /^(transportation|trasporti)$/i)).click();
  await dialog.locator("#transaction-description").fill("Taxi condiviso");
  await dialog.getByRole("button", { name: /17,30|17\.30/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /Taxi condiviso/ })).toContainText(/17,30|17\.30/);

  // 2. Privacy mode toggle masks amounts on the root element
  await goTo(page, "dashboard");
  const privacyToggle = page.getByRole("button", { name: /nascondi importi|hide amounts/i });
  await privacyToggle.click();
  await expect(page.locator("html")).toHaveClass(/privacy-masked/);
  await page.getByRole("button", { name: /mostra importi|show amounts/i }).click();
  await expect(page.locator("html")).not.toHaveClass(/privacy-masked/);

  // 3. Category drill-down from "Where money goes" pre-filters Transactions
  const spendingSection = page.getByRole("region", { name: /dove vanno i soldi|where your money goes/i });
  await spendingSection.getByRole("link", { name: /trasporti|transportation/i }).click();
  await expect(page).toHaveURL(/\/transactions\?.*category=trasporti/);
  await expect(page.getByRole("button", { name: /Taxi condiviso/ })).toBeVisible();
});

test("quick-add deep link, sorting, bulk recategorization, annual recap and shortcuts work", async ({ page, isMobile }) => {
  await page.goto(".");
  await startLocalMode(page, "transactions");

  // 1. Quick-add URL prefill (used by iOS Quick Actions & Shortcuts)
  await page.evaluate(() => {
    window.history.pushState({}, "", "/dashboard?quickAdd=1&type=expense&amount=45&description=Cena%20amici");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await expect(modal.locator("#transaction-amount")).toHaveValue("45");
  await expect(modal.locator("#transaction-description")).toHaveValue("Cena amici");
  await modal.getByRole("button", { name: /45,00|45\.00/ }).click();
  await expect(modal).toBeHidden();

  // 2. Sorting by amount and bulk recategorization in Transactions
  await goTo(page, "transactions");
  await page.getByLabel(/^(ordina|sort)$/i).selectOption("amount-desc");
  await page.getByTestId("toggle-bulk-select").click();
  await expect(page.getByTestId("bulk-action-bar")).toBeVisible();
  await page.getByRole("button", { name: /Cena amici/ }).click();
  await expect(page.getByTestId("bulk-action-bar")).toContainText(/1/);
  await page.getByLabel(/cambia categoria|change category/i).selectOption("viaggi");
  await expect(page.getByTestId("bulk-action-bar")).toBeHidden();

  // 3. Annual recap in Analytics
  await goTo(page, "analytics");
  await page.getByRole("radio", { name: /^(anno|year)$/i }).click();
  await expect(page.getByTestId("annual-summary")).toBeVisible();

  // 4. Desktop keyboard shortcuts (`?` opens shortcuts dialog, `P` toggles privacy)
  if (!isMobile) {
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("radio", { name: /^(mese|month)$/i }).click();
    const yTicks = page.locator(".analytics-trend .chart-y-axis text");
    await expect(yTicks.first()).toContainText("€");
    await page.keyboard.press("p");
    await expect(page.locator("html")).toHaveClass(/privacy-masked/);
    // The chart's scale is masked too, not only the amounts.
    await expect(yTicks.first()).toHaveText("•••");
    await expect(page.locator(".analytics-trend .chart-y-axis")).not.toContainText("€");
    await page.keyboard.press("p");
    await expect(page.locator("html")).not.toHaveClass(/privacy-masked/);
    await expect(yTicks.first()).toContainText("€");
  }
});

test("the movement list has one view at every width, with the detail panel beside it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Controls its own window size");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(".");
  await startLocalMode(page, "transactions");
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#transaction-amount").fill("25,00");
  await dialog.locator("#transaction-description").fill("Pranzo");
  await dialog.getByRole("button", { name: /25,00/ }).click();
  await expect(dialog).toBeHidden();
  // No view switch and no table: the grouped cards, with their amounts.
  await expect(page.getByRole("button", { name: /vista tabella/i })).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  const firstRow = page.getByRole("main").getByRole("button", { name: /€/ }).first();
  await firstRow.click();
  const editor = page.getByRole("complementary", { name: /modifica movimento/i });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: /chiudi/i }).click();
  await expect(editor).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("transaction modal opens centered on desktop and animates open and close", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(".");
  await startLocalMode(page, "transactions");
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();

  const viewport = page.viewportSize();
  const isPhone = viewport.width < 640;
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const openAnimation = await dialog.evaluate((el) => getComputedStyle(el).animationName);
  expect(openAnimation).toBe(isPhone ? "dialog-full-sheet-in" : "dialog-pop-in");

  // Wait for the opening animation to settle, then check placement.
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  if (isPhone) {
    expect(Math.abs(box.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.width - viewport.width)).toBeLessThanOrEqual(2);
    const overlay = page.locator(".dialog-overlay-full-sheet");
    const colors = await Promise.all([dialog, overlay].map((element) => element.evaluate((el) => getComputedStyle(el).backgroundColor)));
    expect(colors[0]).toBe(colors[1]);
    expect(colors[0]).not.toMatch(/^rgba\(/);
    await page.locator("html").evaluate((el) => el.classList.add("dark"));
    const darkColors = await Promise.all([dialog, overlay].map((element) => element.evaluate((el) => getComputedStyle(el).backgroundColor)));
    expect(darkColors[0]).toBe(darkColors[1]);
    expect(darkColors[0]).not.toMatch(/^rgba\(/);
  } else {
    expect(Math.abs((box.x + box.width / 2) - viewport.width / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs((box.y + box.height / 2) - viewport.height / 2)).toBeLessThanOrEqual(2);
  }

  // Trigger close and verify the closing animation runs before unmounting.
  const closeAnimationPromise = dialog.evaluate((el) => new Promise((resolve) => {
    const check = () => {
      if (el.getAttribute("data-state") === "closed") {
        resolve(getComputedStyle(el).animationName);
        return true;
      }
      return false;
    };
    if (check()) return;
    const observer = new MutationObserver(() => {
      if (check()) observer.disconnect();
    });
    observer.observe(el, { attributes: true, attributeFilter: ["data-state"] });
  }));
  await page.keyboard.press("Escape");
  expect(await closeAnimationPromise).toBe(isPhone ? "dialog-full-sheet-out" : "dialog-pop-out");
  if (isPhone) {
    const overlay = page.locator(".dialog-overlay-full-sheet");
    await expect(overlay).toHaveAttribute("data-state", "closed");
    expect(await overlay.evaluate((el) => getComputedStyle(el).animationDelay)).toBe("0.04s");
  }
  await expect(dialog).toBeHidden();
});

test("advanced filters, future scheduled transactions and safe bulk delete with undo work", async ({ page }) => {
  await page.goto(".");
  await startLocalMode(page, "transactions");

  // 1. Add a future/scheduled expense and verify its badge.
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^uscita$/i }).click();
  await dialog.locator("#transaction-amount").fill("89,00");
  await dialog.locator("#transaction-description").fill("Bolletta futura");
  await dialog.getByRole("radio", { name: /altra data|other date/i }).click();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  await dialog.locator("#transaction-date").fill(iso(tomorrow));
  await dialog.getByRole("button", { name: /89,00|89\.00/ }).click();
  await expect(dialog).toBeHidden();

  // Switch to all-time so tomorrow's movement is visible even on the last day of the month.
  await page.getByRole("button", { name: /tutto lo storico|all time/i }).click();
  const scheduledRow = page.getByRole("button", { name: /Bolletta futura/ });
  await expect(scheduledRow).toBeVisible();
  await expect(scheduledRow).toContainText(/programmato|scheduled/i);

  // 2. Advanced filter by minimum amount narrows to the 89€ expense (plus 2500€ salary).
  await page.getByTestId("toggle-advanced-filters").click();
  const panel = page.getByTestId("advanced-filters-panel");
  await expect(panel).toBeVisible();
  await panel.getByLabel(/min €/i).fill("80");
  await panel.getByLabel(/max €/i).fill("100");
  await expect(page.getByRole("button", { name: /Bolletta futura/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Benzina|Fuel/ })).toHaveCount(0);
  // The reset chip counts the active filters ("Azzera 2 filtri").
  await page.getByTestId("reset-filters").click();

  // 3. Bulk delete asks for confirmation and supports Undo.
  await page.getByTestId("toggle-bulk-select").click();
  await page.getByRole("button", { name: /Bolletta futura/ }).click();
  await page.getByTestId("bulk-action-bar").getByRole("button", { name: /^(elimina|delete)$/i }).click();
  const confirm = page.getByRole("dialog", { name: /eliminare 1|delete 1/i });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: /elimina definitivamente|delete permanently/i }).click();
  await expect(page.getByRole("button", { name: /Bolletta futura/ })).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: /^(annulla|undo)$/i }).click();
  await expect(page.getByRole("button", { name: /Bolletta futura/ })).toHaveCount(1);
});

test("a future expense is included in the forecast but not the current balance", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 12, 12));
  await page.goto(".");
  await startLocalMode(page, "transactions");
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const incomeDialog = page.getByRole("dialog");
  await incomeDialog.getByRole("radio", { name: /^entrata$/i }).click();
  await incomeDialog.locator("#transaction-amount").fill("2500,00");
  await incomeDialog.locator("#transaction-description").fill("Stipendio");
  await incomeDialog.getByRole("button", { name: /2\.500,00/ }).click();
  await expect(incomeDialog).toBeHidden();
  await goTo(page, "dashboard");
  const summary = page.getByRole("region", { name: /riepilogo/i });
  await expect(summary).toContainText("2.500,00");
  await page.getByRole("button", { name: ADD_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^uscita$/i }).click();
  await dialog.locator("#transaction-amount").fill("89,00");
  await dialog.locator("#transaction-description").fill("Bolletta futura");
  await dialog.getByRole("radio", { name: /altra data/i }).click();
  await dialog.locator("#transaction-date").fill("2026-11-20");
  await dialog.getByRole("button", { name: /89,00/ }).click();
  await expect(dialog).toBeHidden();
  await goTo(page, "dashboard");
  await expect(summary).toContainText("2.500,00");
  // The overview shows the forecast total; its detail opens in Analytics, on this month.
  await summary.getByRole("link", { name: /proiezione fine mese/i }).click();
  await expect(page).toHaveURL(/\/analytics\?period=month$/);
  const forecast = page.getByTestId("month-projection-detail");
  await expect(forecast).toContainText("Uscite programmate");
  await expect(forecast).toContainText("−89,00");
  await expect(page.getByRole("radio", { name: /^mese$/i })).toHaveAttribute("aria-checked", "true");
});

test("landing header stays single-line and accessible across mobile, landscape, and desktop widths", { tag: "@desktop-only" }, async ({ browser }) => {
  for (const viewport of [
    { width: 390, height: 844, inlineNav: false },
    { width: 850, height: 600, inlineNav: false },
    { width: 951, height: 669, inlineNav: false },
    { width: 1024, height: 768, inlineNav: true },
    { width: 1280, height: 800, inlineNav: true },
  ]) {
    const context = await browser.newContext({ viewport, locale: "en-US" });
    const page = await context.newPage();
    await page.goto(".");

    const header = page.locator("header");
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    expect(headerBox.height, `${viewport.width}x${viewport.height} header height`).toBeLessThanOrEqual(66);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${viewport.width}x${viewport.height} horizontal overflow`).toBeLessThanOrEqual(0);

    const brand = header.locator("> span").first();
    const brandBox = await brand.boundingBox();

    if (viewport.inlineNav) {
      const nav = header.locator("nav");
      await expect(nav).toBeVisible();
      const navBox = await nav.boundingBox();
      expect(navBox.x - (brandBox.x + brandBox.width), `${viewport.width} brand-nav gap`).toBeGreaterThanOrEqual(12);
      const itemHeights = await nav.locator("button").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      for (const height of itemHeights) {
        expect(height, `${viewport.width} single-line nav button`).toBeLessThanOrEqual(28);
      }
    } else {
      const menuButton = header.getByRole("button", { name: /^menu$/i });
      await expect(menuButton).toBeVisible();
      await expect(header.locator("nav")).toBeHidden();
      await menuButton.click();
      const mobileNav = page.locator("#landing-mobile-nav");
      await expect(mobileNav).toBeVisible();
      await expect(mobileNav.getByRole("button", { name: /^compare$/i })).toBeVisible();
      await mobileNav.getByRole("button", { name: /^security$/i }).click();
      await expect(mobileNav).toBeHidden();
    }

    await context.close();
  }
});
