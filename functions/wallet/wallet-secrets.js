const crypto = require('node:crypto');
const forge = require('node-forge');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');

// ----------------------------------------------------------------------
// Platform Wallet Secrets Manager (platformSecrets/wallet)
// AES-256-GCM small-secret encryption, Apple .p12 / WWDR validation,
// Google Service Account validation, safe masking, and platformAdmin handlers.
// ----------------------------------------------------------------------

const WALLET_SECRETS_COLLECTION = 'platformSecrets';
const WALLET_SECRETS_DOC_ID = 'wallet';
const WALLET_SECRETS_DOC_PATH = `${WALLET_SECRETS_COLLECTION}/${WALLET_SECRETS_DOC_ID}`;

const ENC_VERSION = 'v1';
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

let _firestore;

function defaultDb() {
  if (!_firestore) {
    _firestore = getFirestore();
    try {
      _firestore.settings({ ignoreUndefinedProperties: true });
    } catch {
      // already initialized
    }
  }
  return _firestore;
}

function nowIso() {
  return new Date().toISOString();
}

function assertPlatformAdmin(request) {
  if (!request?.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  if (request.auth.token?.platformAdmin !== true) {
    throw new HttpsError('permission-denied', 'platformAdmin claim required');
  }
}

function deriveAesKey(keyHex) {
  const raw = typeof keyHex === 'string' ? keyHex.trim() : '';
  if (!raw) {
    throw new Error('Encryption keyHex is required');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

/**
 * Encrypts a small UTF-8 secret with AES-256-GCM.
 * Output format: `v1:<ivB64>:<tagB64>:<cipherB64>`.
 */
function encryptSmallSecret(plaintext, keyHex) {
  if (typeof plaintext !== 'string') {
    throw new Error('Plaintext must be a string');
  }
  const key = deriveAesKey(keyHex);
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_VERSION}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts a secret produced by `encryptSmallSecret`.
 * Throws a descriptive error if the format is invalid, key is wrong, or payload was tampered with.
 */
function decryptSmallSecret(blob, keyHex) {
  if (typeof blob !== 'string' || !blob.trim()) {
    throw new Error('Invalid encrypted secret format: expected non-empty string');
  }
  const parts = blob.trim().split(':');
  if (parts.length !== 4) {
    throw new Error('Invalid encrypted secret format: expected v1:<iv>:<tag>:<cipher>');
  }
  const [version, ivB64, tagB64, cipherB64] = parts;
  if (version !== ENC_VERSION) {
    throw new Error(`Unsupported encrypted secret version: ${version}`);
  }

  const key = deriveAesKey(keyHex);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(cipherB64, 'base64');

  if (iv.length !== GCM_IV_BYTES || tag.length !== GCM_TAG_BYTES) {
    throw new Error('Invalid encrypted secret format: malformed IV or auth tag length');
  }

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (err) {
    throw new Error(`Failed to decrypt secret (invalid key or tampered payload): ${err.message}`);
  }
}

/**
 * Parses an Apple Pass Type ID PKCS#12 (.p12) certificate and private key using node-forge.
 */
function parseAppleP12Credentials(p12Base64, p12Password) {
  const cleanedB64 = typeof p12Base64 === 'string' ? p12Base64.replace(/\s+/g, '') : '';
  if (!cleanedB64) {
    throw new Error('Apple .p12 base64 payload is required');
  }
  const password = p12Password == null ? '' : String(p12Password);

  let p12;
  try {
    const der = forge.util.decode64(cleanedB64);
    const asn1 = forge.asn1.fromDer(der);
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch (err) {
    throw new Error(`Failed to parse Apple .p12 (corrupted file or invalid password): ${err.message}`);
  }

  const shroudedBags =
    p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || [];
  const plainKeyBags =
    p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [];
  const keyBag = shroudedBags[0] || plainKeyBags[0];

  const certBags =
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];

  const keyLocalId = keyBag?.attributes?.localKeyId?.[0];
  const certBag =
    (keyLocalId
      ? certBags.find((b) => b?.attributes?.localKeyId?.[0] === keyLocalId)
      : null) ||
    certBags.find((b) => {
      const bc = b?.cert?.getExtension?.('basicConstraints');
      return !bc || !bc.cA;
    }) ||
    certBags[0];

  if (!keyBag?.key) {
    throw new Error('Apple .p12 is missing a private key');
  }
  if (!certBag?.cert) {
    throw new Error('Apple .p12 is missing a signing certificate');
  }

  const cert = certBag.cert;
  const certPem = forge.pki.certificateToPem(cert);
  const keyPem = forge.pki.privateKeyToPem(keyBag.key);

  const cnField = cert.subject?.getField?.('CN');
  const ouField = cert.subject?.getField?.('OU');
  const subjectCn = cnField?.value ? String(cnField.value) : '';
  const teamIdHint = ouField?.value ? String(ouField.value) : '';
  const notAfter = cert.validity?.notAfter;
  const validToIso = notAfter instanceof Date ? notAfter.toISOString() : '';

  return {
    certPem,
    keyPem,
    subjectCn,
    validToIso,
    teamIdHint,
  };
}

/**
 * Validates and normalizes a Google Cloud Service Account JSON (string or object).
 */
function validateGoogleServiceAccountJson(rawJsonOrObj) {
  let obj = rawJsonOrObj;
  if (typeof rawJsonOrObj === 'string') {
    const trimmed = rawJsonOrObj.trim();
    if (!trimmed) {
      throw new Error('Google Service Account JSON string is empty');
    }
    try {
      obj = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Invalid Google Service Account JSON: ${err.message}`);
    }
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('Google Service Account payload must be a JSON object');
  }

  const clientEmail = typeof obj.client_email === 'string' ? obj.client_email.trim() : '';
  if (!clientEmail || !clientEmail.includes('@')) {
    throw new Error('Invalid Google Service Account: client_email must be a valid email address');
  }

  const rawPrivateKey = typeof obj.private_key === 'string' ? obj.private_key : '';
  const privateKeyPem = rawPrivateKey.replace(/\\n/g, '\n').trim();
  if (!privateKeyPem.includes('BEGIN PRIVATE KEY')) {
    throw new Error('Invalid Google Service Account: private_key must be a PEM with BEGIN PRIVATE KEY');
  }

  try {
    crypto.createPrivateKey({ key: privateKeyPem, format: 'pem' });
  } catch (err) {
    throw new Error(`Invalid Google Service Account private_key PEM: ${err.message}`);
  }

  const projectId = typeof obj.project_id === 'string' ? obj.project_id.trim() : '';

  return {
    clientEmail,
    privateKeyPem,
    projectId,
  };
}

function normalizeWalletSecretsDoc(raw = {}) {
  const apple = raw.apple && typeof raw.apple === 'object' ? raw.apple : {};
  const google = raw.google && typeof raw.google === 'object' ? raw.google : {};
  const googlePrivateKeyPem =
    typeof google.serviceAccountPrivateKeyPem === 'string' && google.serviceAccountPrivateKeyPem
      ? google.serviceAccountPrivateKeyPem
      : typeof google.serviceAccountPrivateKey === 'string'
        ? google.serviceAccountPrivateKey
        : '';

  return {
    qrHmacSecret: typeof raw.qrHmacSecret === 'string' ? raw.qrHmacSecret.trim() : '',
    apple: {
      enabled: Boolean(apple.enabled),
      passTypeIdentifier: typeof apple.passTypeIdentifier === 'string' ? apple.passTypeIdentifier : '',
      teamIdentifier: typeof apple.teamIdentifier === 'string' ? apple.teamIdentifier : '',
      organizationName: typeof apple.organizationName === 'string' ? apple.organizationName : '',
      p12Base64: typeof apple.p12Base64 === 'string' ? apple.p12Base64 : '',
      p12Password: typeof apple.p12Password === 'string' ? apple.p12Password : '',
      wwdrCertPem: typeof apple.wwdrCertPem === 'string' ? apple.wwdrCertPem : '',
      certValidToIso: typeof apple.certValidToIso === 'string' ? apple.certValidToIso : null,
      certSubjectCn: typeof apple.certSubjectCn === 'string' ? apple.certSubjectCn : null,
      updatedAt: typeof apple.updatedAt === 'string' ? apple.updatedAt : null,
    },
    google: {
      enabled: Boolean(google.enabled),
      issuerId: typeof google.issuerId === 'string' ? google.issuerId : '',
      serviceAccountEmail: typeof google.serviceAccountEmail === 'string' ? google.serviceAccountEmail : '',
      serviceAccountPrivateKeyPem: googlePrivateKeyPem,
      projectId: typeof google.projectId === 'string' ? google.projectId : '',
      updatedAt: typeof google.updatedAt === 'string' ? google.updatedAt : null,
    },
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    updatedByUid: typeof raw.updatedByUid === 'string' ? raw.updatedByUid : null,
  };
}

/**
 * Loads `platformSecrets/wallet` from Firestore.
 * Auto-generates and persists `qrHmacSecret` (64-char hex) if missing.
 * Never fails if Apple or Google credentials are not yet configured.
 */
async function loadPlatformWalletSecrets(db) {
  const docRef = db ? db.collection(WALLET_SECRETS_COLLECTION).doc(WALLET_SECRETS_DOC_ID) : null;
  let raw = {};

  if (docRef) {
    const snap = await docRef.get();
    if (snap && snap.exists) {
      raw = snap.data() || {};
    }
  }

  const normalized = normalizeWalletSecretsDoc(raw);

  if (!normalized.qrHmacSecret) {
    if (docRef && typeof db.runTransaction === 'function') {
      const resolvedSecret = await db.runTransaction(async (tx) => {
        const txSnap = await tx.get(docRef);
        const txRaw = txSnap && txSnap.exists ? txSnap.data() || {} : {};
        const existingSecret =
          typeof txRaw.qrHmacSecret === 'string' ? txRaw.qrHmacSecret.trim() : '';
        if (existingSecret) {
          return { secret: existingSecret, updatedAt: txRaw.updatedAt || null };
        }
        const generated = crypto.randomBytes(32).toString('hex');
        const ts = nowIso();
        tx.set(docRef, { qrHmacSecret: generated, updatedAt: ts }, { merge: true });
        return { secret: generated, updatedAt: ts };
      });
      normalized.qrHmacSecret = resolvedSecret.secret;
      if (!normalized.updatedAt && resolvedSecret.updatedAt) {
        normalized.updatedAt = resolvedSecret.updatedAt;
      }
    } else {
      const generated = crypto.randomBytes(32).toString('hex');
      normalized.qrHmacSecret = generated;
      if (docRef) {
        const ts = nowIso();
        await docRef.set({ qrHmacSecret: generated, updatedAt: ts }, { merge: true });
        if (!normalized.updatedAt) {
          normalized.updatedAt = ts;
        }
      }
    }
  }

  return normalized;
}

/**
 * Masks wallet secrets for safe return to the platformAdmin UI.
 * Never includes p12Base64, p12Password, wwdrCertPem, serviceAccountPrivateKey(Pem), or qrHmacSecret.
 */
function maskWalletSecretsForClient(secrets) {
  const normalized = normalizeWalletSecretsDoc(secrets || {});
  return {
    apple: {
      enabled: normalized.apple.enabled,
      passTypeIdentifier: normalized.apple.passTypeIdentifier,
      teamIdentifier: normalized.apple.teamIdentifier,
      organizationName: normalized.apple.organizationName,
      hasP12: Boolean(normalized.apple.p12Base64),
      hasWwdr: Boolean(normalized.apple.wwdrCertPem),
      certValidToIso: normalized.apple.certValidToIso,
      certSubjectCn: normalized.apple.certSubjectCn,
      updatedAt: normalized.apple.updatedAt,
    },
    google: {
      enabled: normalized.google.enabled,
      issuerId: normalized.google.issuerId,
      serviceAccountEmail: normalized.google.serviceAccountEmail,
      hasPrivateKey: Boolean(normalized.google.serviceAccountPrivateKeyPem),
      updatedAt: normalized.google.updatedAt,
    },
    updatedAt: normalized.updatedAt,
  };
}

function validateWwdrCertPem(wwdrCertPem) {
  const trimmed = typeof wwdrCertPem === 'string' ? wwdrCertPem.trim() : '';
  if (!trimmed) {
    throw new Error('Apple WWDR certificate PEM is empty');
  }
  let cert;
  try {
    cert = forge.pki.certificateFromPem(trimmed);
  } catch (err) {
    throw new Error(`Invalid Apple WWDR certificate PEM: ${err.message}`);
  }
  const notAfter = cert.validity?.notAfter;
  const validToIso = notAfter instanceof Date ? notAfter.toISOString() : null;
  return { cert, validToIso };
}

function toBase64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function verifyGoogleServiceAccountCrypto({ clientEmail, privateKeyPem, projectId }) {
  const normalized = validateGoogleServiceAccountJson({
    client_email: clientEmail,
    private_key: privateKeyPem,
    project_id: projectId,
  });

  const privateKey = crypto.createPrivateKey({ key: normalized.privateKeyPem, format: 'pem' });
  const publicKey = crypto.createPublicKey(privateKey);

  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      iss: normalized.clientEmail,
      aud: 'google',
      typ: 'savetowallet',
      iat: nowSec,
      exp: nowSec + 300,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey);
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(signingInput, 'utf8'),
    publicKey,
    signature
  );

  if (!verified) {
    throw new Error('RS256 test JWT signature verification failed');
  }

  return normalized;
}

function createWalletSecretsHandlers(getDb = defaultDb) {
  async function getPlatformWalletSecretsStatus(request) {
    assertPlatformAdmin(request);
    const firestore = getDb();
    const secrets = await loadPlatformWalletSecrets(firestore);
    return maskWalletSecretsForClient(secrets);
  }

  async function savePlatformWalletSecrets(request) {
    assertPlatformAdmin(request);
    const firestore = getDb();
    const existing = await loadPlatformWalletSecrets(firestore);
    const data = request.data && typeof request.data === 'object' ? request.data : {};
    const now = nowIso();

    const nextApple = { ...existing.apple };
    const nextGoogle = { ...existing.google };

    if (data.apple && typeof data.apple === 'object') {
      const a = data.apple;
      if (typeof a.enabled === 'boolean') nextApple.enabled = a.enabled;
      if (typeof a.passTypeIdentifier === 'string') {
        nextApple.passTypeIdentifier = a.passTypeIdentifier.trim();
      }
      if (typeof a.teamIdentifier === 'string') {
        nextApple.teamIdentifier = a.teamIdentifier.trim();
      }
      if (typeof a.organizationName === 'string') {
        nextApple.organizationName = a.organizationName.trim();
      }

      const incomingP12 = typeof a.p12Base64 === 'string' && a.p12Base64.trim() ? a.p12Base64.replace(/\s+/g, '') : '';
      const incomingPassProvided = typeof a.p12Password === 'string' && a.p12Password.length > 0;

      if (incomingP12 || incomingPassProvided) {
        const candidateP12 = incomingP12 || nextApple.p12Base64;
        const candidatePass = incomingPassProvided ? a.p12Password : nextApple.p12Password;
        let parsed;
        try {
          parsed = parseAppleP12Credentials(candidateP12, candidatePass);
        } catch (err) {
          throw new HttpsError('invalid-argument', err.message);
        }
        nextApple.p12Base64 = candidateP12;
        nextApple.p12Password = candidatePass;
        nextApple.certValidToIso = parsed.validToIso || null;
        nextApple.certSubjectCn = parsed.subjectCn || null;
        if (!nextApple.teamIdentifier && parsed.teamIdHint) {
          nextApple.teamIdentifier = parsed.teamIdHint;
        }
      }

      if (typeof a.wwdrCertPem === 'string' && a.wwdrCertPem.trim()) {
        try {
          validateWwdrCertPem(a.wwdrCertPem);
        } catch (err) {
          throw new HttpsError('invalid-argument', err.message);
        }
        nextApple.wwdrCertPem = a.wwdrCertPem.trim();
      }

      nextApple.updatedAt = now;
    }

    if (data.google && typeof data.google === 'object') {
      const g = data.google;
      if (typeof g.enabled === 'boolean') nextGoogle.enabled = g.enabled;
      if (typeof g.issuerId === 'string') nextGoogle.issuerId = g.issuerId.trim();

      const hasServiceAccountJson =
        (typeof g.serviceAccountJson === 'string' && g.serviceAccountJson.trim().length > 0) ||
        (g.serviceAccountJson && typeof g.serviceAccountJson === 'object');

      const incomingKey =
        typeof g.serviceAccountPrivateKeyPem === 'string' && g.serviceAccountPrivateKeyPem.trim()
          ? g.serviceAccountPrivateKeyPem.trim()
          : typeof g.serviceAccountPrivateKey === 'string' && g.serviceAccountPrivateKey.trim()
            ? g.serviceAccountPrivateKey.trim()
            : '';

      if (hasServiceAccountJson) {
        let validated;
        try {
          validated = validateGoogleServiceAccountJson(g.serviceAccountJson);
        } catch (err) {
          throw new HttpsError('invalid-argument', err.message);
        }
        nextGoogle.serviceAccountEmail = validated.clientEmail;
        nextGoogle.serviceAccountPrivateKeyPem = validated.privateKeyPem;
        if (validated.projectId) {
          nextGoogle.projectId = validated.projectId;
        }
      } else if (incomingKey || (typeof g.serviceAccountEmail === 'string' && g.serviceAccountEmail.trim())) {
        const candidateEmail =
          typeof g.serviceAccountEmail === 'string' && g.serviceAccountEmail.trim()
            ? g.serviceAccountEmail.trim()
            : nextGoogle.serviceAccountEmail;
        const candidateKey = incomingKey || nextGoogle.serviceAccountPrivateKeyPem;

        if (candidateKey) {
          let validated;
          try {
            validated = validateGoogleServiceAccountJson({
              client_email: candidateEmail,
              private_key: candidateKey,
              project_id: nextGoogle.projectId,
            });
          } catch (err) {
            throw new HttpsError('invalid-argument', err.message);
          }
          nextGoogle.serviceAccountEmail = validated.clientEmail;
          nextGoogle.serviceAccountPrivateKeyPem = validated.privateKeyPem;
        } else {
          nextGoogle.serviceAccountEmail = candidateEmail;
        }
      }

      nextGoogle.updatedAt = now;
    }

    const updated = {
      qrHmacSecret: existing.qrHmacSecret,
      apple: nextApple,
      google: nextGoogle,
      updatedAt: now,
      updatedByUid: request.auth.uid,
    };

    const docRef = firestore.collection(WALLET_SECRETS_COLLECTION).doc(WALLET_SECRETS_DOC_ID);
    await docRef.set(updated, { merge: true });

    return {
      ok: true,
      status: maskWalletSecretsForClient(updated),
    };
  }

  async function testPlatformWalletSecrets(request) {
    assertPlatformAdmin(request);
    const firestore = getDb();
    const secrets = await loadPlatformWalletSecrets(firestore);
    const provider = String(request.data?.provider || '').trim().toLowerCase();

    const report = {};

    if (!provider || provider === 'apple') {
      if (!secrets.apple.p12Base64) {
        report.apple = {
          ok: false,
          detail: 'Apple .p12 certificate is not configured',
          validToIso: null,
        };
      } else {
        try {
          const parsed = parseAppleP12Credentials(secrets.apple.p12Base64, secrets.apple.p12Password);
          const expiryMs = Date.parse(parsed.validToIso);
          if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
            report.apple = {
              ok: false,
              detail: 'Apple .p12 signing certificate is expired',
              validToIso: parsed.validToIso || null,
            };
          } else if (!secrets.apple.wwdrCertPem) {
            report.apple = {
              ok: false,
              detail: 'Apple WWDR PEM certificate is not configured',
              validToIso: parsed.validToIso,
            };
          } else {
            const wwdr = validateWwdrCertPem(secrets.apple.wwdrCertPem);
            const wwdrExpiryMs = wwdr.validToIso ? Date.parse(wwdr.validToIso) : NaN;
            if (!Number.isFinite(wwdrExpiryMs) || wwdrExpiryMs <= Date.now()) {
              report.apple = {
                ok: false,
                detail: 'Apple WWDR certificate is expired',
                validToIso: parsed.validToIso,
              };
            } else {
              report.apple = {
                ok: true,
                detail: `Apple .p12 (${parsed.subjectCn || 'Pass Type ID'}) and WWDR certificates are valid`,
                validToIso: parsed.validToIso,
              };
            }
          }
        } catch (err) {
          report.apple = {
            ok: false,
            detail: err.message,
            validToIso: null,
          };
        }
      }
    }

    if (!provider || provider === 'google') {
      if (!secrets.google.serviceAccountPrivateKeyPem || !secrets.google.serviceAccountEmail) {
        report.google = {
          ok: false,
          detail: 'Google Service Account credentials are not configured',
        };
      } else {
        try {
          verifyGoogleServiceAccountCrypto({
            clientEmail: secrets.google.serviceAccountEmail,
            privateKeyPem: secrets.google.serviceAccountPrivateKeyPem,
            projectId: secrets.google.projectId,
          });
          report.google = {
            ok: true,
            detail: `Google Service Account (${secrets.google.serviceAccountEmail}) RS256 key verified`,
          };
        } catch (err) {
          report.google = {
            ok: false,
            detail: err.message,
          };
        }
      }
    }

    return report;
  }

  return {
    getPlatformWalletSecretsStatus,
    savePlatformWalletSecrets,
    testPlatformWalletSecrets,
  };
}

const handlers = createWalletSecretsHandlers();

module.exports = {
  WALLET_SECRETS_DOC_PATH,
  encryptSmallSecret,
  decryptSmallSecret,
  parseAppleP12Credentials,
  validateGoogleServiceAccountJson,
  loadPlatformWalletSecrets,
  maskWalletSecretsForClient,
  createWalletSecretsHandlers,
  handlers,
};
