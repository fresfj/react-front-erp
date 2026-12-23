const http2 = require('node:http2');

// ----------------------------------------------------------------------
// Apple Push Notification service (APNs) HTTP/2 client for PassKit updates
// ----------------------------------------------------------------------

const DEFAULT_APNS_HOST = 'https://api.push.apple.com';

/**
 * Sends a silent PassKit update push via APNs HTTP/2 (`POST /3/device/<pushToken>`).
 * Always closes the HTTP/2 session cleanly to avoid hanging handles.
 */
function sendApnsPassUpdate({
  pushToken,
  passTypeIdentifier,
  certPem,
  keyPem,
  host = DEFAULT_APNS_HOST,
  timeoutMs = 8000,
}) {
  return new Promise((resolve) => {
    const cleanToken = String(pushToken || '').trim();
    const cleanTopic = String(passTypeIdentifier || '').trim();

    if (!cleanToken || !cleanTopic || !certPem || !keyPem) {
      resolve({
        ok: false,
        status: 0,
        unregistered: false,
        reason: 'missing_apns_parameters',
      });
      return;
    }

    let settled = false;
    let client = null;

    function finish(result, destroy = false) {
      if (settled) return;
      settled = true;
      if (client) {
        try {
          if (destroy || client.destroyed) {
            client.destroy();
          } else {
            client.close();
          }
        } catch {
          // ignore close errors
        }
      }
      resolve(result);
    }

    try {
      client = http2.connect(host, {
        cert: certPem,
        key: keyPem,
      });
    } catch (err) {
      finish(
        {
          ok: false,
          status: 0,
          unregistered: false,
          reason: err?.message || 'apns_connect_failed',
        },
        true
      );
      return;
    }

    client.on('error', (err) => {
      finish(
        {
          ok: false,
          status: 0,
          unregistered: false,
          reason: err?.message || 'apns_session_error',
        },
        true
      );
    });

    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${encodeURIComponent(cleanToken)}`,
      'apns-topic': cleanTopic,
      'apns-push-type': 'background',
      'apns-priority': '5',
      'content-type': 'application/json',
    });

    let status = 0;
    const chunks = [];

    req.setTimeout(timeoutMs, () => {
      try {
        req.close(http2.constants.NGHTTP2_CANCEL);
      } catch {
        // ignore
      }
      finish(
        {
          ok: false,
          status: 0,
          unregistered: false,
          reason: 'timeout',
        },
        true
      );
    });

    req.on('response', (headers) => {
      status = Number(headers[':status']) || 0;
    });

    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    req.on('end', () => {
      let reason = '';
      if (chunks.length > 0) {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (parsed && typeof parsed.reason === 'string') {
            reason = parsed.reason;
          }
        } catch {
          // ignore non-JSON body
        }
      }

      const unregistered =
        status === 410 || reason === 'Unregistered' || reason === 'BadDeviceToken';

      finish({
        ok: status === 200,
        status,
        unregistered,
        reason,
      });
    });

    req.on('error', (err) => {
      finish(
        {
          ok: false,
          status,
          unregistered: false,
          reason: err?.message || 'apns_request_error',
        },
        true
      );
    });

    req.end('{}');
  });
}

module.exports = {
  DEFAULT_APNS_HOST,
  sendApnsPassUpdate,
};
