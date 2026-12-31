const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

const VIBRATE_PATTERN = [220, 80, 220, 80, 420];

function db() {
  return getFirestore();
}

function tableLabel(tableNumber) {
  const number = String(tableNumber || '').trim();
  return number ? `Mesa ${number}` : 'Mesa';
}

function formatAlertCopy(alert) {
  const mesa = tableLabel(alert.tableNumber);
  const type = String(alert.type || 'waiter_call');
  let title = `${mesa} está chamando o garçom`;
  if (type === 'bill_payment_online') title = `${mesa} está pagando online`;
  if (type === 'bill_payment_table') title = `${mesa} pediu a conta`;

  const body = alert.waiterName
    ? `Garçom da mesa: ${alert.waiterName}`
    : alert.customerName
      ? `Solicitante: ${alert.customerName}`
      : alert.tableArea
        ? `Área: ${alert.tableArea}`
        : 'Aguardando atendimento na mesa';

  return { title, body };
}

function memberReceivesAlert(member, waiterUid) {
  if (!member || member.active === false) return false;
  if (member.role === 'admin' || member.role === 'gestor') return true;
  if (waiterUid && member.uid === waiterUid) return true;
  const permissions =
    Array.isArray(member.permissions) && member.permissions.length > 0
      ? member.permissions
      : ['pos', 'customers', 'cash_close', 'batches_read'];
  return permissions.includes('tables') || permissions.includes('pos');
}

function readTokens(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((token) => String(token || '').trim()).filter(Boolean);
}

async function collectEnterpriseStaffTokens(enterpriseId, waiterUid) {
  const snap = await db().collection(`enterprises/${enterpriseId}/members`).get();
  const tokens = new Set();
  const owners = [];

  snap.docs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const member = { uid: docSnap.id, ...data };
    if (!memberReceivesAlert(member, waiterUid)) return;
    readTokens(data.fcmTokens).forEach((token) => {
      if (tokens.has(token)) return;
      tokens.add(token);
      owners.push({ uid: docSnap.id, token });
    });
  });

  return { tokens: [...tokens], owners };
}

async function pruneInvalidTokens(enterpriseId, owners, responses) {
  const invalidByUid = new Map();
  responses.forEach((response, index) => {
    if (response.success) return;
    const code = response.error && response.error.code;
    if (
      code !== 'messaging/invalid-registration-token' &&
      code !== 'messaging/registration-token-not-registered'
    ) {
      return;
    }
    const owner = owners[index];
    if (!owner) return;
    const list = invalidByUid.get(owner.uid) || [];
    list.push(owner.token);
    invalidByUid.set(owner.uid, list);
  });

  await Promise.all(
    [...invalidByUid.entries()].map(async ([uid, invalidTokens]) => {
      const ref = db().doc(`enterprises/${enterpriseId}/members/${uid}`);
      const snap = await ref.get();
      if (!snap.exists) return;
      const current = readTokens((snap.data() || {}).fcmTokens);
      const next = current.filter((token) => !invalidTokens.includes(token));
      await ref.set({ fcmTokens: next }, { merge: true });
    })
  );
}

function formatKitchenReadyCopy(order) {
  const mesa = tableLabel(order && order.tableNumber);
  const title = `${mesa}: pedido pronto`;
  const code = String((order && order.code) || '').trim();
  const body = code ? `Pedido #${code} pronto para entregar` : 'Pedido pronto para entregar';
  return { title, body };
}

function shouldSendKitchenReadyPush(order, previousStatus, nextStatus) {
  return (
    String((order && order.deliveryType) || '') === 'table' &&
    String(previousStatus || '') !== 'ready' &&
    String(nextStatus || '') === 'ready'
  );
}

