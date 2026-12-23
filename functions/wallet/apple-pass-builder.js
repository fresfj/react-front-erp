const crypto = require('node:crypto');
const zlib = require('node:zlib');
const forge = require('node-forge');

const { parseAppleP12Credentials } = require('./wallet-secrets');

// ----------------------------------------------------------------------
// Apple Wallet (.pkpass) Builder
// Pure-Node PKZIP 2.0 archiver, PNG fallback generator, pass.json builder,
// SHA-1 manifest.json, and PKCS#7 detached signature via node-forge.
// ----------------------------------------------------------------------

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_LOGO_BYTES = 512 * 1024;
const DEFAULT_CARD_COLOR = '#00A76F';

// Precomputed IEEE 802.3 CRC-32 lookup table (polynomial 0xedb88320)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isPngBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC);
}

function buildPngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function buildSolidPng(width, height, [r, g, b, a]) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression method
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace method

  const rowLen = 1 + width * 4;
  const rawImage = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLen;
    rawImage[rowStart] = 0; // filter type None
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 4;
      rawImage[px] = r;
      rawImage[px + 1] = g;
      rawImage[px + 2] = b;
      rawImage[px + 3] = a;
    }
  }

  const compressed = zlib.deflateSync(rawImage);
  return Buffer.concat([
    PNG_MAGIC,
    buildPngChunk('IHDR', ihdr),
    buildPngChunk('IDAT', compressed),
    buildPngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const FALLBACK_ICON_PNG_29 = buildSolidPng(29, 29, [0, 167, 111, 255]);
const FALLBACK_ICON_PNG_58 = buildSolidPng(58, 58, [0, 167, 111, 255]);

/**
 * Fetches a PNG image from `logoUrl` with a strict timeout and size cap.
 * Only accepts valid PNGs (`image/png` + PNG magic bytes, <= 512KB).
 * Never throws; returns `fallbackBuffer` (default `null`) on any failure.
 */
async function fetchPngOrFallback(
  logoUrl,
  {
    fallbackBuffer = null,
    timeoutMs = 3000,
    maxBytes = MAX_LOGO_BYTES,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  if (typeof logoUrl !== 'string' || !logoUrl.trim() || typeof fetchImpl !== 'function') {
    return fallbackBuffer;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(logoUrl.trim());
  } catch {
    return fallbackBuffer;
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    return fallbackBuffer;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(parsedUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res || !res.ok) {
      return fallbackBuffer;
    }

    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
    if (!contentType.includes('image/png')) {
      return fallbackBuffer;
    }

    const contentLengthHeader = res.headers?.get?.('content-length');
    if (contentLengthHeader != null) {
      const declaredLen = Number(contentLengthHeader);
      if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
        return fallbackBuffer;
      }
    }

    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.isBuffer(arrBuf) ? arrBuf : Buffer.from(arrBuf);
    if (buf.length === 0 || buf.length > maxBytes || !isPngBuffer(buf)) {
      return fallbackBuffer;
    }

    return buf;
  } catch {
    return fallbackBuffer;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Standard PKZIP 2.0 archive builder using built-in `node:zlib` and exact IEEE 802.3 CRC-32.
 * Each entry is `{ name: string, data: Buffer | Uint8Array | string }`.
 */
function buildZipBuffer(entries) {
  if (!Array.isArray(entries)) {
    throw new Error('ZIP entries must be an array');
  }

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const dosTime = 0x0000;
  const dosDate = 0x0021; // 1980-01-01
  const utf8Flag = 0x0800;

  for (const entry of entries) {
    const name = String(entry?.name || '');
    if (!name) {
      throw new Error('ZIP entry name is required');
    }
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data)
      ? entry.data
      : entry.data instanceof Uint8Array
        ? Buffer.from(entry.data)
        : Buffer.from(String(entry.data ?? ''), 'utf8');

    const crc = crc32(rawBuf);

    // Store (method 0) tiny files and already-compressed PNGs; deflate (method 8) the rest.
    let method = 0;
    let payloadBuf = rawBuf;
    const isAlreadyCompressed = name.toLowerCase().endsWith('.png') || isPngBuffer(rawBuf);

    if (!isAlreadyCompressed && rawBuf.length >= 64) {
      const deflated = zlib.deflateRawSync(rawBuf);
      if (deflated.length < rawBuf.length) {
        method = 8;
        payloadBuf = deflated;
      }
    }

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(utf8Flag, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payloadBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, payloadBuf);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed to extract
    centralHeader.writeUInt16LE(utf8Flag, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payloadBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    centralHeader.writeUInt32LE(0, 38); // external file attributes
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payloadBuf.length;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const part of centralParts) {
    centralDirSize += part.length;
  }

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // number of this disk
  eocd.writeUInt16LE(0, 6); // disk where central directory starts
  eocd.writeUInt16LE(entries.length, 8); // total entries on this disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(centralDirOffset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

/**
 * Converts a hex color (e.g. `#00A76F`) to Apple PassKit `rgb(r, g, b)` strings
 * and computes contrasting `foregroundColor` and `labelColor` via YIQ luminance.
 */
function hexToAppleRgb(hex) {
  let clean = typeof hex === 'string' ? hex.trim().replace(/^#/, '') : '';
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    clean = clean
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    clean = DEFAULT_CARD_COLOR.slice(1);
  }

  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);

  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  const isLight = yiq >= 128;

  return {
    backgroundColor: `rgb(${r}, ${g}, ${b})`,
    foregroundColor: isLight ? 'rgb(22, 28, 36)' : 'rgb(255, 255, 255)',
    labelColor: isLight ? 'rgb(99, 115, 129)' : 'rgb(230, 238, 245)',
  };
}

function formatBrl(value) {
  const num = Number(value) || 0;
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

function parseFiniteCoordinate(val) {
  if (val === null || val === undefined || val === '') return NaN;
  const num = Number(val);
  return Number.isFinite(num) ? num : NaN;
}

/**
 * Builds the Apple PassKit `pass.json` object for a loyalty `storeCard`.
 */
function buildApplePassJson({
  card = {},
  store = {},
  enterprise = {},
  loyaltyConfig = {},
  appleConfig = {},
  baseUrl = '',
  authToken = '',
  qrPayload = '',
}) {
  const cleanAuthToken = String(authToken || '').trim();
  if (cleanAuthToken.length < 16) {
    throw new Error('Apple PassKit authenticationToken must be at least 16 characters');
  }

  const storeName = String(
    store.storeName || enterprise.name || appleConfig.organizationName || 'Fidelidade'
  ).trim();
  const cleanBaseUrl = String(baseUrl || '').replace(/\/+$/, '');
  const serialNumber =
    String(card.appleSerialNumber || '').trim() ||
    `${String(enterprise.id || '').trim()}_${String(card.phoneDigits || '').trim()}`;

  const colors = hexToAppleRgb(loyaltyConfig.walletCardColor || DEFAULT_CARD_COLOR);
  const stampsGoal = Math.max(1, Math.floor(Number(loyaltyConfig.stampsGoal) || 10));
  const stampsCount = Math.max(0, Number(card.stampsCount) || 0);
  const pointsBalance = Math.max(0, Number(card.pointsBalance) || 0);
  const rewardsAvailable = Math.max(0, Number(card.rewardsAvailable) || 0);
  const rewardDesc = String(loyaltyConfig.rewardDescription || 'Recompensa').trim();
  const cardCode = String(card.cardCode || '').trim();
  const effectiveQr = String(qrPayload || card.qrPayload || cardCode).trim();
  const noticeMessage = String(card.lastMessage || card.lastAlertMessage || '').trim();

  const barcodeObj = {
    format: 'PKBarcodeFormatQR',
    message: effectiveQr,
    messageEncoding: 'iso-8859-1',
    altText: cardCode,
  };

  const primaryFields =
    rewardsAvailable > 0
      ? [
          {
            key: 'reward',
            label: 'RECOMPENSA DISPONÍVEL',
            value: `${rewardsAvailable}x ${rewardDesc}`,
            changeMessage: 'Você tem %@ disponível!',
          },
        ]
      : [
          {
            key: 'points',
            label: 'PONTOS',
            value: `${pointsBalance} pts`,
          },
        ];

  const auxiliaryFields = noticeMessage
    ? [
        {
          key: 'notice',
          label: 'AVISO',
          value: noticeMessage,
          changeMessage: '%@',
        },
      ]
    : [];

  const minOrderValue = Math.max(0, Number(loyaltyConfig.minOrderValue) || 0);
  const rulesParts = [
    `Acumule ${stampsGoal} selos para ganhar: ${rewardDesc}.`,
    minOrderValue > 0 ? `Pedido mínimo elegível: ${formatBrl(minOrderValue)}.` : '',
  ].filter(Boolean);

  const backFields = [
    {
      key: 'rules',
      label: 'REGRAS DO PROGRAMA',
      value: rulesParts.join(' '),
    },
  ];

  if (store.slug && cleanBaseUrl) {
    backFields.push({
      key: 'storeLink',
      label: 'LOJA ONLINE',
      value: `${cleanBaseUrl}/p/${store.slug}?utm_source=apple_wallet`,
    });
  }

  const whatsappContact = String(
    store.whatsappNumber || store.whatsapp || store.phone || enterprise.phone || ''
  ).trim();
  if (whatsappContact) {
    backFields.push({
      key: 'whatsapp',
      label: 'WHATSAPP DA LOJA',
      value: whatsappContact,
    });
  }

  const passJson = {
    formatVersion: 1,
    passTypeIdentifier: String(appleConfig.passTypeIdentifier || '').trim(),
    teamIdentifier: String(appleConfig.teamIdentifier || '').trim(),
    serialNumber,
    organizationName: storeName,
    description: `Cartão Fidelidade - ${storeName}`,
    webServiceURL: `${cleanBaseUrl}/wallet/apple`,
    authenticationToken: cleanAuthToken,
    backgroundColor: colors.backgroundColor,
    foregroundColor: colors.foregroundColor,
    labelColor: colors.labelColor,
    logoText: storeName,
    barcode: barcodeObj,
    barcodes: [barcodeObj],
    storeCard: {
      headerFields: [
        {
          key: 'stamps',
          label: 'SELOS',
          value: `${stampsCount}/${stampsGoal}`,
          changeMessage: 'Seus selos mudaram para %@!',
        },
      ],
      primaryFields,
      secondaryFields: [
        {
          key: 'customer',
          label: 'CLIENTE',
          value: String(card.customerName || 'Cliente').trim() || 'Cliente',
        },
        {
          key: 'code',
          label: 'CÓDIGO',
          value: cardCode,
        },
      ],
      auxiliaryFields,
      backFields,
    },
  };

  const lat = parseFiniteCoordinate(store.deliveryArea?.originLat);
  const lng = parseFiniteCoordinate(store.deliveryArea?.originLng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const proximityMessage =
      String(loyaltyConfig.walletProximityMessage || '').trim() ||
      `Você está perto da ${storeName}! Mostre seu cartão e acumule selos.`;
    passJson.locations = [
      {
        latitude: lat,
        longitude: lng,
        relevantText: proximityMessage,
      },
    ];
    passJson.maxDistance = 150;
  }

  return passJson;
}

/**
 * Computes lowercase hex SHA-1 for every file in `filesMap` (`Map` or plain object)
 * and returns a UTF-8 `Buffer` of `JSON.stringify(manifest)`.
 */
function buildManifestJson(filesMap) {
  const manifest = {};
  const entries = filesMap instanceof Map ? Array.from(filesMap.entries()) : Object.entries(filesMap || {});

  for (const [fileName, data] of entries) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    manifest[fileName] = crypto.createHash('sha1').update(buf).digest('hex');
  }

  return Buffer.from(JSON.stringify(manifest), 'utf8');
}

/**
 * Creates a detached PKCS#7 (DER) signature over `manifestBuffer` using `node-forge`.
 */
function signManifestPkcs7(manifestBuffer, { certPem, keyPem, wwdrCertPem } = {}) {
  if (!Buffer.isBuffer(manifestBuffer)) {
    throw new Error('manifestBuffer must be a Buffer');
  }
  if (!certPem || !keyPem) {
    throw new Error('certPem and keyPem are required to sign Apple pass manifest');
  }

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifestBuffer.toString('binary'));

  const signerCert = forge.pki.certificateFromPem(certPem);
  const signerKey = forge.pki.privateKeyFromPem(keyPem);

  p7.addCertificate(signerCert);
  if (typeof wwdrCertPem === 'string' && wwdrCertPem.trim()) {
    p7.addCertificate(forge.pki.certificateFromPem(wwdrCertPem.trim()));
  }

  p7.addSigner({
    key: signerKey,
    certificate: signerCert,
    digestAlgorithm: forge.pki.oids.sha1,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });

  p7.sign({ detached: true });

  const derBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return Buffer.from(derBytes, 'binary');
}

/**
 * Builds a complete, signed `.pkpass` ZIP buffer ready to serve with
 * `Content-Type: application/vnd.apple.pkpass`.
 */
async function buildSignedPkpassBuffer({
  card,
  store,
  enterprise,
  loyaltyConfig,
  appleConfig = {},
  baseUrl,
  authToken,
  qrPayload,
  logoPngBuffer = null,
  certPem = '',
  keyPem = '',
  wwdrCertPem = '',
}) {
  let resolvedCertPem = certPem;
  let resolvedKeyPem = keyPem;

  if (!resolvedCertPem || !resolvedKeyPem) {
    const parsed = parseAppleP12Credentials(appleConfig.p12Base64, appleConfig.p12Password);
    resolvedCertPem = parsed.certPem;
    resolvedKeyPem = parsed.keyPem;
  }

  const resolvedWwdrPem = wwdrCertPem || appleConfig.wwdrCertPem || '';

  const passJson = buildApplePassJson({
    card,
    store,
    enterprise,
    loyaltyConfig,
    appleConfig,
    baseUrl,
    authToken,
    qrPayload,
  });

  const filesMap = new Map();
  filesMap.set('pass.json', Buffer.from(JSON.stringify(passJson), 'utf8'));
  filesMap.set('icon.png', FALLBACK_ICON_PNG_29);
  filesMap.set('icon@2x.png', FALLBACK_ICON_PNG_58);

  if (isPngBuffer(logoPngBuffer)) {
    filesMap.set('logo.png', logoPngBuffer);
    filesMap.set('logo@2x.png', logoPngBuffer);
  }

  const manifestBuffer = buildManifestJson(filesMap);
  const signatureBuffer = signManifestPkcs7(manifestBuffer, {
    certPem: resolvedCertPem,
    keyPem: resolvedKeyPem,
    wwdrCertPem: resolvedWwdrPem,
  });

  const zipEntries = [];
  for (const [name, data] of filesMap.entries()) {
    zipEntries.push({ name, data });
  }
  zipEntries.push({ name: 'manifest.json', data: manifestBuffer });
  zipEntries.push({ name: 'signature', data: signatureBuffer });

  return buildZipBuffer(zipEntries);
}

module.exports = {
  FALLBACK_ICON_PNG_29,
  FALLBACK_ICON_PNG_58,
  buildZipBuffer,
  fetchPngOrFallback,
  hexToAppleRgb,
  buildApplePassJson,
  buildManifestJson,
  signManifestPkcs7,
  buildSignedPkpassBuffer,
};
