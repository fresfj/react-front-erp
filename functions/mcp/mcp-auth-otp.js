const crypto = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');

// ----------------------------------------------------------------------
// MCP customer authentication: WhatsApp OTP -> short-lived scoped session
// Collections (server-only): mcpOtpChallenges, mcpCustomerSessions, mcpRateLimits
// ----------------------------------------------------------------------

const OTP_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_OTP_PER_PHONE = 3;
const MAX_OTP_PER_IP = 10;
const MAX_OTP_ATTEMPTS = 5;

// Firestore auto-ids are alphanumeric; anything else could escape the collection path.
const CHALLENGE_ID_PATTERN = /^[A-Za-z0-9]{1,64}$/;

const OTP_ERROR_MESSAGES = {
  otp_invalid: 'Código inválido. Confira os 6 dígitos recebidos no WhatsApp.',
  otp_expired: 'Código expirado ou já utilizado. Solicite um novo código.',
  otp_max_attempts: 'Limite de tentativas atingido. Solicite um novo código.',
};

function normalizeBrPhoneDigits(phone) {
  const raw = String(phone || '').replace(/\D/g, '');
  if (raw.startsWith('55') && (raw.length === 12 || raw.length === 13)) {
    return raw.slice(2);
  }
  return raw;
}

function hashSecret(value, salt = '') {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${String(value || '')}`)
    .digest('hex');
}

function verifyHashedSecret(value, expectedHex, salt = '') {
  const actual = Buffer.from(hashSecret(value, salt), 'hex');
  const expected = Buffer.from(String(expectedHex || ''), 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function toMillis(timestamp) {
  return typeof timestamp?.toMillis === 'function' ? timestamp.toMillis() : 0;
}

function evaluateRateLimitWindow(existing, nowMs, windowMs, maxCount) {
  const startedAtMs = Number(existing?.windowStartedAtMs || 0);
  if (!existing || nowMs - startedAtMs >= windowMs) {
    return { allowed: true, nextCount: 1, nextWindowStartMs: nowMs };
  }
  const count = Number(existing.count || 0);
  if (count >= maxCount) {
    return { allowed: false, nextCount: count, nextWindowStartMs: startedAtMs };
  }
  return { allowed: true, nextCount: count + 1, nextWindowStartMs: startedAtMs };
}

function evaluateOtpVerification(challenge, inputCode, nowMs = Date.now()) {
  if (!challenge || challenge.used === true) {
    return { ok: false, errorCode: 'otp_expired' };
  }
  if (Number(challenge.attempts || 0) >= MAX_OTP_ATTEMPTS) {
    return { ok: false, errorCode: 'otp_max_attempts' };
  }
  if (Number(challenge.expiresAtMs || 0) <= nowMs) {
    return { ok: false, errorCode: 'otp_expired' };
  }
  const cleanCode = String(inputCode || '').replace(/\D/g, '');
  if (!verifyHashedSecret(cleanCode, challenge.codeHash, challenge.salt)) {
    return { ok: false, errorCode: 'otp_invalid' };
  }
  return { ok: true };
}

/** Consumes all limits atomically: if any is exhausted, none is incremented. */
async function consumeRateLimits(db, limits, nowMs) {
  return db.runTransaction(async (tx) => {
    const refs = limits.map(({ key }) => db.doc(`mcpRateLimits/${key}`));
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    const verdicts = snaps.map((snap, index) =>
      evaluateRateLimitWindow(
        snap.exists ? snap.data() : null,
        nowMs,
        RATE_WINDOW_MS,
        limits[index].maxCount
      )
    );
    if (verdicts.some((verdict) => !verdict.allowed)) return false;

    verdicts.forEach((verdict, index) => {
      tx.set(refs[index], {
        count: verdict.nextCount,
        windowStartedAtMs: verdict.nextWindowStartMs,
        expiresAt: Timestamp.fromMillis(verdict.nextWindowStartMs + RATE_WINDOW_MS),
      });
    });
    return true;
  });
}

async function trySendOtp(sendWhatsappText, message) {
  try {
    const result = await sendWhatsappText(message);
    return result?.ok === true;
  } catch (err) {
    console.error('requestCustomerOtp send error:', err?.name || 'Error');
    return false;
  }
}

async function requestCustomerOtp({
  db,
  enterpriseId,
  slug,
  storeName,
  customerPhone,
  clientIp,
  sendWhatsappText,
}) {
  const phoneDigits = normalizeBrPhoneDigits(customerPhone);
  if (phoneDigits.length < 10 || phoneDigits.length > 11) {
    return {
      ok: false,
      errorCode: 'invalid_phone',
      message: 'Informe um celular brasileiro com DDD (10 ou 11 dígitos).',
    };
  }

  const nowMs = Date.now();
  const allowed = await consumeRateLimits(
    db,
    [
      {
        key: `otp_phone_${hashSecret(`${enterpriseId}:${phoneDigits}`).slice(0, 24)}`,
        maxCount: MAX_OTP_PER_PHONE,
      },
      {
        key: `otp_ip_${hashSecret(clientIp || 'unknown').slice(0, 24)}`,
        maxCount: MAX_OTP_PER_IP,
      },
    ],
    nowMs
  );
  if (!allowed) {
    return {
      ok: false,
      errorCode: 'otp_rate_limited',
      message:
        'Muitas solicitações de código em sequência. Aguarde 15 minutos ou finalize pelo link do cardápio.',
    };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');

  const sent = await trySendOtp(sendWhatsappText, {
    enterpriseId,
    phoneDigits,
    text: `Seu código de confirmação em *${storeName || 'nossa loja'}* é: *${code}*\n\nVálido por 5 minutos. Não compartilhe se você não solicitou este pedido via assistente IA.`,
  });
  if (!sent) {
    return {
      ok: false,
      errorCode: 'whatsapp_not_configured',
      message:
        'Esta loja não possui envio automático por WhatsApp ativo. Monte o carrinho com create_order_draft e envie o link de checkout 1-clique ao cliente.',
    };
  }

  const ref = db.collection('mcpOtpChallenges').doc();
  await ref.set({
    enterpriseId,
    slug,
    phoneDigits,
    codeHash: hashSecret(code, salt),
    salt,
    attempts: 0,
    used: false,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: Timestamp.fromMillis(nowMs + OTP_TTL_MS),
  });

  return {
    ok: true,
    challengeId: ref.id,
    expiresInSeconds: OTP_TTL_MS / 1000,
    channel: 'whatsapp',
  };
}

function otpFailure(errorCode) {
  return { ok: false, errorCode, message: OTP_ERROR_MESSAGES[errorCode] };
}

async function verifyCustomerOtp({ db, challengeId, code }) {
  const cleanId = String(challengeId || '').trim();
  if (!CHALLENGE_ID_PATTERN.test(cleanId)) {
    return { ok: false, errorCode: 'otp_invalid', message: 'challengeId inválido.' };
  }

  const challengeRef = db.doc(`mcpOtpChallenges/${cleanId}`);
  const sessionToken = crypto.randomBytes(24).toString('base64url');
  const sessionRef = db.doc(`mcpCustomerSessions/${hashSecret(sessionToken)}`);
  const nowMs = Date.now();

  // Challenge redemption and session creation commit together.
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(challengeRef);
    if (!snap.exists) return otpFailure('otp_expired');

    const data = snap.data() || {};
    const verdict = evaluateOtpVerification(
      { ...data, expiresAtMs: toMillis(data.expiresAt) },
      code,
      nowMs
    );
    if (!verdict.ok) {
      if (verdict.errorCode === 'otp_invalid') {
        tx.update(challengeRef, { attempts: Number(data.attempts || 0) + 1 });
      }
      return otpFailure(verdict.errorCode);
    }

    const { enterpriseId, slug, phoneDigits } = data;
    const verifiedAt = new Date(nowMs).toISOString();
    tx.update(challengeRef, { used: true, verifiedAt });
    tx.set(sessionRef, {
      enterpriseId,
      slug,
      phoneDigits,
      createdAt: verifiedAt,
      expiresAt: Timestamp.fromMillis(nowMs + SESSION_TTL_MS),
    });

    return {
      ok: true,
      sessionToken,
      expiresInSeconds: SESSION_TTL_MS / 1000,
      enterpriseId,
      slug,
      phoneDigits,
    };
  });
}

async function validateCustomerSession({ db, sessionToken, expectedEnterpriseId }) {
  const raw = String(sessionToken || '').trim();
  if (!raw) return null;

  const snap = await db.doc(`mcpCustomerSessions/${hashSecret(raw)}`).get();
  if (!snap.exists) return null;

  const data = snap.data() || {};
  if (toMillis(data.expiresAt) <= Date.now()) return null;
  if (expectedEnterpriseId && data.enterpriseId !== expectedEnterpriseId) return null;

  return {
    enterpriseId: String(data.enterpriseId),
    slug: String(data.slug),
    phoneDigits: String(data.phoneDigits),
  };
}

module.exports = {
  hashSecret,
  verifyHashedSecret,
  normalizeBrPhoneDigits,
  evaluateOtpVerification,
  evaluateRateLimitWindow,
  requestCustomerOtp,
  verifyCustomerOtp,
  validateCustomerSession,
};
