/**
 * ADR-0018 Port 2: Conflict-Free Encrypted Sync Folder State Vault Adapter (0 npm deps).
 *
 * Stores per-host encrypted envelopes (`hosts/<hostId>/fleet-manifest.v1.json`) inside any
 * local or cloud-synced directory (iCloud Drive, Syncthing, Dropbox, Google Drive Desktop,
 * Yandex.Disk Desktop) using atomic 0600 temp+fsync+rename writes and AES-256-GCM E2EE.
 *
 * Why conflict-free: each machine writes exclusively to its own `hosts/<hostId>/` partition,
 * while reads merge all hosts deterministically via `mergeHostManifestEnvelopes`.
 */

import { LocalFsVaultAdapter } from './vault-interface.mjs';
import {
  DEFAULT_SCRYPT_PARAMS,
  StateCryptoError,
  decryptStateEnvelopeAsync,
  encryptStateEnvelopeAsync,
  isEncryptedStateEnvelope
} from './state-crypto.mjs';
import { isStateBundleEnvelope } from '../../assets/domain/resilience-model.js';

export class SyncFolderVaultAdapter extends LocalFsVaultAdapter {
  constructor({
    baseDir,
    passphrase,
    scryptParams = DEFAULT_SCRYPT_PARAMS,
    allowPlaintextMigration = false
  } = {}) {
    super({ baseDir });
    if (typeof passphrase !== 'string' || passphrase.trim().length < 8) {
      throw new StateCryptoError('invalid_passphrase', 'SyncFolderVaultAdapter requires a passphrase of >= 8 characters');
    }
    this.id = 'sync-folder-e2ee';
    this._passphrase = passphrase;
    this._scryptParams = scryptParams;
    this._allowPlaintextMigration = Boolean(allowPlaintextMigration);
    this.capabilities = Object.freeze({
      read: true,
      write: true,
      list: true,
      encrypted: true,
      atomicWrite: true
    });
  }

  async read(key) {
    const raw = await super.read(key);
    if (raw === null) return null;
    if (isEncryptedStateEnvelope(raw)) {
      return decryptStateEnvelopeAsync(raw, this._passphrase);
    }
    if (this._allowPlaintextMigration && isStateBundleEnvelope(raw)) {
      return raw;
    }
    throw new StateCryptoError('plaintext_downgrade_blocked', 'Refusing unencrypted envelope in encrypted vault');
  }

  async write(key, envelope) {
    const encrypted = await encryptStateEnvelopeAsync(envelope, this._passphrase, {
      scryptParams: this._scryptParams
    });
    await super.write(key, encrypted);
    return envelope;
  }

  async health() {
    const base = await super.health();
    return {
      adapterId: this.id,
      healthy: base.healthy,
      encrypted: true,
      cipher: 'aes-256-gcm'
    };
  }
}
