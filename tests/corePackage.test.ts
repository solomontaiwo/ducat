// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  catchUpRecurring,
  createVaultKeys,
  cycleMonth,
  cycleRange,
  decodeLedgerBackup,
  DEFAULT_PREFERENCES,
  encodeLedgerBackup,
  exportCsv,
  filterMovements,
  LocalProtection,
  newRecoveryCode,
  openVaultPasskey,
  PairingSession,
  parseAmountExpression,
  parseAmountMinor,
  parseReceiptLines,
  PORTABLE_LOCAL_SEAL_FORMAT,
  prepareCsvImport,
  projectMonthEnd,
  unwrapVaultKey,
  VaultCrypto,
  type Ledger,
} from "../packages/core/src/index.js";
import * as legacyVaultCrypto from "../src/utils/vaultCrypto.js";
import * as legacyLocalSeal from "../src/utils/localSeal.js";

describe("@ducat/core money and planning", () => {
  it("parses amounts and expressions identically across currencies", () => {
    expect(parseAmountMinor("12.34", "EUR")).toBe(1234);
    expect(parseAmountMinor("1.234,56 €", "EUR")).toBe(123456);
    expect(parseAmountMinor("1,234.56", "USD")).toBe(123456);
    expect(parseAmountMinor("500", "JPY")).toBe(50000);
    expect(parseAmountMinor("500.5", "JPY")).toBeNull();
    expect(parseAmountExpression("10 + 5.50 * 2", "EUR")).toBe(2100);
    expect(parseAmountExpression("(100 - 25) / 3", "EUR")).toBe(2500);
    expect(parseAmountExpression("12,50 × 2 − 5", "EUR")).toBe(2000);
  });

  it("handles payday cycles, recurring catch-up, filtering, and projections", () => {
    expect(cycleMonth("2026-03-25", 25)).toEqual({ year: 2026, month: 4 });
    expect(cycleRange({ year: 2026, month: 4 }, 25)).toEqual({ start: "2026-03-25", end: "2026-04-24" });

    const ledger: Ledger = {
      currency: "EUR",
      movements: [],
      recurring: [
        {
          id: "11111111-2222-3333-4444-555555555555",
          type: "expense",
          amountMinor: 1500,
          description: "Streaming",
          category: "abbonamenti",
          currency: "EUR",
          anchorDateKey: "2026-01-01",
          frequency: "monthly",
          mode: "auto",
          nextIndex: 0,
          paused: false,
        },
      ],
      budgets: {},
      preferences: { ...DEFAULT_PREFERENCES },
      owner: "local",
    };

    const caught = catchUpRecurring(ledger, "2026-03-10");
    expect(caught.movements).toHaveLength(3);
    expect(caught.recurring[0].nextIndex).toBe(3);

    const filtered = filterMovements(caught.movements, "stream", { type: "expense" });
    expect(filtered).toHaveLength(3);

    const proj = projectMonthEnd(caught, { start: "2026-04-01", end: "2026-04-30" }, "2026-04-10");
    expect(proj).not.toBeNull();
  });
});

