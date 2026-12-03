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

test('Slice 23: FleetResilienceService.getVaultStatus merges multi-host E2EE partitions, surfaces plaintext-downgrade skips, and never leaks paths/secrets', async (t) => {
  const syncDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rigcmd-vault-ui-'));
  t.after(() => fs.rm(syncDir, { recursive: true, force: true }));

  const NOW = Date.parse('2026-12-03T16:30:00.000Z');
  const vaultA = new SyncFolderVaultAdapter({ baseDir: syncDir, passphrase: TEST_PASS, scryptParams: FAST_SCRYPT });
  const vaultB = new SyncFolderVaultAdapter({ baseDir: syncDir, passphrase: TEST_PASS, scryptParams: FAST_SCRYPT });

  const storeA = new FleetManifestStore({ vault: vaultA, hostId: 'h-macbook-01', hostLabel: 'macbook-pro', now: () => NOW - 2 * 60_000 });
  const storeB = new FleetManifestStore({ vault: vaultB, hostId: 'h-linux-02', hostLabel: 'studio-linux', now: () => NOW - 3 * 3600_000 });

  await storeA.observeLiveFleet({ rigs: [{ rigId: 'core-platform', seats: ['dev-owner@core-platform', 'dev-coder@core-platform'] }] });
  await storeB.observeLiveFleet({ rigs: [{ rigId: 'ml-eval', seats: ['eval@ml-eval'] }, { rigId: 'bench-rig', seats: ['bench@bench-rig'], intentionallyStopped: true }] });

  // Inject an unencrypted partition from a rogue/legacy host to verify skippedPartitionsCount & warning
  const plainVault = new LocalFsVaultAdapter({ baseDir: syncDir });
  const plainStore = new FleetManifestStore({ vault: plainVault, hostId: 'h-rogue-03', hostLabel: 'rogue', now: () => NOW - 60_000 });
  await plainStore.observeLiveFleet({ rigs: [{ rigId: 'rogue-rig', seats: ['x@rogue-rig'] }] });

  const svc = new FleetResilienceService({ store: storeA, providers: [], now: () => NOW });
  const status = await svc.getStatus();
  const v = status.vault;

  assert.equal(v.adapterId, 'sync-folder-e2ee');
  assert.equal(v.encrypted, true);
  assert.equal(v.cipher, 'aes-256-gcm');
  assert.equal(v.healthy, true);
  assert.equal(v.hostCount, 2);
  assert.equal(v.remoteHostCount, 1);
  assert.equal(v.totalRigs, 3);
  assert.equal(v.totalSeats, 4);
  assert.equal(v.skippedPartitionsCount, 1);
  assert.equal(v.warning, 'plaintext_downgrade_blocked');

  // Local host is sorted first, remote peer second with accurate freshness classification
  assert.equal(v.hosts[0].hostId, 'h-macbook-01');
  assert.equal(v.hosts[0].isLocal, true);
  assert.equal(v.hosts[0].status, 'online');
  assert.equal(v.hosts[1].hostId, 'h-linux-02');
  assert.equal(v.hosts[1].isLocal, false);
  assert.equal(v.hosts[1].status, 'recent');
  assert.equal(v.hosts[1].stoppedRigCount, 1);

  // Zero leakage of raw filesystem path or passphrase
  const serialized = JSON.stringify(v);
  assert.equal(serialized.includes(syncDir), false, 'vault API payload must never expose raw baseDir OS path');
  assert.equal(serialized.includes(TEST_PASS), false, 'vault API payload must never expose passphrase');

  // GET /api/resilience/vault route exposes identical summary
  const { registerResilienceRoutes } = await import('../openrig/lib/routes/resilience.mjs');
  const routes = new Map();
  registerResilienceRoutes({ get: (p, fn) => routes.set(`GET ${p}`, fn), post: () => {} }, svc);
  assert.ok(routes.has('GET /api/resilience/vault'));
  let routeResp = null;
  await routes.get('GET /api/resilience/vault')({
    url: new URL('http://127.0.0.1:7440/api/resilience/vault'),
    json: (code, body) => { routeResp = { code, body }; }
  });
  assert.equal(routeResp.code, 200);
  assert.equal(routeResp.body.ok, true);
  assert.equal(routeResp.body.vault.hostCount, 2);
  assert.equal(routeResp.body.vault.warning, 'plaintext_downgrade_blocked');
});

