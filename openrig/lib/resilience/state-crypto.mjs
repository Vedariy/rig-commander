/**
 * ADR-0018 Port 2: Zero-Knowledge Authenticated State Crypto Codec (0 npm deps).
 *
 * Uses Node.js built-in `node:crypto` only:
 *   - KDF: scrypt (N=16384, r=8, p=1, keyLen=32) with per-write 128-bit random salt
 *   - Cipher: AES-256-GCM with per-write 96-bit random IV
 *   - AAD: `${schemaVersion}|${bundleType}|${hostId}|${lamportClock}`
 *          cryptographically binds header metadata to ciphertext (prevents cross-host replay & downgrade)
 *   - Post-decrypt integrity: verifies SHA-256 of decrypted payload matches `contentSha256`
 */

import crypto from 'node:crypto';
import {
  SAFE_RIG_NAME_RE,
  STATE_BUNDLE_SCHEMA_VERSION,
  isStateBundleEnvelope
} from '../../assets/domain/resilience-model.js';

export const DEFAULT_SCRYPT_PARAMS = Object.freeze({
  N: 16384,
  r: 8,
  p: 1,
  keyLen: 32
});

const MIN_PASSPHRASE_LEN = 8;
const MIN_SCRYPT_N = 1024;
const MAX_SCRYPT_N = 32768;
const MAX_SCRYPT_R = 8;
const MAX_SCRYPT_P = 2;

export class StateCryptoError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'StateCryptoError';
    this.code = code;
  }
}

function isPowerOfTwo(n) {
  return Number.isInteger(n) && n >= MIN_SCRYPT_N && n <= MAX_SCRYPT_N && (n & (n - 1)) === 0;
}

function validatePassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.trim().length < MIN_PASSPHRASE_LEN) {
    throw new StateCryptoError('invalid_passphrase', `Vault passphrase must be at least ${MIN_PASSPHRASE_LEN} non-whitespace characters`);
  }
  return passphrase;
}

function validateScryptParams(params = DEFAULT_SCRYPT_PARAMS) {
  const N = Number(params?.N ?? DEFAULT_SCRYPT_PARAMS.N);
  const r = Number(params?.r ?? DEFAULT_SCRYPT_PARAMS.r);
  const p = Number(params?.p ?? DEFAULT_SCRYPT_PARAMS.p);
  const keyLen = Number(params?.keyLen ?? DEFAULT_SCRYPT_PARAMS.keyLen);
  if (!isPowerOfTwo(N) || !Number.isInteger(r) || r < 1 || r > MAX_SCRYPT_R ||
      !Number.isInteger(p) || p < 1 || p > MAX_SCRYPT_P || keyLen !== 32) {
    throw new StateCryptoError('unsafe_kdf_params', 'Unsupported or unsafe scrypt parameters');
  }
  return { N, r, p, keyLen };
}

export function buildEnvelopeAad(envelope) {
  if (!envelope || typeof envelope !== 'object') {
    throw new StateCryptoError('invalid_envelope', 'Envelope object is required for AAD');
  }
  const aadStr = `${envelope.schemaVersion}|${envelope.bundleType}|${envelope.hostId}|${envelope.lamportClock}`;
  return Buffer.from(aadStr, 'utf8');
}

export function isEncryptedStateEnvelope(value) {
  if (!value || typeof value !== 'object') return false;
  if (value.schemaVersion !== STATE_BUNDLE_SCHEMA_VERSION) return false;
  if (value.bundleType !== 'fleet-manifest') return false;
  if (typeof value.hostId !== 'string' || !SAFE_RIG_NAME_RE.test(value.hostId)) return false;
  if (!Number.isSafeInteger(value.lamportClock) || value.lamportClock < 0) return false;
  if (typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) return false;
  if (typeof value.contentSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.contentSha256)) return false;
  const enc = value.encryption;
  if (!enc || typeof enc !== 'object') return false;
  if (enc.mode !== 'aes-256-gcm' || enc.kdf !== 'scrypt') return false;
  if (typeof enc.saltB64 !== 'string' || typeof enc.ivB64 !== 'string' || typeof enc.authTagB64 !== 'string') return false;
  if (typeof value.payload !== 'string' || value.payload.length === 0) return false;
  return true;
}

