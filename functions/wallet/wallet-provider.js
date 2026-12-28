const { loadPlatformWalletSecrets } = require('./wallet-secrets');
const { pushApplePassUpdatesForCard } = require('./apple-wallet-provider');
const {
  buildGoogleLoyaltyClassPayload,
  buildGoogleLoyaltyObjectPayload,
  upsertGoogleLoyaltyClass,
  upsertGoogleLoyaltyObject,
  sendGoogleWalletMessage,
} = require('./google-wallet-provider');
const { resolveStorefrontBaseUrl } = require('./storefront-url');
const onlineOrders = require('../online-orders');

// ----------------------------------------------------------------------
// Multi-Provider Wallet Orchestrator (Apple Wallet + Google Wallet;
// extensible interface ready for Samsung Wallet Partner API in Phase 2).
// ----------------------------------------------------------------------

/**
 * Non-blocking sync of a customer's native wallet passes across all enabled providers.
 * Never throws; catches per-provider errors and returns `{ apple, google }`.
 */
async function syncCustomerWalletPasses({
  db,
  enterpriseId,
  phoneDigits,
  card: providedCard = null,
  enterprise: providedEnterprise = null,
  alertHeader = '',
  alertMessage = '',
  baseUrl = '',
  deps = {},
}) {
  const result = {
    apple: { skipped: true },
    google: { skipped: true },
  };

  try {
    const cleanPhone = String(phoneDigits || providedCard?.phoneDigits || '').trim();
    if (!db || !enterpriseId || !cleanPhone) {
      return result;
    }

    const loadSecretsFn = deps.loadSecretsFn || loadPlatformWalletSecrets;
    const pushAppleFn = deps.pushApplePassUpdatesForCard || pushApplePassUpdatesForCard;
    const upsertGoogleObjFn = deps.upsertGoogleLoyaltyObject || upsertGoogleLoyaltyObject;
    const upsertGoogleClassFn = deps.upsertGoogleLoyaltyClass || upsertGoogleLoyaltyClass;
    const sendGoogleMsgFn = deps.sendGoogleWalletMessage || sendGoogleWalletMessage;

    const [secrets, entSnap, cardSnap] = await Promise.all([
      loadSecretsFn(db),
      providedEnterprise ? Promise.resolve(null) : db.doc(`enterprises/${enterpriseId}`).get(),
      providedCard
        ? Promise.resolve(null)
        : db.doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`).get(),
    ]);

    const enterprise = providedEnterprise || (entSnap?.exists ? entSnap.data() || {} : {});
    const store =
      enterprise?.onlineStore && typeof enterprise.onlineStore === 'object'
        ? enterprise.onlineStore
        : {};
    const loyaltyConfig = store.loyalty && typeof store.loyalty === 'object' ? store.loyalty : {};
    const storeName = String(
      store.storeName || enterprise?.tradeName || enterprise?.name || 'Fidelidade'
    ).trim();

    let card = providedCard || (cardSnap?.exists ? cardSnap.data() || null : null);
    if (!card) {
      return result;
    }

    const cleanAlertMessage = String(alertMessage || '').trim();
    if (cleanAlertMessage) {
      const nowIso = new Date().toISOString();
      card = {
        ...card,
        lastMessage: cleanAlertMessage,
        lastUpdatedAt: nowIso,
        updatedAt: nowIso,
      };
      try {
        await db
          .doc(`enterprises/${enterpriseId}/loyaltyCards/${cleanPhone}`)
          .set(
            {
              lastMessage: cleanAlertMessage,
              lastUpdatedAt: nowIso,
              updatedAt: nowIso,
            },
            { merge: true }
          );
      } catch (err) {
        console.warn('wallet-provider: failed to update card lastMessage:', err?.message || err);
      }
    }

    // 1. Apple Wallet (APNs silent push -> iOS fetches updated pass via PassKit Web Service)
    if (secrets?.apple?.enabled && Boolean(card.appleSerialNumber || card.appleWalletIssuedAt)) {
      try {
        result.apple = await pushAppleFn({
          db,
          enterpriseId,
          phoneDigits: cleanPhone,
          appleConfig: secrets.apple,
        });
      } catch (err) {
        result.apple = { ok: false, error: err?.message || 'apple_sync_failed' };
      }
    }

    // 2. Google Wallet (PATCH LoyaltyObject + optional TEXT_AND_NOTIFY addMessage)
    if (
      secrets?.google?.enabled &&
      secrets?.google?.issuerId &&
      secrets?.google?.serviceAccountEmail &&
      secrets?.google?.serviceAccountPrivateKeyPem &&
      card.googleObjectId &&
      card.googleWalletIssuedAt
    ) {
      try {
        const classPayload = buildGoogleLoyaltyClassPayload({
          issuerId: secrets.google.issuerId,
          enterpriseId,
          store,
          enterprise,
          loyaltyConfig,
          baseUrl: resolveStorefrontBaseUrl(),
        });
        await upsertGoogleClassFn({
          googleConfig: secrets.google,
          classPayload,
        });

        const objectPayload = buildGoogleLoyaltyObjectPayload({
          issuerId: secrets.google.issuerId,
          enterpriseId,
          card,
          loyaltyConfig,
          qrPayload: card.qrPayload,
        });
        if (String(card.googleObjectId).startsWith(`${secrets.google.issuerId}.`)) {
          objectPayload.id = String(card.googleObjectId);
        }

        const upsertRes = await upsertGoogleObjFn({
          googleConfig: secrets.google,
          objectPayload,
        });

        let messageSent = false;
        let messageResult = null;
        if (cleanAlertMessage) {
          messageResult = await sendGoogleMsgFn({
            googleConfig: secrets.google,
            objectId: objectPayload.id,
            header: String(alertHeader || storeName).trim(),
            body: cleanAlertMessage,
          });
          messageSent = Boolean(messageResult?.ok);
        }

        result.google = {
          ok: Boolean(upsertRes?.ok),
          action: upsertRes?.action || null,
          messageSent,
          messageStatus: messageResult?.status || null,
        };
      } catch (err) {
        result.google = { ok: false, error: err?.message || 'google_sync_failed' };
      }
    }

    void baseUrl;
    return result;
  } catch (err) {
    console.warn('syncCustomerWalletPasses failed:', err?.message || err);
    return result;
  }
}

// Wire non-blocking wallet pass sync hook into online-orders lifecycle
if (typeof onlineOrders?.setWalletPassSyncHook === 'function') {
  onlineOrders.setWalletPassSyncHook(syncCustomerWalletPasses);
}

module.exports = {
  syncCustomerWalletPasses,
};