test('Slice 23: Vault & Multi-Host UI renders E2EE/Local modes, peer badges, downgrade alerts, XSS escaping, and /demo Fleet Health view', async () => {
  const { renderVaultInventoryCardHtml, renderResilienceModalHtml } = await import('../openrig/assets/ui/resilience-view.js');
  const { renderFleetAdvisorModalView } = await import('../openrig/assets/ui/fleet-advisor-view.js');
  const { buildDemoVaultSummary, summarizeVaultHosts } = await import('../openrig/assets/domain/resilience-model.js');
  const { tDeck } = await import('../openrig/assets/domain/i18n.js');

  const NOW = Date.parse('2026-12-03T16:30:00.000Z');
  const demoVault = buildDemoVaultSummary(NOW);
  assert.equal(demoVault.encrypted, true);
  assert.equal(demoVault.hostCount, 2);
  assert.equal(demoVault.remoteHostCount, 1);

  const enHtml = renderVaultInventoryCardHtml(demoVault, { td: (k, v) => tDeck('en', k, v), lang: 'en', nowMs: NOW });
  assert.ok(enHtml.includes('State Vault &amp; Multi-Host Sync'));
  assert.ok(enHtml.includes('E2EE · AES-256-GCM'));
  assert.ok(enHtml.includes('THIS HOST'));
  assert.ok(enHtml.includes('READ-ONLY PEER'));
  assert.ok(enHtml.includes('workstation-mac'));
  assert.ok(enHtml.includes('studio-linux'));
  assert.ok(enHtml.includes('open>'), 'multi-host synced card opens by default');

  const ruHtml = renderVaultInventoryCardHtml(demoVault, { td: (k, v) => tDeck('ru', k, v), lang: 'ru', nowMs: NOW });
  assert.ok(ruHtml.includes('Хранилище и мультихост-синк'));
  assert.ok(ruHtml.includes('ЭТОТ ХОСТ'));
  assert.ok(ruHtml.includes('PEER · ЧТЕНИЕ'));

  // Untrusted hostLabel is escaped & warning banner appears on plaintext downgrade
  const hostile = summarizeVaultHosts({
    nowMs: NOW,
    localHostId: 'h-local',
    vault: {
      adapterId: 'sync-folder-e2ee',
      encrypted: true,
      warning: 'plaintext_downgrade_blocked',
      skippedPartitionsCount: 2,
      hosts: [{ hostId: 'h-local', hostLabel: '<script>alert(1)</script>', lamportClock: 5, updatedAt: new Date(NOW - 30 * 3600_000).toISOString(), rigs: [] }]
    }
  });
  const warnHtml = renderVaultInventoryCardHtml(hostile, { td: (k, v) => tDeck('en', k, v), lang: 'en', nowMs: NOW });
  assert.equal(warnHtml.includes('<script>'), false, 'hostLabel must be HTML-escaped');
  assert.ok(warnHtml.includes('&lt;script&gt;'));
  assert.ok(warnHtml.includes('Plaintext downgrade blocked in E2EE vault'));
  assert.ok(warnHtml.includes('2 unreadable/rejected partition(s)'));
  assert.ok(warnHtml.includes('○ STALE'));

  // Crash-Cart Probe modal includes the Vault & Hosts section
  const probeHtml = renderResilienceModalHtml(
    { phase: 'probe', probeStatus: { providers: [], vault: demoVault } },
    { td: (k, v) => tDeck('en', k, v), lang: 'en', now: NOW }
  );
  assert.ok(probeHtml.includes('vault-sync-card'));
  assert.ok(probeHtml.includes('studio-linux'));

  // Fleet Advisor Health tab renders demo E2EE vault automatically in offline /demo
  const healthView = renderFleetAdvisorModalView({
    lang: 'en',
    isOfflineDemo: true,
    activeFleetView: 'health',
    activeFleetTab: 'findings',
    nowMs: NOW
  });
  assert.ok(healthView.html.includes('vault-sync-card'));
  assert.ok(healthView.html.includes('workstation-mac'));
  assert.ok(healthView.html.includes('studio-linux'));
});
