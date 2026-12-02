import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  encryptStateEnvelope,
  decryptStateEnvelope,
  isEncryptedStateEnvelope,
  buildEnvelopeAad
} from '../openrig/lib/resilience/state-crypto.mjs';
import { SyncFolderVaultAdapter } from '../openrig/lib/resilience/sync-folder-vault.mjs';
import { assertValidStateVaultAdapter, LocalFsVaultAdapter } from '../openrig/lib/resilience/vault-interface.mjs';
import { FleetManifestStore } from '../openrig/lib/resilience/manifest-store.mjs';
import { FleetResilienceService } from '../openrig/lib/resilience/index.mjs';

const TEST_PASS = 'correct-horse-battery-staple-99';
const FAST_SCRYPT = { N: 1024, r: 8, p: 1, keyLen: 32 };

test('StateCryptoCodec encrypts with AES-256-GCM + scrypt + AAD and rejects wrong key, ciphertext tamper, and cross-host AAD replay', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-e2ee-codec-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const plainStore = new FleetManifestStore({ vault: new LocalFsVaultAdapter({ baseDir: dir }), hostId: 'h-macbook-01', hostLabel: 'macbook' });
  const env = await plainStore.observeLiveFleet({
    rigs: [{ rigId: 'alpha-project', seats: ['dev-owner@alpha-project'] }]
  });

  const encrypted = encryptStateEnvelope(env, TEST_PASS, { scryptParams: FAST_SCRYPT });
  assert.equal(isEncryptedStateEnvelope(encrypted), true);
  assert.equal(encrypted.encryption.mode, 'aes-256-gcm');
  assert.equal(encrypted.encryption.kdf, 'scrypt');
  assert.equal(typeof encrypted.payload, 'string');
  assert.ok(!JSON.stringify(encrypted).includes('alpha-project'), 'encrypted envelope must not leak plaintext rig names');
  assert.ok(!JSON.stringify(encrypted).includes('dev-owner'), 'encrypted envelope must not leak plaintext seat IDs');

  // Valid round-trip decryption
  const decrypted = decryptStateEnvelope(encrypted, TEST_PASS);
  assert.deepEqual(decrypted.payload, env.payload);
  assert.equal(decrypted.encryption.mode, 'none');

  // Wrong passphrase fails cleanly
  assert.throws(() => decryptStateEnvelope(encrypted, 'wrong-passphrase-1234'), err => err.code === 'decryption_failed');

  // Ciphertext bit-flip fails GCM auth tag
  const buf = Buffer.from(encrypted.payload, 'base64');
  buf[0] ^= 0xff;
  assert.throws(
    () => decryptStateEnvelope({ ...encrypted, payload: buf.toString('base64') }, TEST_PASS),
    err => err.code === 'decryption_failed'
  );

  // Cross-host replay / header tamper fails AAD verification
  assert.notEqual(
    buildEnvelopeAad(encrypted).toString('utf8'),
    buildEnvelopeAad({ ...encrypted, hostId: 'h-attacker-99' }).toString('utf8')
  );
  assert.throws(
    () => decryptStateEnvelope({ ...encrypted, hostId: 'h-attacker-99' }, TEST_PASS),
    err => err.code === 'decryption_failed'
  );
  assert.throws(
    () => decryptStateEnvelope({ ...encrypted, lamportClock: encrypted.lamportClock + 10 }, TEST_PASS),
    err => err.code === 'decryption_failed'
  );

  // Unsafe scrypt parameters rejected (DoS guard)
  assert.throws(
    () => decryptStateEnvelope({
      ...encrypted,
      encryption: { ...encrypted.encryption, kdfParams: { N: 1 << 22, r: 8, p: 1, keyLen: 32 } }
    }, TEST_PASS),
    err => err.code === 'unsafe_kdf_params'
  );
});

test('SyncFolderVaultAdapter stores 0600 E2EE per-host partitions, merges 2 machines conflict-free, and blocks plaintext downgrade', async (t) => {
  const syncDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-sync-vault-'));
  t.after(() => fs.rm(syncDir, { recursive: true, force: true }));

  const vaultA = new SyncFolderVaultAdapter({ baseDir: syncDir, passphrase: TEST_PASS, scryptParams: FAST_SCRYPT });
  const vaultB = new SyncFolderVaultAdapter({ baseDir: syncDir, passphrase: TEST_PASS, scryptParams: FAST_SCRYPT });
  assertValidStateVaultAdapter(vaultA);
  assert.equal(vaultA.capabilities.encrypted, true);

  const health = await vaultA.health();
  assert.equal(health.healthy, true);
  assert.equal(health.encrypted, true);
  assert.equal(health.cipher, 'aes-256-gcm');

  const storeA = new FleetManifestStore({ vault: vaultA, hostId: 'h-laptop-01', hostLabel: 'laptop' });
  const storeB = new FleetManifestStore({ vault: vaultB, hostId: 'h-studio-02', hostLabel: 'studio' });

  await storeA.observeLiveFleet({ rigs: [{ rigId: 'frontend-rig', seats: ['coder@frontend-rig'] }] });
  await storeB.observeLiveFleet({ rigs: [{ rigId: 'backend-rig', seats: ['owner@backend-rig'] }] });

  // Raw file on disk is strictly 0600 and contains zero plaintext project names
  const diskPathA = path.join(syncDir, 'hosts', 'h-laptop-01', 'fleet-manifest.v1.json');
  const st = await fs.stat(diskPathA);
  assert.equal(st.mode & 0o777, 0o600);
  const rawOnDisk = await fs.readFile(diskPathA, 'utf8');
  assert.ok(!rawOnDisk.includes('frontend-rig'), 'raw synced file must contain ciphertext only');

  // Machine A reads and merges BOTH hosts conflict-free with provenance
  const merged = await storeA.listAllHostManifests();
  assert.equal(merged.hosts.length, 2);
  assert.deepEqual(merged.rigs.map(r => r.rigId).sort(), ['backend-rig', 'frontend-rig']);

  // FleetResilienceService reports encrypted: true in vault status
  const svc = new FleetResilienceService({ vault: vaultA, providers: [] });
  const status = await svc.getStatus();
  assert.equal(status.vault.adapterId, 'sync-folder-e2ee');
  assert.equal(status.vault.encrypted, true);

  // Plaintext downgrade attack in strict E2EE mode is blocked
  const plainVault = new LocalFsVaultAdapter({ baseDir: syncDir });
  const plainStore = new FleetManifestStore({ vault: plainVault, hostId: 'h-legacy-03', hostLabel: 'legacy' });
  await plainStore.observeLiveFleet({ rigs: [{ rigId: 'plain-rig', seats: ['dev@plain-rig'] }] });

  const strictReadStore = new FleetManifestStore({ vault: vaultA, hostId: 'h-legacy-03', hostLabel: 'legacy' });
  const blocked = await strictReadStore.read();
  assert.equal(blocked, null);
  assert.equal(strictReadStore.lastWarning, 'plaintext_downgrade_blocked');

  // Opt-in migration adapter can read legacy plaintext and upgrade it on next write
  const migVault = new SyncFolderVaultAdapter({
    baseDir: syncDir,
    passphrase: TEST_PASS,
    scryptParams: FAST_SCRYPT,
    allowPlaintextMigration: true
  });
  const migStore = new FleetManifestStore({ vault: migVault, hostId: 'h-legacy-03', hostLabel: 'legacy' });
  const readLegacy = await migStore.read();
  assert.equal(readLegacy.payload.rigs[0].rigId, 'plain-rig');
});
