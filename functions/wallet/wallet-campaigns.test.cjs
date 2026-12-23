const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CAMPAIGN_COOLDOWN_MS,
  filterCampaignRecipients,
  sendWalletCampaign,
} = require('./wallet-campaigns');
const { assertCampaignSenderRole } = require('./wallet-gateway');

function createMockDb(initialDocs = {}) {
  const store = new Map(Object.entries(initialDocs).map(([k, v]) => [k, { ...v }]));
  let autoId = 1;

  function makeDocRef(path) {
    return {
      id: path.split('/').pop(),
      path,
      async get() {
        const val = store.get(path);
        return {
          id: path.split('/').pop(),
          exists: val !== undefined,
          data: () => (val ? { ...val } : undefined),
          ref: makeDocRef(path),
        };
      },
      async set(data, options) {
        const prev = options?.merge ? store.get(path) || {} : {};
        store.set(path, { ...prev, ...data });
      },
    };
  }

  function makeCollectionQuery(colPath, orderField = null, orderDir = 'asc', limitCount = null) {
    return {
      doc(id) {
        const docId = id || `camp_${autoId++}`;
        return makeDocRef(`${colPath}/${docId}`);
      },
      orderBy(field, dir = 'asc') {
        return makeCollectionQuery(colPath, field, dir, limitCount);
      },
      limit(n) {
        return makeCollectionQuery(colPath, orderField, orderDir, n);
      },
      async get() {
        const prefix = `${colPath}/`;
        let entries = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          if (rest.includes('/')) continue;
          entries.push({ id: rest, path: k, data: { ...v } });
        }
        if (orderField) {
          entries.sort((a, b) => {
            const av = a.data[orderField] ?? 0;
            const bv = b.data[orderField] ?? 0;
            return orderDir === 'desc' ? bv - av : av - bv;
          });
        }
        if (limitCount != null) {
          entries = entries.slice(0, limitCount);
        }
        return {
          empty: entries.length === 0,
          docs: entries.map((e) => ({
            id: e.id,
            exists: true,
            data: () => ({ ...e.data }),
            ref: makeDocRef(e.path),
          })),
        };
      },
    };
  }

  return {
    _store: store,
    doc: (path) => makeDocRef(path),
    collection: (colPath) => makeCollectionQuery(colPath),
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, options) => ref.set(data, options),
      };
      return fn(tx);
    },
  };
}

test('filterCampaignRecipients segments all_active, near_reward and has_reward', () => {
  const cards = [
    { phoneDigits: '91900000001', stampsCount: 2, rewardsAvailable: 0, appleSerialNumber: 'ent-1_91900000001' },
    { phoneDigits: '91900000002', stampsCount: 8, rewardsAvailable: 0, googleObjectId: '123.ent-1_91900000002' },
    { phoneDigits: '91900000003', stampsCount: 9, rewardsAvailable: 0, appleSerialNumber: 'ent-1_91900000003' },
    { phoneDigits: '91900000004', stampsCount: 9, rewardsAvailable: 1, googleObjectId: '123.ent-1_91900000004' },
    { phoneDigits: '91900000005', stampsCount: 0, rewardsAvailable: 2, appleSerialNumber: 'ent-1_91900000005' },
  ];

  const allActive = filterCampaignRecipients(cards, { targetAudience: 'all_active', stampsGoal: 10 });
  assert.equal(allActive.length, 5);

  const nearReward = filterCampaignRecipients(cards, { targetAudience: 'near_reward', stampsGoal: 10 });
  assert.deepEqual(
    nearReward.map((c) => c.phoneDigits),
    ['91900000002', '91900000003']
  );

  const hasReward = filterCampaignRecipients(cards, { targetAudience: 'has_reward', stampsGoal: 10 });
  assert.deepEqual(
    hasReward.map((c) => c.phoneDigits),
    ['91900000004', '91900000005']
  );
});