async function sendTableAlertPush(enterpriseId, alert) {
  if (!enterpriseId || !alert || !alert.id) return { sent: 0 };

  const waiterUid = alert.waiterUid ? String(alert.waiterUid) : '';
  const { tokens, owners } = await collectEnterpriseStaffTokens(enterpriseId, waiterUid);
  if (tokens.length === 0) return { sent: 0 };

  const copy = formatAlertCopy(alert);
  const url = alert.tableId
    ? `/dashboard/pos/tables?tableId=${encodeURIComponent(String(alert.tableId))}`
    : '/dashboard/pos/tables';

  const result = await getMessaging().sendEachForMulticast({
    tokens,
    notification: {
      title: copy.title,
      body: copy.body,
    },
    data: {
      title: copy.title,
      body: copy.body,
      alertId: String(alert.id),
      tableId: String(alert.tableId || ''),
      tableNumber: String(alert.tableNumber || ''),
      type: String(alert.type || 'waiter_call'),
      url,
    },
    webpush: {
      fcmOptions: { link: url },
      notification: {
        title: copy.title,
        body: copy.body,
        icon: '/favicon/android-chrome-192x192.png',
        badge: '/favicon/android-chrome-192x192.png',
        vibrate: VIBRATE_PATTERN,
        requireInteraction: true,
        tag: String(alert.id),
      },
    },
    android: {
      priority: 'high',
      notification: {
        sound: 'default',
        channelId: 'table-alerts',
        defaultVibrateTimings: false,
        vibrateTimingsMillis: VIBRATE_PATTERN,
      },
    },
    apns: {
      headers: { 'apns-priority': '10' },
      payload: {
        aps: {
          sound: 'default',
          alert: { title: copy.title, body: copy.body },
        },
      },
    },
  });

  await pruneInvalidTokens(enterpriseId, owners, result.responses);
  return { sent: result.successCount };
}

async function sendKitchenReadyPush(enterpriseId, order) {
  if (!enterpriseId || !order || !order.id) return { sent: 0 };

  const waiterUid = order.waiterUid ? String(order.waiterUid) : '';
  const { tokens, owners } = await collectEnterpriseStaffTokens(enterpriseId, waiterUid);
  if (tokens.length === 0) return { sent: 0 };

  const copy = formatKitchenReadyCopy(order);
  const tableId = String(order.tableId || '');
  const url = tableId
    ? `/dashboard/pos/tables?tableId=${encodeURIComponent(tableId)}`
    : '/dashboard/pos/tables';
  const alertId = `ready:${String(order.id)}`;

  const result = await getMessaging().sendEachForMulticast({
    tokens,
    notification: { title: copy.title, body: copy.body },
    data: {
      title: copy.title,
      body: copy.body,
      alertId,
      orderId: String(order.id),
      tableId,
      tableNumber: String(order.tableNumber || ''),
      code: String(order.code || ''),
      type: 'kitchen_ready',
      url,
    },
    webpush: {
      fcmOptions: { link: url },
      notification: {
        title: copy.title,
        body: copy.body,
        icon: '/favicon/android-chrome-192x192.png',
        badge: '/favicon/android-chrome-192x192.png',
        vibrate: VIBRATE_PATTERN,
        requireInteraction: true,
        tag: alertId,
      },
    },
    android: {
      priority: 'high',
      notification: {
        sound: 'default',
        channelId: 'table-alerts',
        defaultVibrateTimings: false,
        vibrateTimingsMillis: VIBRATE_PATTERN,
      },
    },
    apns: {
      headers: { 'apns-priority': '10' },
      payload: {
        aps: {
          sound: 'default',
          alert: { title: copy.title, body: copy.body },
        },
      },
    },
  });

  await pruneInvalidTokens(enterpriseId, owners, result.responses);
  return { sent: result.successCount };
}

module.exports = {
  formatAlertCopy,
  formatKitchenReadyCopy,
  memberReceivesAlert,
  sendKitchenReadyPush,
  sendTableAlertPush,
  shouldSendKitchenReadyPush,
};
