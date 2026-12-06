import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  allowedPushEndpoint,
  buildTransactionNotification,
  buildPushRequest,
  createVapidAuthHeader,
  encryptPushPayload,
  fromBase64Url,
  toBase64Url
} from '../functions/_lib/webpush.js';
import { handleConfigRequest } from '../functions/api/push/config.js';
import { handleNotifyRequest } from '../functions/api/push/notify.js';

const subtle = crypto.webcrypto.subtle;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

async function generateVapidPair() {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await subtle.exportKey('raw', kp.publicKey));
  const privJwk = await subtle.exportKey('jwk', kp.privateKey);
  return {
    publicKey: toBase64Url(pubRaw),
    privateKey: privJwk.d,
    verifyKey: kp.publicKey
  };
}

async function generateClientSubscription(endpoint = 'https://fcm.googleapis.com/fcm/send/test-device-1') {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pubRaw = new Uint8Array(await subtle.exportKey('raw', kp.publicKey));
  const auth = crypto.webcrypto.getRandomValues(new Uint8Array(16));
  return {
    endpoint,
    p256dh: toBase64Url(pubRaw),
    auth: toBase64Url(auth),
    _privateKey: kp.privateKey,
    _publicRaw: pubRaw,
    _authRaw: auth
  };
}

async function decryptAes128Gcm(body, clientSub) {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const salt = bytes.slice(0, 16);
  const rs = new DataView(bytes.buffer, bytes.byteOffset + 16, 4).getUint32(0, false);
  assert.equal(rs, 4096);
  const idLen = bytes[20];
  assert.equal(idLen, 65);
  const asPublic = bytes.slice(21, 21 + idLen);
  const ciphertext = bytes.slice(21 + idLen);

  const asPubKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asPubKey }, clientSub._privateKey, 256));

  const keyInfo = new Uint8Array(14 + 65 + 65);
  keyInfo.set(encoder.encode('WebPush: info\0'), 0);
  keyInfo.set(clientSub._publicRaw, 14);
  keyInfo.set(asPublic, 79);

  const hkdf1 = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
  const ikm = new Uint8Array(
    await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: clientSub._authRaw, info: keyInfo }, hkdf1, 256)
  );
  const hkdf2 = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const cek = new Uint8Array(
    await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: aes128gcm\0') }, hkdf2, 128)
  );
  const nonce = new Uint8Array(
    await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: nonce\0') }, hkdf2, 96)
  );
  const aesKey = await subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
  const padded = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext));
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end -= 1;
  assert.equal(padded[end], 0x02, 'RFC 8188 final record delimiter must be 0x02');
  return JSON.parse(decoder.decode(padded.slice(0, end)));
}