function deriveKey(passphrase, saltBuf, kdfParams) {
  const { N, r, p, keyLen } = validateScryptParams(kdfParams);
  const maxmem = Math.max(64 * 1024 * 1024, 256 * N * r);
  return crypto.scryptSync(passphrase, saltBuf, keyLen, { N, r, p, maxmem });
}

function deriveKeyAsync(passphrase, saltBuf, kdfParams) {
  const { N, r, p, keyLen } = validateScryptParams(kdfParams);
  const maxmem = Math.max(64 * 1024 * 1024, 256 * N * r);
  return new Promise((resolve, reject) => {
    crypto.scrypt(passphrase, saltBuf, keyLen, { N, r, p, maxmem }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

/**
 * Encrypts a plaintext StateBundleEnvelope v1 into an authenticated AES-256-GCM envelope.
 */
export function encryptStateEnvelope(envelope, passphrase, { scryptParams = DEFAULT_SCRYPT_PARAMS } = {}) {
  validatePassphrase(passphrase);
  if (!isStateBundleEnvelope(envelope)) {
    throw new StateCryptoError('invalid_plaintext_envelope', 'Expected a valid plaintext StateBundleEnvelope v1');
  }
  const kdfParams = validateScryptParams(scryptParams);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(passphrase, salt, kdfParams);
  try {
    const plaintext = Buffer.from(JSON.stringify(envelope.payload), 'utf8');
    const aad = buildEnvelopeAad(envelope);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      schemaVersion: envelope.schemaVersion,
      bundleType: envelope.bundleType,
      hostId: envelope.hostId,
      hostLabel: envelope.hostLabel || '',
      lamportClock: envelope.lamportClock,
      updatedAt: envelope.updatedAt,
      contentSha256: envelope.contentSha256,
      encryption: {
        mode: 'aes-256-gcm',
        kdf: 'scrypt',
        kdfParams,
        saltB64: salt.toString('base64'),
        ivB64: iv.toString('base64'),
        authTagB64: authTag.toString('base64')
      },
      payload: ciphertext.toString('base64')
    };
  } finally {
    key.fill(0);
  }
}

/**
 * Decrypts and cryptographically verifies an AES-256-GCM StateBundleEnvelope v1.
 * Rejects wrong passphrase, tampered ciphertext/tag, AAD header tampering, or SHA-256 mismatch.
 */
export function decryptStateEnvelope(envelope, passphrase) {
  validatePassphrase(passphrase);
  if (!isEncryptedStateEnvelope(envelope)) {
    throw new StateCryptoError('invalid_encrypted_envelope', 'Invalid encrypted StateBundleEnvelope v1');
  }
  const { kdfParams, saltB64, ivB64, authTagB64 } = envelope.encryption;
  const salt = Buffer.from(saltB64, 'base64');
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(envelope.payload, 'base64');
  if (salt.length < 12 || iv.length !== 12 || authTag.length !== 16) {
    throw new StateCryptoError('invalid_encrypted_envelope', 'Malformed salt, IV, or authTag length');
  }

  const key = deriveKey(passphrase, salt, kdfParams);
  let plaintextStr;
  try {
    const aad = buildEnvelopeAad(envelope);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);
    const plainBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    plaintextStr = plainBuf.toString('utf8');
  } catch {
    throw new StateCryptoError('decryption_failed', 'Unable to decrypt state vault (wrong passphrase or tampered envelope)');
  } finally {
    key.fill(0);
  }

  let parsedPayload;
  try {
    parsedPayload = JSON.parse(plaintextStr);
  } catch {
    throw new StateCryptoError('corrupt_payload', 'Decrypted vault payload is not valid JSON');
  }

  const actualSha = crypto.createHash('sha256').update(JSON.stringify(parsedPayload)).digest('hex');
  if (actualSha !== envelope.contentSha256) {
    throw new StateCryptoError('integrity_mismatch', 'Decrypted payload hash does not match envelope contentSha256');
  }

  return {
    schemaVersion: envelope.schemaVersion,
    bundleType: envelope.bundleType,
    hostId: envelope.hostId,
    hostLabel: envelope.hostLabel || '',
    lamportClock: envelope.lamportClock,
    updatedAt: envelope.updatedAt,
    contentSha256: envelope.contentSha256,
    encryption: { mode: 'none' },
    payload: parsedPayload
  };
}

/**
 * Non-blocking async variant running scrypt on Node's libuv worker pool (zero event-loop stalls).
 */
export async function encryptStateEnvelopeAsync(envelope, passphrase, { scryptParams = DEFAULT_SCRYPT_PARAMS } = {}) {
  validatePassphrase(passphrase);
  if (!isStateBundleEnvelope(envelope)) {
    throw new StateCryptoError('invalid_plaintext_envelope', 'Expected a valid plaintext StateBundleEnvelope v1');
  }
  const kdfParams = validateScryptParams(scryptParams);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await deriveKeyAsync(passphrase, salt, kdfParams);
  try {
    const plaintext = Buffer.from(JSON.stringify(envelope.payload), 'utf8');
    const aad = buildEnvelopeAad(envelope);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      schemaVersion: envelope.schemaVersion,
      bundleType: envelope.bundleType,
      hostId: envelope.hostId,
      hostLabel: envelope.hostLabel || '',
      lamportClock: envelope.lamportClock,
      updatedAt: envelope.updatedAt,
      contentSha256: envelope.contentSha256,
      encryption: {
        mode: 'aes-256-gcm',
        kdf: 'scrypt',
        kdfParams,
        saltB64: salt.toString('base64'),
        ivB64: iv.toString('base64'),
        authTagB64: authTag.toString('base64')
      },
      payload: ciphertext.toString('base64')
    };
  } finally {
    key.fill(0);
  }
}

export async function decryptStateEnvelopeAsync(envelope, passphrase) {
  validatePassphrase(passphrase);
  if (!isEncryptedStateEnvelope(envelope)) {
    throw new StateCryptoError('invalid_encrypted_envelope', 'Invalid encrypted StateBundleEnvelope v1');
  }
  const { kdfParams, saltB64, ivB64, authTagB64 } = envelope.encryption;
  const salt = Buffer.from(saltB64, 'base64');
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(envelope.payload, 'base64');
  if (salt.length < 12 || iv.length !== 12 || authTag.length !== 16) {
    throw new StateCryptoError('invalid_encrypted_envelope', 'Malformed salt, IV, or authTag length');
  }
  const key = await deriveKeyAsync(passphrase, salt, kdfParams);
  let plaintextStr;
  try {
    const aad = buildEnvelopeAad(envelope);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);
    const plainBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    plaintextStr = plainBuf.toString('utf8');
  } catch {
    throw new StateCryptoError('decryption_failed', 'Unable to decrypt state vault (wrong passphrase or tampered envelope)');
  } finally {
    key.fill(0);
  }
  let parsedPayload;
  try {
    parsedPayload = JSON.parse(plaintextStr);
  } catch {
    throw new StateCryptoError('corrupt_payload', 'Decrypted vault payload is not valid JSON');
  }
  const actualSha = crypto.createHash('sha256').update(JSON.stringify(parsedPayload)).digest('hex');
  if (actualSha !== envelope.contentSha256) {
    throw new StateCryptoError('integrity_mismatch', 'Decrypted payload hash does not match envelope contentSha256');
  }
  return {
    schemaVersion: envelope.schemaVersion,
    bundleType: envelope.bundleType,
    hostId: envelope.hostId,
    hostLabel: envelope.hostLabel || '',
    lamportClock: envelope.lamportClock,
    updatedAt: envelope.updatedAt,
    contentSha256: envelope.contentSha256,
    encryption: { mode: 'none' },
    payload: parsedPayload
  };
}