describe("@ducat/core cryptographic interoperability with existing web vault & local seal", () => {
  const uid = "11111111-2222-3333-4444-555555555555";

  it("interoperates bidirectionally with src/utils/vaultCrypto.js for recovery wrap, records, passkeys, and ECDH pairing", async () => {
    const recovery = newRecoveryCode();
    const secret = globalThis.crypto.getRandomValues(new Uint8Array(32));

    // Wrap in @ducat/core -> unwrap in legacy JS vaultCrypto
    const keys = await createVaultKeys(uid, recovery, secret);
    const unwrappedLegacy = await legacyVaultCrypto.unwrapVaultKey(uid, keys, recovery, true);
    expect(Array.from(unwrappedLegacy)).toEqual(Array.from(secret));

    // Seal in @ducat/core -> open in legacy JS vaultCrypto
    const coreVault = await VaultCrypto.create(uid, secret);
    const legacyVault = await legacyVaultCrypto.vaultCrypto(uid, secret);
    try {
      const coreCipher = await coreVault.seal({ hello: "ducat", amount: 42 }, "record", "rec-1");
      const openedByLegacy = await legacyVault.open(coreCipher, "record", "rec-1");
      expect(openedByLegacy).toEqual({ hello: "ducat", amount: 42 });

      const legacyCipher = await legacyVault.seal({ from: "web" }, "record", "rec-2");
      const openedByCore = await coreVault.open(legacyCipher, "record", "rec-2");
      expect(openedByCore).toEqual({ from: "web" });

      // Passkey PRF wrap/unwrap
      const prf = globalThis.crypto.getRandomValues(new Uint8Array(32));
      const wrappedByLegacy = await legacyVaultCrypto.wrapWithPasskey(uid, "cred-1", prf, secret);
      const openedPasskey = await openVaultPasskey(uid, "cred-1", prf, wrappedByLegacy);
      expect(Array.from(openedPasskey)).toEqual(Array.from(secret));

      // Cross-library ECDH Device Pairing (@ducat/core receiver <-> legacy JS sender & vice-versa)
      const receiver = await PairingSession.create();
      const { sender, ciphertext } = await legacyVaultCrypto.encryptVaultPairing(uid, receiver.id, receiver.publicKey, secret);
      const keyCheck = await legacyVault.id("pairing-key", uid);
      const pairedSecret = await receiver.open(uid, sender, ciphertext, keyCheck);
      expect(Array.from(pairedSecret)).toEqual(Array.from(secret));

      const legacyReq = await legacyVaultCrypto.createVaultPairing();
      const coreApproved = await coreVault.approvePairing(legacyReq.id, legacyReq.publicKey);
      const openedLegacyPair = await legacyVaultCrypto.openApprovedVaultPairing(
        uid,
        legacyReq,
        { sender_public: coreApproved.senderPublicKey, ciphertext: coreApproved.ciphertext },
        keyCheck,
      );
      expect(Array.from(openedLegacyPair)).toEqual(Array.from(secret));
    } finally {
      coreVault.close();
    }
  });

  it("interoperates bidirectionally with src/utils/localSeal.js for portable encrypted backups", async () => {
    const passcode = "ducat-monorepo-2026";
    const ledger: Ledger = {
      currency: "EUR",
      movements: [
        {
          id: "local_1",
          type: "expense",
          amountMinor: 4250,
          description: "Groceries",
          dateKey: "2026-05-01",
          category: "supermercato",
          currency: "EUR",
        },
      ],
      recurring: [],
      budgets: { supermercato: 30000 },
      preferences: { ...DEFAULT_PREFERENCES },
      owner: "local",
    };

    const prot = await LocalProtection.create(passcode);
    const sealedByCore = await prot.sealPortableBackup(encodeLedgerBackup(ledger));
    expect(sealedByCore.format).toBe(PORTABLE_LOCAL_SEAL_FORMAT);

    // Open in legacy localSeal.js
    const openedLegacy = await legacyLocalSeal.openSealedBackup(sealedByCore, { passcode });
    const decoded = decodeLedgerBackup(openedLegacy, "local");
    expect(decoded.movements[0].amountMinor).toBe(4250);
    expect(decoded.budgets.supermercato).toBe(30000);
    prot.close();
  });
});

describe("@ducat/core CSV & receipt parsing", () => {
  it("exports formula-safe CSV and re-imports cleanly with deduplication", () => {
    const csv = exportCsv(
      ["Date", "Type", "Description", "Category", "Amount"],
      [
        {
          id: "local_1",
          type: "expense",
          amountMinor: 1990,
          description: "=Coffee & Cake",
          dateKey: "2026-04-15",
          category: "alimentazione",
          currency: "EUR",
        },
      ],
    );
    expect(csv).toContain("'=Coffee & Cake");
    const first = prepareCsvImport(csv, "EUR", [], "local");
    expect(first.movements).toHaveLength(1);
    expect(first.movements[0].description).toBe("=Coffee & Cake");

    const second = prepareCsvImport(csv, "EUR", first.movements, "local");
    expect(second.movements).toHaveLength(0);
    expect(second.duplicates).toBe(1);
  });

  it("extracts merchant, date, and total from multi-language receipts", () => {
    const fields = parseReceiptLines(
      ["ESSELUNGA SPA", "VIA ROMA 10", "15/04/2026", "SUBTOTALE 12,00", "TOTALE COMPLESSIVO € 14,50"],
      "EUR",
      "2026-05-01",
    );
    expect(fields).toEqual({
      description: "ESSELUNGA SPA",
      dateKey: "2026-04-15",
      amountMinor: 1450,
    });
  });
});