async function run() {
  // 1. Endpoint allowlist
  assert.equal(allowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(allowedPushEndpoint('https://fcm.googleapis.com/wp/xyz123'), true);
  assert.equal(allowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/tok'), true);
  assert.equal(allowedPushEndpoint('https://web.push.apple.com/QBS123'), true);
  assert.equal(allowedPushEndpoint('https://wns2-sg2p.notify.windows.com/w/?token=abc'), true);
  assert.equal(allowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false);
  assert.equal(allowedPushEndpoint('https://fcm.googleapis.com:8443/fcm/send/abc'), false);
  assert.equal(allowedPushEndpoint('https://evil.example.com/push/abc'), false);
  assert.equal(allowedPushEndpoint('https://web.push.apple.com/'), false);

  // 2. Notification payload formatting
  assert.deepEqual(
    buildTransactionNotification({
      source: 'manual',
      transaction: { id: 'tx-1', type: 'expense', category: '식비', amount: 12000, memo: '점심 김치찌개' }
    }),
    { title: '점심 김치찌개 12,000원', body: '식비 · 지출', url: './', tag: 'tx-tx-1' }
  );
  assert.deepEqual(
    buildTransactionNotification({
      source: 'manual',
      transaction: { id: 'tx-2', type: 'income', category: '급여', amount: 3000000, memo: '' }
    }),
    { title: '급여 +3,000,000원', body: '수입', url: './', tag: 'tx-tx-2' }
  );
  assert.deepEqual(
    buildTransactionNotification({
      source: 'recurring',
      transaction: { id: 'rec-1', type: 'expense', category: '주거', amount: 500000, memo: '월세' }
    }),
    { title: '월세 500,000원', body: '주거 · 반복지출 자동 기록', url: './', tag: 'tx-rec-1' }
  );
  assert.deepEqual(
    buildTransactionNotification({
      source: 'phone',
      transaction: { id: 'ph-1', type: 'expense', category: '생활비', amount: 24900, memo: '쿠팡' }
    }),
    { title: '쿠팡 24,900원', body: '생활비 · 카드·결제 알림에서 기록', url: './', tag: 'tx-ph-1' }
  );
  assert.equal(
    buildTransactionNotification({ source: 'manual', transaction: { id: 'd', date: '2026-12-06', type: 'expense', category: '카페', amount: 6500, memo: '스타벅스' } }).body,
    '카페 · 지출 · 12월 6일'
  );
  assert.equal(
    buildTransactionNotification(
      { source: 'phone', transaction: { id: 'k', type: 'expense', category: '생활비', amount: 24900, memo: '쿠팡' } },
      { accountBalance: 1234000 }
    ).body,
    '생활비 · 카드·결제 알림에서 기록\n케이뱅크 잔액 1,234,000원'
  );
  assert.equal(buildTransactionNotification({ source: 'test' }).tag, 'beginner-budget-test');
  assert.throws(() => buildTransactionNotification({ transaction: { type: 'expense', amount: 0 } }));

  // 3. RFC 8292 VAPID ES256 signature verification
  const vapid = await generateVapidPair();
  const authHeader = await createVapidAuthHeader({
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    subject: 'https://ggbook.pages.dev',
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
    nowSec: 1700000000
  });
  const m = /^vapid t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(authHeader);
  assert.ok(m, 'VAPID header must match RFC 8292 format');
  assert.equal(m[4], vapid.publicKey);
  assert.deepEqual(JSON.parse(decoder.decode(fromBase64Url(m[1]))), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(decoder.decode(fromBase64Url(m[2]))), {
    aud: 'https://fcm.googleapis.com',
    exp: 1700000000 + 12 * 3600,
    sub: 'https://ggbook.pages.dev'
  });
  const sigVerified = await subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    vapid.verifyKey,
    fromBase64Url(m[3]),
    encoder.encode(`${m[1]}.${m[2]}`)
  );
  assert.equal(sigVerified, true, 'VAPID ES256 JWT signature must verify');

  // 4. RFC 8291 aes128gcm round-trip encryption & decryption
  const sub = await generateClientSubscription();
  const payloadObj = { title: '새 지출 내역', body: '커피 · 식비 · 4,500원', url: './', tag: 'tx-coffee' };
  const encrypted = await encryptPushPayload(payloadObj, sub);
  const decrypted = await decryptAes128Gcm(encrypted, sub);
  assert.deepEqual(decrypted, payloadObj);

  const built = await buildPushRequest(payloadObj, sub, {
    subject: 'https://ggbook.pages.dev',
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey
  });
  assert.equal(built.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(built.headers.TTL, '86400');
  assert.deepEqual(await decryptAes128Gcm(built.body, sub), payloadObj);

  // 5. GET /api/push/config handler
  {
    const res = handleConfigRequest({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { ok: true, enabled: true, publicKey: vapid.publicKey });
    assert.equal(JSON.stringify(body).includes(vapid.privateKey), false, 'private key must never leak');

    const disabled = handleConfigRequest({});
    assert.deepEqual(await disabled.json(), { ok: true, enabled: false, publicKey: '' });
  }

  // 6. POST /api/push/notify handler: security & delivery & 410 cleanup
  const env = {
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: 'https://ggbook.pages.dev'
  };
  const validToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid.token';

  // Cross-origin rejected
  {
    const req = new Request('https://ggbook.pages.dev/api/push/notify', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', Authorization: `Bearer ${validToken}` },
      body: JSON.stringify({ source: 'test' })
    });
    const res = await handleNotifyRequest(req, env, fetch);
    assert.equal(res.status, 403);
  }

  // Missing bearer rejected
  {
    const req = new Request('https://ggbook.pages.dev/api/push/notify', {
      method: 'POST',
      headers: { Origin: 'https://ggbook.pages.dev' },
      body: JSON.stringify({ source: 'test' })
    });
    const res = await handleNotifyRequest(req, env, fetch);
    assert.equal(res.status, 401);
  }

  // Missing VAPID secrets -> 503
  {
    const req = new Request('https://ggbook.pages.dev/api/push/notify', {
      method: 'POST',
      headers: { Origin: 'https://ggbook.pages.dev', Authorization: `Bearer ${validToken}` },
      body: JSON.stringify({ source: 'test' })
    });
    const res = await handleNotifyRequest(req, {}, fetch);
    assert.equal(res.status, 503);
  }

  // End-to-end delivery + expired 410 cleanup + payload decryption
  {
    const goodSub = await generateClientSubscription('https://fcm.googleapis.com/fcm/send/good-device');
    const expiredSub = await generateClientSubscription('https://web.push.apple.com/expired-device');
    const deletedEndpoints = [];
    const deliveredPayloads = [];

    const mockFetch = async (url, init = {}) => {
      if (String(url).endsWith('/auth/v1/user')) {
        assert.equal(init.headers.Authorization, `Bearer ${validToken}`);
        return new Response(JSON.stringify({ id: 'user-uuid-1' }), { status: 200 });
      }
      if (String(url).includes('/rest/v1/push_subscriptions?select=')) {
        return new Response(
          JSON.stringify([
            { endpoint: goodSub.endpoint, p256dh: goodSub.p256dh, auth: goodSub.auth },
            { endpoint: expiredSub.endpoint, p256dh: expiredSub.p256dh, auth: expiredSub.auth }
          ]),
          { status: 200 }
        );
      }
      if (String(url).includes('/rest/v1/phone_account_balances?')) {
        assert.equal(init.headers.Authorization, `Bearer ${validToken}`);
        assert.ok(String(url).includes('environment=eq.production'));
        return new Response(JSON.stringify([{ balance_amount: 1234000 }]), { status: 200 });
      }
      if (String(url).includes('/rest/v1/push_subscriptions?endpoint=eq.') && init.method === 'DELETE') {
        deletedEndpoints.push(decodeURIComponent(String(url).split('endpoint=eq.')[1]));
        return new Response('', { status: 204 });
      }
      if (String(url) === goodSub.endpoint) {
        deliveredPayloads.push(await decryptAes128Gcm(init.body, goodSub));
        return new Response('', { status: 201 });
      }
      if (String(url) === expiredSub.endpoint) {
        return new Response('', { status: 410 });
      }
      throw new Error('unexpected fetch: ' + url);
    };

    const req = new Request('https://ggbook.pages.dev/api/push/notify', {
      method: 'POST',
      headers: {
        Origin: 'https://ggbook.pages.dev',
        Authorization: `Bearer ${validToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        source: 'manual',
        environment: 'production',
        deviceEndpoint: goodSub.endpoint,
        transaction: { id: 'tx-99', date: '2026-12-06', type: 'expense', category: '식비', amount: 8500, memo: '김밥' }
      })
    });
    const res = await handleNotifyRequest(req, env, mockFetch);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { ok: true, total: 2, sent: 1, failed: 0, expired: 1, thisDevice: 'sent' });
    assert.deepEqual(deletedEndpoints, [expiredSub.endpoint]);
    assert.deepEqual(deliveredPayloads, [
      { title: '김밥 8,500원', body: '식비 · 지출 · 12월 6일\n케이뱅크 잔액 1,234,000원', url: './', tag: 'tx-tx-99' }
    ]);
  }

  console.log('PASS: WebCrypto Web Push (RFC 8291/8292) & Pages Functions tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
