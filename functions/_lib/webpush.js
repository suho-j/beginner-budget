/* Pure WebCrypto Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
   and shared request/payload validation for Cloudflare Pages Functions.
   Zero external dependencies; runs identically in Cloudflare Workers and Node 22. */

export const SUPABASE_URL = 'https://htarkoatahivxgzbogmx.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_bx0mPHkBtNdbYF8GUn_4Fg_TLKDEY1j';
export const MAX_NOTIFY_BODY_BYTES = 4096;
export const MAX_SUBSCRIPTIONS_PER_USER = 10;

const encoder = new TextEncoder();

export function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value) {
  if (typeof value !== 'string' || !value || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('invalid base64url value');
  }
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

function concatBytes(...chunks) {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function allowedPushEndpoint(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) {
      return false;
    }
    if (url.hostname === 'fcm.googleapis.com' && /^\/(?:fcm\/send|wp)\/.+/.test(url.pathname)) {
      return true;
    }
    if (
      (url.hostname === 'updates.push.services.mozilla.com' ||
        url.hostname.endsWith('.push.services.mozilla.com')) &&
      /^\/wpush\/v\d+\/.+/.test(url.pathname)
    ) {
      return true;
    }
    if (url.hostname === 'web.push.apple.com' && url.pathname.length > 1) {
      return true;
    }
    if (/^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname.length > 1) {
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

export function isSameOriginRequest(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (_) {
    return false;
  }
}

export function extractBearerToken(request) {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/i.exec(header.trim());
  return match ? match[1] : '';
}

function formatWon(amount) {
  return Number(amount || 0).toLocaleString('ko-KR') + '원';
}

export function buildTransactionNotification(input = {}, extras = {}) {
  const source = typeof input.source === 'string' ? input.source : 'manual';
  if (source === 'test' || input.test === true) {
    return {
      title: '스타벅스 6,500원',
      body: '테스트 알림 · 새 내역이 생기면 이렇게 알려 드려요',
      url: './',
      tag: 'beginner-budget-test'
    };
  }

  const tx = input.transaction && typeof input.transaction === 'object' ? input.transaction : null;
  if (!tx) throw new Error('거래 정보가 필요해요.');

  const type = tx.type === 'income' ? 'income' : tx.type === 'expense' ? 'expense' : '';
  if (!type) throw new Error('거래 유형이 올바르지 않아요.');

  const amount = Math.round(Number(tx.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 2147483647) {
    throw new Error('거래 금액이 올바르지 않아요.');
  }

  const category = typeof tx.category === 'string' ? tx.category.trim().slice(0, 30) : '';
  const memo = typeof tx.memo === 'string' ? tx.memo.trim().slice(0, 80) : '';
  const id = typeof tx.id === 'string' ? tx.id.trim().slice(0, 80) : '';

  const where = memo || category || (type === 'income' ? '수입' : '지출');
  const money = (type === 'income' ? '+' : '') + formatWon(amount);
  const title = `${where} ${money}`.slice(0, 100);

  const parts = [];
  if (category && category !== where) parts.push(category);
  if (source === 'recurring') parts.push('반복지출 자동 기록');
  else if (source === 'phone') parts.push('카드·결제 알림에서 기록');
  else parts.push(type === 'income' ? '수입' : '지출');
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof tx.date === 'string' ? tx.date.trim() : '');
  if (dm) parts.push(`${Number(dm[2])}월 ${Number(dm[3])}일`);

  let body = parts.join(' · ');
  const balance = Number(extras && extras.accountBalance);
  if (extras && extras.accountBalance !== null && extras.accountBalance !== undefined && Number.isFinite(balance)) {
    body += `\n케이뱅크 잔액 ${formatWon(Math.round(balance))}`;
  }

  return {
    title,
    body: body.slice(0, 200),
    url: './',
    tag: id ? `tx-${id}` : `tx-${Date.now()}`
  };
}

async function hkdfDerive(ikm, salt, info, bitLength) {
  const baseKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    baseKey,
    bitLength
  );
  return new Uint8Array(bits);
}

export async function createVapidAuthHeader({ endpoint, subject, publicKey, privateKey, nowSec }) {
  const aud = new URL(endpoint).origin;
  const exp = (typeof nowSec === 'number' ? nowSec : Math.floor(Date.now() / 1000)) + 12 * 3600;
  const pubBytes = fromBase64Url(publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('invalid VAPID public key');
  }
  const privBytes = fromBase64Url(privateKey);
  if (privBytes.length !== 32) {
    throw new Error('invalid VAPID private key');
  }

  const headerPart = toBase64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claimsPart = toBase64Url(encoder.encode(JSON.stringify({ aud, exp, sub: subject })));
  const signingInput = `${headerPart}.${claimsPart}`;

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64Url(pubBytes.slice(1, 33)),
      y: toBase64Url(pubBytes.slice(33, 65)),
      d: privateKey,
      ext: false
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      encoder.encode(signingInput)
    )
  );
  if (signature.length !== 64) {
    throw new Error('unexpected ECDSA signature length');
  }
  return `vapid t=${signingInput}.${toBase64Url(signature)}, k=${publicKey}`;
}

export async function encryptPushPayload(payloadObj, subscription) {
  const uaPublic = fromBase64Url(subscription.p256dh);
  const authSecret = fromBase64Url(subscription.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('invalid subscription p256dh');
  }
  if (authSecret.length !== 16) {
    throw new Error('invalid subscription auth');
  }

  const plaintext = encoder.encode(JSON.stringify(payloadObj));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const uaPubKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPubKey }, asKeyPair.privateKey, 256)
  );

  const keyInfo = concatBytes(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdfDerive(ecdhSecret, authSecret, keyInfo, 256);

  const cekInfo = encoder.encode('Content-Encoding: aes128gcm\0');
  const nonceInfo = encoder.encode('Content-Encoding: nonce\0');
  const cekBytes = await hkdfDerive(ikm, salt, cekInfo, 128);
  const nonce = await hkdfDerive(ikm, salt, nonceInfo, 96);

  const aesKey = await crypto.subtle.importKey('raw', cekBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const paddedPlaintext = concatBytes(plaintext, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, paddedPlaintext)
  );

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rs, new Uint8Array([asPublic.length]), asPublic);
  return concatBytes(header, ciphertext);
}

export async function buildPushRequest(payloadObj, subscription, vapid, options = {}) {
  if (!allowedPushEndpoint(subscription.endpoint)) {
    throw new Error('unsupported push endpoint');
  }
  const ttl = Number.isInteger(options.ttl) && options.ttl > 0 ? options.ttl : 86400;
  const urgency = options.urgency === 'high' ? 'high' : 'normal';
  const body = await encryptPushPayload(payloadObj, subscription);
  const authorization = await createVapidAuthHeader({
    endpoint: subscription.endpoint,
    subject: vapid.subject,
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey
  });
  return {
    endpoint: subscription.endpoint,
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: urgency
    },
    body
  };
}