test('sendWalletCampaign blocks dispatch inside 24h cooldown window', async () => {
  const nowMs = Date.UTC(2026, 11, 23, 18, 0, 0);
  const lastSentAtMs = nowMs - (CAMPAIGN_COOLDOWN_MS - 3600_000); // 23h ago

  const db = createMockDb({
    'enterprises/ent-1': { name: 'Super Açaí', onlineStore: { loyalty: { stampsGoal: 10 } } },
    'enterprises/ent-1/walletCampaigns/_cooldown': {
      lastSentAtMs,
      lockedBy: 'uid-prev',
    },
    'enterprises/ent-1/loyaltyCards/91988887777': {
      phoneDigits: '91988887777',
      stampsCount: 5,
      rewardsAvailable: 0,
      appleSerialNumber: 'ent-1_91988887777',
    },
  });

  let syncCalled = false;
  const result = await sendWalletCampaign({
    db,
    enterpriseId: 'ent-1',
    title: 'Nova Promo',
    message: 'Desconto hoje!',
    targetAudience: 'all_active',
    actorUid: 'uid-admin',
    baseUrl: 'https://loja.exemplo.com.br',
    nowMs,
    syncFn: async () => {
      syncCalled = true;
      return {};
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'campaign_rate_limited');
  assert.equal(result.nextAllowedAtIso, new Date(lastSentAtMs + CAMPAIGN_COOLDOWN_MS).toISOString());
  assert.equal(syncCalled, false);
});

test('sendWalletCampaign processes 25 recipients in batches of 20 with partial failure tolerance and persists audit doc', async () => {
  const nowMs = Date.UTC(2026, 11, 23, 18, 0, 0);
  const initialDocs = {
    'enterprises/ent-1': {
      name: 'Super Açaí',
      onlineStore: { loyalty: { enabled: true, stampsGoal: 10 } },
    },
    // Old campaign > 24h ago should NOT block
    'enterprises/ent-1/walletCampaigns/old-camp': {
      title: 'Antiga',
      message: 'Semana passada',
      sentAtMs: nowMs - CAMPAIGN_COOLDOWN_MS - 1000,
    },
  };

  for (let i = 1; i <= 25; i += 1) {
    const phone = `9198888${String(i).padStart(4, '0')}`;
    initialDocs[`enterprises/ent-1/loyaltyCards/${phone}`] = {
      phoneDigits: phone,
      customerName: `Cliente ${i}`,
      stampsCount: 3,
      rewardsAvailable: 0,
      appleSerialNumber: `ent-1_${phone}`,
      googleObjectId: `3388000000012345678.ent-1_${phone}`,
    };
  }

  const db = createMockDb(initialDocs);

  let inFlight = 0;
  let maxConcurrent = 0;
  const calledPhones = [];

  const syncFn = async ({ phoneDigits, alertHeader, alertMessage }) => {
    inFlight += 1;
    if (inFlight > maxConcurrent) maxConcurrent = inFlight;
    calledPhones.push(phoneDigits);
    assert.equal(alertHeader, 'Happy Hour Açaí');
    assert.equal(alertMessage, '2x selos hoje até 20h!');
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;

    // Simulate 2 partial failures
    if (phoneDigits.endsWith('0005') || phoneDigits.endsWith('0022')) {
      throw new Error('Transient provider error');
    }

    return {
      apple: { sent: 1 },
      google: { ok: true, messageSent: true },
    };
  };

  const result = await sendWalletCampaign({
    db,
    enterpriseId: 'ent-1',
    title: 'Happy Hour Açaí',
    message: '2x selos hoje até 20h!',
    targetAudience: 'all_active',
    actorUid: 'uid-admin-1',
    baseUrl: 'https://loja.exemplo.com.br',
    nowMs,
    syncFn,
  });

  assert.equal(result.ok, true);
  assert.ok(result.campaignId);
  assert.equal(result.recipientsCount, 25);
  assert.equal(result.appleSentCount, 23);
  assert.equal(result.googleSentCount, 23);
  assert.equal(calledPhones.length, 25);
  assert.ok(maxConcurrent <= 20, `Expected maxConcurrent <= 20, got ${maxConcurrent}`);

  // Verify card lastMessage updated
  const sampleCard = db._store.get('enterprises/ent-1/loyaltyCards/91988880001');
  assert.equal(sampleCard.lastMessage, '2x selos hoje até 20h!');
  assert.equal(sampleCard.lastUpdatedAt, new Date(nowMs).toISOString());

  // Verify audit doc persisted
  const auditDoc = db._store.get(`enterprises/ent-1/walletCampaigns/${result.campaignId}`);
  assert.ok(auditDoc);
  assert.equal(auditDoc.title, 'Happy Hour Açaí');
  assert.equal(auditDoc.message, '2x selos hoje até 20h!');
  assert.equal(auditDoc.targetAudience, 'all_active');
  assert.equal(auditDoc.recipientsCount, 25);
  assert.equal(auditDoc.appleSentCount, 23);
  assert.equal(auditDoc.googleSentCount, 23);
  assert.equal(auditDoc.createdBy, 'uid-admin-1');
  assert.equal(auditDoc.sentAtMs, nowMs);
  assert.equal(auditDoc.sentAt, new Date(nowMs).toISOString());

  // Verify transactional _cooldown lock was written
  const cooldownDoc = db._store.get('enterprises/ent-1/walletCampaigns/_cooldown');
  assert.ok(cooldownDoc);
  assert.equal(cooldownDoc.lastSentAtMs, nowMs);
});

test('assertCampaignSenderRole rejects operador and allows admin, gestor and platformAdmin', () => {
  assert.throws(
    () =>
      assertCampaignSenderRole(
        { auth: { uid: 'op-1', token: { enterpriseId: 'ent-1', role: 'operador' } } },
        'ent-1'
      ),
    { code: 'permission-denied' }
  );

  assert.doesNotThrow(() =>
    assertCampaignSenderRole(
      { auth: { uid: 'adm-1', token: { enterpriseId: 'ent-1', role: 'admin' } } },
      'ent-1'
    )
  );

  assert.doesNotThrow(() =>
    assertCampaignSenderRole(
      { auth: { uid: 'ges-1', token: { enterpriseId: 'ent-1', role: 'gestor' } } },
      'ent-1'
    )
  );

  assert.doesNotThrow(() =>
    assertCampaignSenderRole(
      { auth: { uid: 'plat-1', token: { platformAdmin: true } } },
      'ent-1'
    )
  );
});
