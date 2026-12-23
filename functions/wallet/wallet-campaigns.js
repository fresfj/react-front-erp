const { syncCustomerWalletPasses } = require('./wallet-provider');

// ----------------------------------------------------------------------
// Wallet Push Campaigns Engine: audience segmentation, 24h anti-spam
// cooldown lock, batched fan-out (20 per chunk with Promise.allSettled),
// and Firestore audit trail.
// ----------------------------------------------------------------------

const CAMPAIGN_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const CAMPAIGN_BATCH_SIZE = 20;
const ALLOWED_AUDIENCES = new Set(['all_active', 'near_reward', 'has_reward']);

function filterCampaignRecipients(cards, { targetAudience, stampsGoal = 10 }) {
  const list = Array.isArray(cards) ? cards : [];
  const safeGoal = Math.max(1, Math.floor(Number(stampsGoal) || 10));

  if (targetAudience === 'near_reward') {
    const threshold = Math.max(1, safeGoal - 2);
    return list.filter((card) => {
      const stamps = Math.max(0, Number(card?.stampsCount) || 0);
      const rewards = Math.max(0, Number(card?.rewardsAvailable) || 0);
      return stamps >= threshold && rewards === 0;
    });
  }

  if (targetAudience === 'has_reward') {
    return list.filter((card) => Math.max(0, Number(card?.rewardsAvailable) || 0) >= 1);
  }

  if (targetAudience === 'all_active') {
    return list.filter(
      (card) => Boolean(card?.appleSerialNumber || card?.googleObjectId || card?.phoneDigits)
    );
  }

  return [];
}

async function sendWalletCampaign({
  db,
  enterpriseId,
  title,
  message,
  targetAudience,
  actorUid = '',
  baseUrl = '',
  syncFn = syncCustomerWalletPasses,
  nowMs = Date.now(),
}) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanTitle = String(title || '').trim();
  const cleanMessage = String(message || '').trim();
  const audience = String(targetAudience || '').trim();

  if (!db || !cleanEnterprise) {
    throw new Error('db and enterpriseId are required');
  }
  if (!cleanTitle || cleanTitle.length > 60) {
    throw new Error('title must be between 1 and 60 characters');
  }
  if (!cleanMessage || cleanMessage.length > 160) {
    throw new Error('message must be between 1 and 160 characters');
  }
  if (!ALLOWED_AUDIENCES.has(audience)) {
    throw new Error('targetAudience must be all_active, near_reward, or has_reward');
  }

  const campaignsCol = db.collection(`enterprises/${cleanEnterprise}/walletCampaigns`);
  const cooldownRef = db.doc(`enterprises/${cleanEnterprise}/walletCampaigns/_cooldown`);

  // Atomically acquire 24h cooldown lock inside a transaction before dispatching pushes
  const acquireLock = async () => {
    if (typeof db.runTransaction === 'function') {
      return db.runTransaction(async (tx) => {
        const lockSnap = await tx.get(cooldownRef);
        const lockData = lockSnap && lockSnap.exists ? lockSnap.data() || {} : {};
        const lastSentAtMs = Number(lockData.lastSentAtMs) || 0;
        if (lastSentAtMs > 0 && nowMs - lastSentAtMs < CAMPAIGN_COOLDOWN_MS) {
          return {
            ok: false,
            reason: 'campaign_rate_limited',
            nextAllowedAtIso: new Date(lastSentAtMs + CAMPAIGN_COOLDOWN_MS).toISOString(),
          };
        }
        tx.set(cooldownRef, {
          lastSentAtMs: nowMs,
          lockedBy: String(actorUid || ''),
          updatedAt: new Date(nowMs).toISOString(),
        });
        return { ok: true };
      });
    }

    const lastSnap = await campaignsCol.orderBy('sentAtMs', 'desc').limit(1).get();
    if (lastSnap && !lastSnap.empty) {
      const lastData = lastSnap.docs[0].data() || {};
      const lastSentAtMs = Number(lastData.sentAtMs) || 0;
      if (lastSentAtMs > 0 && nowMs - lastSentAtMs < CAMPAIGN_COOLDOWN_MS) {
        return {
          ok: false,
          reason: 'campaign_rate_limited',
          nextAllowedAtIso: new Date(lastSentAtMs + CAMPAIGN_COOLDOWN_MS).toISOString(),
        };
      }
    }
    return { ok: true };
  };

  const lockResult = await acquireLock();
  if (!lockResult.ok) {
    return lockResult;
  }

  const [entSnap, cardsSnap] = await Promise.all([
    db.doc(`enterprises/${cleanEnterprise}`).get(),
    db.collection(`enterprises/${cleanEnterprise}/loyaltyCards`).get(),
  ]);

  const entData = entSnap?.exists ? entSnap.data() || {} : {};
  const stampsGoal = Number(entData?.onlineStore?.loyalty?.stampsGoal) || 10;

  const allCards = (cardsSnap?.docs || []).map((doc) => ({
    phoneDigits: doc.id,
    ...(doc.data() || {}),
  }));

  const recipients = filterCampaignRecipients(allCards, {
    targetAudience: audience,
    stampsGoal,
  });

  const sentAtIso = new Date(nowMs).toISOString();
  let appleSentCount = 0;
  let googleSentCount = 0;

  for (let i = 0; i < recipients.length; i += CAMPAIGN_BATCH_SIZE) {
    const chunk = recipients.slice(i, i + CAMPAIGN_BATCH_SIZE);
    const settled = await Promise.allSettled(
      chunk.map(async (card) => {
        const phone = String(card.phoneDigits || '').trim();
        await db.doc(`enterprises/${cleanEnterprise}/loyaltyCards/${phone}`).set(
          {
            lastMessage: cleanMessage,
            lastUpdatedAt: sentAtIso,
            updatedAt: sentAtIso,
          },
          { merge: true }
        );
        return syncFn({
          db,
          enterpriseId: cleanEnterprise,
          phoneDigits: phone,
          alertHeader: cleanTitle,
          alertMessage: cleanMessage,
          baseUrl,
        });
      })
    );

    for (const outcome of settled) {
      if (outcome.status !== 'fulfilled' || !outcome.value) continue;
      const syncRes = outcome.value;
      if (Number(syncRes?.apple?.sent) > 0) {
        appleSentCount += 1;
      }
      if (syncRes?.google?.ok === true || syncRes?.google?.messageSent === true) {
        googleSentCount += 1;
      }
    }
  }

  const campaignRef = campaignsCol.doc();
  const auditDoc = {
    title: cleanTitle,
    message: cleanMessage,
    targetAudience: audience,
    recipientsCount: recipients.length,
    appleSentCount,
    googleSentCount,
    createdBy: String(actorUid || ''),
    sentAt: sentAtIso,
    sentAtMs: nowMs,
  };
  await campaignRef.set(auditDoc);

  return {
    ok: true,
    campaignId: campaignRef.id,
    recipientsCount: recipients.length,
    appleSentCount,
    googleSentCount,
  };
}

module.exports = {
  CAMPAIGN_COOLDOWN_MS,
  CAMPAIGN_BATCH_SIZE,
  filterCampaignRecipients,
  sendWalletCampaign,
};
