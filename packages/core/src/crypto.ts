import type { VaultKeysEnvelope } from "./types.js";

export const PORTABLE_LOCAL_SEAL_FORMAT = "ducat-local-encrypted-backup";
export const LOCAL_SEAL_FORMAT = "ducat-local-sealed";
export const CLOUD_BACKUP_FORMAT = "ducat-encrypted-backup";
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_LOCAL_PASSCODE_LENGTH = 8;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  let binary = "";
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeBase64(value: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(value, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Pluggable crypto backend so Web & Electron use native WebCrypto (`globalThis.crypto`)
 * while React Native / Expo can inject a native CryptoKit/JCA or `react-native-quick-crypto` adapter.
 */
export interface CryptoBackend {
  randomBytes(length: number): Uint8Array;
  sha256(data: Uint8Array): Promise<Uint8Array>;
  hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array>;
  pbkdf2Sha256(password: string, salt: Uint8Array, iterations: number, lengthBytes: number): Promise<Uint8Array>;
  aesGcmEncrypt(key: Uint8Array, iv: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  aesGcmDecrypt(key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  generateP256KeyPair(): Promise<{ publicKeyUncompressed: Uint8Array; privateKey: unknown }>;
  ecdhP256(privateKey: unknown, peerPublicKeyUncompressed: Uint8Array): Promise<Uint8Array>;
}

function asBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function createWebCryptoBackend(webCrypto: Crypto = globalThis.crypto): CryptoBackend {
  const subtle = webCrypto.subtle;
  return {
    randomBytes(length) {
      const out = new Uint8Array(length);
      webCrypto.getRandomValues(out);
      return out;
    },
    async sha256(data) {
      return new Uint8Array(await subtle.digest("SHA-256", asBufferSource(data)));
    },
    async hmacSha256(key, data) {
      const imported = await subtle.importKey("raw", asBufferSource(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return new Uint8Array(await subtle.sign("HMAC", imported, asBufferSource(data)));
    },
    async pbkdf2Sha256(password, salt, iterations, lengthBytes) {
      const material = await subtle.importKey("raw", asBufferSource(encoder.encode(password)), "PBKDF2", false, ["deriveBits"]);
      const bits = await subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: asBufferSource(salt), iterations },
        material,
        lengthBytes * 8,
      );
      return new Uint8Array(bits);
    },
    async aesGcmEncrypt(key, iv, plaintext, aad) {
      const imported = await subtle.importKey("raw", asBufferSource(key), "AES-GCM", false, ["encrypt"]);
      const encrypted = await subtle.encrypt(
        { name: "AES-GCM", iv: asBufferSource(iv), additionalData: asBufferSource(aad) },
        imported,
        asBufferSource(plaintext),
      );
      return new Uint8Array(encrypted);
    },
    async aesGcmDecrypt(key, iv, ciphertext, aad) {
      const imported = await subtle.importKey("raw", asBufferSource(key), "AES-GCM", false, ["decrypt"]);
      const plain = await subtle.decrypt(
        { name: "AES-GCM", iv: asBufferSource(iv), additionalData: asBufferSource(aad) },
        imported,
        asBufferSource(ciphertext),
      );
      return new Uint8Array(plain);
    },
    async generateP256KeyPair() {
      const pair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const pub = new Uint8Array(await subtle.exportKey("raw", pair.publicKey));
      return { publicKeyUncompressed: pub, privateKey: pair.privateKey };
    },
    async ecdhP256(privateKey, peerPublicKeyUncompressed) {
      const peer = await subtle.importKey(
        "raw",
        asBufferSource(peerPublicKeyUncompressed),
        { name: "ECDH", namedCurve: "P-256" },
        false,
        [],
      );
      const bits = await subtle.deriveBits({ name: "ECDH", public: peer }, privateKey as CryptoKey, 256);
      return new Uint8Array(bits);
    },
  };
}

let activeBackend: CryptoBackend | null = null;

export function setCryptoBackend(backend: CryptoBackend): void {
  activeBackend = backend;
}

export function getCryptoBackend(): CryptoBackend {
  if (!activeBackend) activeBackend = createWebCryptoBackend();
  return activeBackend;
}

function vaultContext(...parts: unknown[]): Uint8Array {
  return encoder.encode(JSON.stringify(["ducat-vault", 1, ...parts]));
}

function localContext(...parts: unknown[]): Uint8Array {
  return encoder.encode(JSON.stringify(["ducat-local", 1, ...parts]));
}

async function sealBytes(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array, backend = getCryptoBackend()): Promise<string> {
  const iv = backend.randomBytes(12);
  const encrypted = await backend.aesGcmEncrypt(key, iv, plaintext, aad);
  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv, 0);
  combined.set(encrypted, iv.length);
  return encodeBase64(combined);
}

async function openBytes(key: Uint8Array, payloadBase64: string, aad: Uint8Array, backend = getCryptoBackend()): Promise<Uint8Array> {
  const combined = decodeBase64(payloadBase64);
  if (combined.length < 28) throw new Error("Invalid encrypted payload");
  return backend.aesGcmDecrypt(key, combined.subarray(0, 12), combined.subarray(12), aad);
}

async function hkdfExpandSingle(
  secret: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  backend = getCryptoBackend(),
): Promise<Uint8Array> {
  const extracted = await backend.hmacSha256(salt, secret);
  try {
    const input = new Uint8Array(info.length + 1);
    input.set(info, 0);
    input[info.length] = 1;
    return await backend.hmacSha256(extracted, input);
  } finally {
    extracted.fill(0);
  }
}

export function isValidLocalPasscode(code: string): boolean {
  return code.length >= MIN_LOCAL_PASSCODE_LENGTH && !/^\d+$/.test(code);
}

export function newRecoveryCode(backend = getCryptoBackend()): string {
  const hex = bytesToHex(backend.randomBytes(32));
  return hex.match(/.{8}/g)!.join("-");
}

export function parseRecoveryCode(code: string): Uint8Array {
  const normalized = code.replace(/[\s\-\u2010-\u2015\u2212]/g, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) throw new Error("Invalid recovery code");
  return hexToBytes(normalized);
}

export function vaultBinding(keys: VaultKeysEnvelope | null | undefined): string | null {
  return keys?.id || keys?.recovery || null;
}

export async function createVaultKeys(
  uid: string,
  recoveryCode: string,
  secret: Uint8Array,
  binding?: string,
  backend = getCryptoBackend(),
): Promise<VaultKeysEnvelope> {
  const raw = parseRecoveryCode(recoveryCode);
  try {
    const recovery = await sealBytes(raw, secret, vaultContext(uid, "wrap-recovery"), backend);
    const out: VaultKeysEnvelope = { v: 2, recovery };
    if (binding) out.id = binding;
    return out;
  } finally {
    raw.fill(0);
  }
}

export async function unwrapVaultKey(
  uid: string,
  envelope: VaultKeysEnvelope,
  credential: string,
  recovery: boolean,
  backend = getCryptoBackend(),
): Promise<Uint8Array> {
  if (envelope.v !== 1 && !(envelope.v === 2 && recovery)) {
    throw new Error("Unsupported archive credential");
  }
  if (!recovery) {
    if (!envelope.salt || !envelope.password) throw new Error("Missing v1 vault password fields");
    const key = await backend.pbkdf2Sha256(credential, decodeBase64(envelope.salt), PBKDF2_ITERATIONS, 32);
    try {
      const secret = await openBytes(key, envelope.password, vaultContext(uid, "wrap-password"), backend);
      if (secret.length !== 32) throw new Error("Invalid archive key");
      return secret;
    } finally {
      key.fill(0);
    }
  }
  const raw = parseRecoveryCode(credential);
  try {
    const secret = await openBytes(raw, envelope.recovery, vaultContext(uid, "wrap-recovery"), backend);
    if (secret.length !== 32) throw new Error("Invalid archive key");
    return secret;
  } finally {
    raw.fill(0);
  }
}

export async function openVaultPasskey(
  uid: string,
  credentialId: string,
  prfOutput: Uint8Array,
  wrapped: string,
  backend = getCryptoBackend(),
): Promise<Uint8Array> {
  if (prfOutput.length < 32) throw new Error("Invalid passkey output");
  const key = await hkdfExpandSingle(prfOutput, encoder.encode(uid), vaultContext("passkey", credentialId), backend);
  try {
    const secret = await openBytes(key, wrapped, vaultContext(uid, "wrap-passkey", credentialId), backend);
    if (secret.length !== 32) throw new Error("Invalid archive key");
    return secret;
  } finally {
    key.fill(0);
  }
}

export function pairingCodeForId(idHex: string): string {
  let rem = 0;
  for (const ch of idHex) {
    const nibble = Number.parseInt(ch, 16);
    if (Number.isNaN(nibble)) return "000";
    rem = (rem * 16 + nibble) % 1000;
  }
  return String(rem).padStart(3, "0");
}

export async function pairingIdForPublicKey(publicKeyBase64: string, backend = getCryptoBackend()): Promise<string> {
  const raw = decodeBase64(publicKeyBase64);
  if (raw.length !== 65 || raw[0] !== 4) throw new Error("Invalid P-256 public key");
  const digest = await backend.sha256(raw);
  return bytesToHex(digest).slice(0, 16);
}

export class VaultCrypto {
  private readonly uid: string;
  private readonly secret: Uint8Array;
  private readonly dataKey: Uint8Array;
  private readonly idKey: Uint8Array;
  private readonly backend: CryptoBackend;
  private closed = false;

  private constructor(uid: string, secret: Uint8Array, dataKey: Uint8Array, idKey: Uint8Array, backend: CryptoBackend) {
    this.uid = uid;
    this.secret = secret;
    this.dataKey = dataKey;
    this.idKey = idKey;
    this.backend = backend;
  }

  static async create(uid: string, secret: Uint8Array, backend = getCryptoBackend()): Promise<VaultCrypto> {
    if (secret.length !== 32) throw new Error("Vault secret must be 32 bytes");
    const copy = new Uint8Array(secret);
    const salt = encoder.encode(uid);
    const [dataKey, idKey] = await Promise.all([
      hkdfExpandSingle(copy, salt, vaultContext("data"), backend),
      hkdfExpandSingle(copy, salt, vaultContext("id"), backend),
    ]);
    return new VaultCrypto(uid, copy, dataKey, idKey, backend);
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("VaultCrypto is closed");
  }

  async id(kind: string, id: string): Promise<string> {
    this.assertOpen();
    return bytesToHex(await this.backend.hmacSha256(this.idKey, vaultContext(kind, id)));
  }

  async seal(value: Record<string, unknown>, kind: string, id: string | null = null): Promise<string> {
    this.assertOpen();
    return sealBytes(this.dataKey, encoder.encode(JSON.stringify(value)), vaultContext(this.uid, kind, id), this.backend);
  }

  async open<T = Record<string, unknown>>(ciphertext: string, kind: string, id: string | null = null): Promise<T> {
    this.assertOpen();
    const raw = await openBytes(this.dataKey, ciphertext, vaultContext(this.uid, kind, id), this.backend);
    try {
      return JSON.parse(decoder.decode(raw)) as T;
    } finally {
      raw.fill(0);
    }
  }

  async rotateRecovery(currentKeys: VaultKeysEnvelope, newCode: string): Promise<VaultKeysEnvelope> {
    this.assertOpen();
    if (currentKeys.v !== 2) throw new Error("Unsupported vault version");
    return createVaultKeys(this.uid, newCode, this.secret, vaultBinding(currentKeys) ?? undefined, this.backend);
  }

  async wrapPasskey(credentialId: string, prfOutput: Uint8Array): Promise<string> {
    this.assertOpen();
    if (prfOutput.length < 32) throw new Error("Invalid passkey output");
    const key = await hkdfExpandSingle(prfOutput, encoder.encode(this.uid), vaultContext("passkey", credentialId), this.backend);
    try {
      return await sealBytes(key, this.secret, vaultContext(this.uid, "wrap-passkey", credentialId), this.backend);
    } finally {
      key.fill(0);
    }
  }

  async approvePairing(id: string, receiverPublicKey: string): Promise<{ senderPublicKey: string; ciphertext: string }> {
    this.assertOpen();
    if ((await pairingIdForPublicKey(receiverPublicKey, this.backend)) !== id) {
      throw new Error("Pairing ID mismatch");
    }
    const sender = await PairingSession.create(this.backend);
    const shared = await sender.deriveSharedKey(receiverPublicKey, this.uid, id, receiverPublicKey, sender.publicKey);
    try {
      const ciphertext = await sealBytes(
        shared,
        this.secret,
        vaultContext(this.uid, "pair-device", id, receiverPublicKey, sender.publicKey),
        this.backend,
      );
      return { senderPublicKey: sender.publicKey, ciphertext };
    } finally {
      shared.fill(0);
    }
  }

  close(): void {
    this.closed = true;
    this.secret.fill(0);
    this.dataKey.fill(0);
    this.idKey.fill(0);
  }
}

export class PairingSession {
  readonly publicKey: string;
  readonly id: string;
  readonly code: string;
  private readonly privateKey: unknown;
  private readonly backend: CryptoBackend;

  private constructor(publicKey: string, id: string, privateKey: unknown, backend: CryptoBackend) {
    this.publicKey = publicKey;
    this.id = id;
    this.code = pairingCodeForId(id);
    this.privateKey = privateKey;
    this.backend = backend;
  }

  static async create(backend = getCryptoBackend()): Promise<PairingSession> {
    const pair = await backend.generateP256KeyPair();
    const publicKey = encodeBase64(pair.publicKeyUncompressed);
    const id = await pairingIdForPublicKey(publicKey, backend);
    return new PairingSession(publicKey, id, pair.privateKey, backend);
  }

  async deriveSharedKey(peerPublicKey: string, uid: string, id: string, receiver: string, sender: string): Promise<Uint8Array> {
    const raw = decodeBase64(peerPublicKey);
    if (raw.length !== 65 || raw[0] !== 4) throw new Error("Invalid peer public key");
    const sharedSecret = await this.backend.ecdhP256(this.privateKey, raw);
    try {
      return await hkdfExpandSingle(
        sharedSecret,
        vaultContext(uid, "pair-device", id, receiver, sender),
        vaultContext("encryption"),
        this.backend,
      );
    } finally {
      sharedSecret.fill(0);
    }
  }

  async open(uid: string, senderPublicKey: string, ciphertext: string, expectedKeyCheck: string): Promise<Uint8Array> {
    const key = await this.deriveSharedKey(senderPublicKey, uid, this.id, this.publicKey, senderPublicKey);
    try {
      const secret = await openBytes(key, ciphertext, vaultContext(uid, "pair-device", this.id, this.publicKey, senderPublicKey), this.backend);
      const verifier = await VaultCrypto.create(uid, secret, this.backend);
      try {
        const computed = await verifier.id("pairing-key", uid);
        if (computed !== expectedKeyCheck) {
          secret.fill(0);
          throw new Error("Invalid archive key check");
        }
      } finally {
        verifier.close();
      }
      return secret;
    } finally {
      key.fill(0);
    }
  }
}

export interface SealedLocalEnvelope {
  format: string;
  version: 1;
  salt: string;
  wrapped: string;
  payload: string;
}

export class LocalProtection {
  private readonly rawKey: Uint8Array;
  readonly salt: string;
  readonly wrapped: string;
  private readonly backend: CryptoBackend;

  private constructor(rawKey: Uint8Array, salt: string, wrapped: string, backend: CryptoBackend) {
    this.rawKey = rawKey;
    this.salt = salt;
    this.wrapped = wrapped;
    this.backend = backend;
  }

  static async create(passcode: string, backend = getCryptoBackend()): Promise<LocalProtection> {
    if (!isValidLocalPasscode(passcode)) throw new Error("Weak passcode");
    const raw = backend.randomBytes(32);
    const salt = backend.randomBytes(16);
    const wrapKey = await backend.pbkdf2Sha256(passcode, salt, PBKDF2_ITERATIONS, 32);
    try {
      const wrapped = await sealBytes(wrapKey, raw, localContext("wrap"), backend);
      return new LocalProtection(raw, encodeBase64(salt), wrapped, backend);
    } finally {
      wrapKey.fill(0);
    }
  }

  static async openDocument(doc: SealedLocalEnvelope, passcode: string, backend = getCryptoBackend()): Promise<LocalProtection> {
    if (doc.version !== 1) throw new Error("Unsupported local seal version");
    const wrapKey = await backend.pbkdf2Sha256(passcode, decodeBase64(doc.salt), PBKDF2_ITERATIONS, 32);
    try {
      const raw = await openBytes(wrapKey, doc.wrapped, localContext("wrap"), backend);
      if (raw.length !== 32) throw new Error("Invalid local data key");
      return new LocalProtection(raw, doc.salt, doc.wrapped, backend);
    } finally {
      wrapKey.fill(0);
    }
  }

  async sealPortableBackup(document: unknown): Promise<SealedLocalEnvelope> {
    const payload = await sealBytes(this.rawKey, encoder.encode(JSON.stringify(document)), localContext("backup"), this.backend);
    return {
      format: PORTABLE_LOCAL_SEAL_FORMAT,
      version: 1,
      salt: this.salt,
      wrapped: this.wrapped,
      payload,
    };
  }

  async openPortableBackup<T = Record<string, unknown>>(doc: SealedLocalEnvelope): Promise<T> {
    if (doc.format !== PORTABLE_LOCAL_SEAL_FORMAT || doc.version !== 1) throw new Error("Invalid portable backup");
    const raw = await openBytes(this.rawKey, doc.payload, localContext("backup"), this.backend);
    try {
      return JSON.parse(decoder.decode(raw)) as T;
    } finally {
      raw.fill(0);
    }
  }

  exportRemembered(): { wrapped: string; key: string } {
    return { wrapped: this.wrapped, key: encodeBase64(this.rawKey) };
  }

  close(): void {
    this.rawKey.fill(0);
  }
}
