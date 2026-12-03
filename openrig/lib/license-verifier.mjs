/**
 * Offline Ed25519 License & Entitlement Verifier (Zero-Dependency Native ESM).
 *
 * Strictly local-first & air-gapped:
 * - Zero outbound network calls.
 * - Uses Node.js built-in `node:crypto` Ed25519 signature verification.
 * - Token format: `RC1.<base64url(JSON payload)>.<base64url(64-byte Ed25519 signature)>`.
 * - Absent or unreadable local license file gracefully resolves to `{ tier: 'community', valid: false }`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LICENSE_TOKEN_PREFIX = 'RC1';
export const MAX_LICENSE_TOKEN_BYTES = 4096;
const ALLOWED_TIERS = new Set(['community', 'pro', 'team', 'enterprise']);

function b64urlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function b64urlDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  try {
    return Buffer.from(str, 'base64url');
  } catch {
    return null;
  }
}

export function resolveDefaultLicensePath(stateDir) {
  const dir = stateDir || path.join(process.env.HOME || os.homedir(), '.config', 'rig-commander');
  return path.join(dir, 'license.key');
}

/**
 * Signs a structured entitlement payload with an Ed25519 private key (PEM or KeyObject).
 * Intended for unit tests and offline issuer tooling.
 */
export function signLicenseToken(payload, privateKeyPem) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('License payload must be a JSON object');
  }
  const normalized = {
    v: 1,
    tier: ALLOWED_TIERS.has(payload.tier) ? payload.tier : 'pro',
    sub: String(payload.sub || '').trim().slice(0, 160),
    features: Array.isArray(payload.features)
      ? [...new Set(payload.features.filter(f => typeof f === 'string' && /^[a-z0-9._-]{1,64}$/i.test(f)))]
      : [],
    iat: Number.isFinite(Number(payload.iat)) ? Math.floor(Number(payload.iat)) : Math.floor(Date.now() / 1000),
    ...(payload.exp !== undefined && payload.exp !== null && Number.isFinite(Number(payload.exp))
      ? { exp: Math.floor(Number(payload.exp)) }
      : {}),
    ...(Number.isInteger(payload.maxHosts) && payload.maxHosts > 0 ? { maxHosts: payload.maxHosts } : {})
  };
  const payloadB64 = b64urlEncode(JSON.stringify(normalized));
  const signingInput = Buffer.from(`${LICENSE_TOKEN_PREFIX}.${payloadB64}`, 'utf8');
  const sig = crypto.sign(null, signingInput, privateKeyPem);
  return `${LICENSE_TOKEN_PREFIX}.${payloadB64}.${b64urlEncode(sig)}`;
}

/**
 * Offline verifies an `RC1.<payload>.<sig>` Ed25519 license token.
 */
export function verifyLicenseToken(rawToken, { publicKeyPem = '', nowMs = Date.now() } = {}) {
  const baseFail = (reason, extra = {}) => ({
    present: Boolean(String(rawToken || '').trim()),
    valid: false,
    reason,
    tier: 'community',
    features: [],
    subject: '',
    expiresAt: null,
    expired: false,
    maxHosts: null,
    ...extra
  });

  const token = String(rawToken || '').trim();
  if (!token) return baseFail('missing_token', { present: false });
  if (token.length > MAX_LICENSE_TOKEN_BYTES) return baseFail('token_too_large');
  if (!publicKeyPem) return baseFail('missing_public_key');

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_TOKEN_PREFIX) {
    return baseFail('invalid_format');
  }

  const payloadBuf = b64urlDecode(parts[1]);
  const sigBuf = b64urlDecode(parts[2]);
  if (!payloadBuf || !sigBuf || sigBuf.length !== 64) {
    return baseFail('invalid_encoding');
  }

  let sigValid = false;
  try {
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    sigValid = crypto.verify(null, signingInput, publicKeyPem, sigBuf);
  } catch {
    return baseFail('signature_verification_error');
  }
  if (!sigValid) {
    return baseFail('invalid_signature');
  }

  let parsed;
  try {
    parsed = JSON.parse(payloadBuf.toString('utf8'));
  } catch {
    return baseFail('invalid_payload_json');
  }
  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 || !ALLOWED_TIERS.has(parsed.tier)) {
    return baseFail('invalid_payload_schema');
  }

  const nowSec = Math.floor(nowMs / 1000);
  const expSec = Number.isFinite(Number(parsed.exp)) ? Math.floor(Number(parsed.exp)) : null;
  const expiresAt = expSec !== null ? new Date(expSec * 1000).toISOString() : null;
  if (expSec !== null && nowSec >= expSec) {
    return baseFail('expired', {
      tier: 'community',
      expired: true,
      expiresAt,
      subject: String(parsed.sub || '').slice(0, 160)
    });
  }

  const features = Array.isArray(parsed.features)
    ? [...new Set(parsed.features.filter(f => typeof f === 'string' && /^[a-z0-9._-]{1,64}$/i.test(f)))]
    : [];

  return {
    present: true,
    valid: true,
    reason: 'ok',
    tier: parsed.tier,
    features,
    subject: String(parsed.sub || '').slice(0, 160),
    expiresAt,
    expired: false,
    maxHosts: Number.isInteger(parsed.maxHosts) && parsed.maxHosts > 0 ? parsed.maxHosts : null
  };
}

/**
 * Loads and verifies `~/.config/rig-commander/license.key` (or explicit `licensePath`) offline.
 */
export function loadLocalLicense({
  licensePath = undefined,
  stateDir = undefined,
  publicKeyPem = '',
  nowMs = Date.now()
} = {}) {
  const resolvedPath = licensePath === null ? null : (licensePath || resolveDefaultLicensePath(stateDir));
  if (!resolvedPath) {
    return verifyLicenseToken('', { publicKeyPem, nowMs });
  }
  try {
    if (!fs.existsSync(resolvedPath)) {
      return verifyLicenseToken('', { publicKeyPem, nowMs });
    }
    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile() || stat.size > MAX_LICENSE_TOKEN_BYTES) {
      return {
        present: true,
        valid: false,
        reason: 'token_too_large',
        tier: 'community',
        features: [],
        subject: '',
        expiresAt: null,
        expired: false,
        maxHosts: null
      };
    }
    const raw = fs.readFileSync(resolvedPath, 'utf8');
    return verifyLicenseToken(raw, { publicKeyPem, nowMs });
  } catch {
    return {
      present: false,
      valid: false,
      reason: 'license_read_error',
      tier: 'community',
      features: [],
      subject: '',
      expiresAt: null,
      expired: false,
      maxHosts: null
    };
  }
}
