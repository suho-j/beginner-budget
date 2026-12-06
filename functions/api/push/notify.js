/* POST /api/push/notify
   새 거래(직접 입력·반복지출 확정·알림 반영) 또는 테스트 알림 요청 시
   인증된 사용자의 Supabase push_subscriptions(RLS)를 조회해 Web Push를 발송한다.
   비밀값·엔드포인트·구독 키는 로그와 응답에 절대 포함하지 않는다. */

import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  MAX_NOTIFY_BODY_BYTES,
  MAX_SUBSCRIPTIONS_PER_USER,
  allowedPushEndpoint,
  isSameOriginRequest,
  extractBearerToken,
  buildTransactionNotification,
  buildPushRequest
} from '../../_lib/webpush.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_NOTIFY_BODY_BYTES) {
    return { error: '요청 크기가 너무 커요.', status: 413 };
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_NOTIFY_BODY_BYTES) {
    return { error: '요청 크기가 너무 커요.', status: 413 };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: '요청 형식이 올바르지 않아요.', status: 400 };
    }
    return { data: parsed };
  } catch (_) {
    return { error: '요청 형식이 올바르지 않아요.', status: 400 };
  }
}

async function verifySupabaseUser(token, supabaseUrl, supabaseAnonKey, fetcher) {
  const res = await fetcher(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`
    },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  const user = await res.json();
  return user && typeof user.id === 'string' && user.id ? user : null;
}

async function fetchUserSubscriptions(token, supabaseUrl, supabaseAnonKey, fetcher) {
  const url = `${supabaseUrl}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth&order=updated_at.desc&limit=${MAX_SUBSCRIPTIONS_PER_USER}`;
  const res = await fetcher(url, {
    method: 'GET',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`
    },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error('subscription_lookup_failed');
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

const BALANCE_ENVIRONMENTS = new Set(['production', 'preview-v2']);
const BALANCE_ACCOUNT_LABEL = '생활비 계좌';

async function fetchLatestAccountBalance(token, environment, supabaseUrl, supabaseAnonKey, fetcher) {
  if (!BALANCE_ENVIRONMENTS.has(environment)) return null;
  const url =
    `${supabaseUrl}/rest/v1/phone_account_balances?select=balance_amount` +
    `&account_label=eq.${encodeURIComponent(BALANCE_ACCOUNT_LABEL)}` +
    `&environment=eq.${encodeURIComponent(environment)}` +
    '&order=captured_at.desc&limit=1';
  try {
    const res = await fetcher(url, {
      method: 'GET',
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const rows = await res.json();
    const value = Array.isArray(rows) && rows[0] ? Number(rows[0].balance_amount) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch (_) {
    return null; /* 잔액 조회 실패는 발송을 막지 않는다 */
  }
}

async function deleteExpiredSubscription(token, endpoint, supabaseUrl, supabaseAnonKey, fetcher) {
  const url = `${supabaseUrl}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`;
  try {
    const res = await fetcher(url, {
      method: 'DELETE',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`
      },
      signal: AbortSignal.timeout(8000)
    });
    await res.body?.cancel();
  } catch (_) {
    /* 만료 행 삭제 실패는 발송 응답을 막지 않는다 */
  }
}

export async function handleNotifyRequest(request, env = {}, fetcher = fetch) {
  if (!isSameOriginRequest(request)) {
    return json({ ok: false, error: '허용되지 않은 요청 출처예요.' }, 403);
  }

  const token = extractBearerToken(request);
  if (!token) {
    return json({ ok: false, error: '로그인이 필요해요.' }, 401);
  }

  const publicKey = typeof env.VAPID_PUBLIC_KEY === 'string' ? env.VAPID_PUBLIC_KEY.trim() : '';
  const privateKey = typeof env.VAPID_PRIVATE_KEY === 'string' ? env.VAPID_PRIVATE_KEY.trim() : '';
  const subject =
    typeof env.VAPID_SUBJECT === 'string' && env.VAPID_SUBJECT.trim()
      ? env.VAPID_SUBJECT.trim()
      : 'https://ggbook.pages.dev';

  if (!publicKey || !privateKey) {
    return json({ ok: false, error: '푸시 발송 설정이 아직 완료되지 않았어요.' }, 503);
  }

  const parsed = await readJsonBody(request);
  if (parsed.error) {
    return json({ ok: false, error: parsed.error }, parsed.status);
  }

  let notification;
  try {
    notification = buildTransactionNotification(parsed.data);
  } catch (error) {
    return json({ ok: false, error: error.message || '알림 내용이 올바르지 않아요.' }, 400);
  }

  const supabaseUrl = (env.SUPABASE_URL || SUPABASE_URL).replace(/\/$/, '');
  const supabaseAnonKey = env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY;

  let user;
  try {
    user = await verifySupabaseUser(token, supabaseUrl, supabaseAnonKey, fetcher);
  } catch (_) {
    return json({ ok: false, error: '로그인 상태를 확인하지 못했어요.' }, 502);
  }
  if (!user) {
    return json({ ok: false, error: '로그인이 만료되었어요. 다시 로그인해 주세요.' }, 401);
  }

  let subscriptions;
  try {
    subscriptions = await fetchUserSubscriptions(token, supabaseUrl, supabaseAnonKey, fetcher);
  } catch (_) {
    return json({ ok: false, error: '등록된 기기를 불러오지 못했어요.' }, 502);
  }

  const isTest = parsed.data.source === 'test' || parsed.data.test === true;
  if (!isTest) {
    const environment = typeof parsed.data.environment === 'string' ? parsed.data.environment : '';
    const accountBalance = await fetchLatestAccountBalance(token, environment, supabaseUrl, supabaseAnonKey, fetcher);
    if (accountBalance !== null) {
      notification = buildTransactionNotification(parsed.data, { accountBalance });
    }
  }

  let sent = 0;
  let failed = 0;
  let expired = 0;
  const vapid = { subject, publicKey, privateKey };
  const deviceEndpoint = typeof parsed.data.deviceEndpoint === 'string' ? parsed.data.deviceEndpoint : '';
  let thisDevice = deviceEndpoint
    ? (subscriptions.some(row => row && row.endpoint === deviceEndpoint) ? 'pending' : 'not_registered')
    : undefined;
  const mark = (row, value) => { if (deviceEndpoint && row && row.endpoint === deviceEndpoint) thisDevice = value; };
  // 테스트 알림은 누른 기기에만 보낸다(다른 기기로 가지 않게).
  const isTestRequest = parsed.data.source === 'test' || parsed.data.test === true;
  if (isTestRequest) {
    subscriptions = deviceEndpoint ? subscriptions.filter(row => row && row.endpoint === deviceEndpoint) : [];
  }

  for (const row of subscriptions) {
    if (
      !row ||
      !allowedPushEndpoint(row.endpoint) ||
      typeof row.p256dh !== 'string' ||
      typeof row.auth !== 'string'
    ) {
      failed += 1;
      mark(row, 'invalid');
      continue;
    }
    try {
      const pushReq = await buildPushRequest(notification, row, vapid, {
        ttl: 86400,
        urgency: 'high'
      });
      const response = await fetcher(pushReq.endpoint, {
        method: 'POST',
        headers: pushReq.headers,
        body: pushReq.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(10000)
      });
      await response.body?.cancel();
      if (response.status === 201 || response.status === 202) {
        sent += 1;
        mark(row, 'sent');
      } else if (response.status === 404 || response.status === 410) {
        expired += 1;
        mark(row, 'expired');
        await deleteExpiredSubscription(token, row.endpoint, supabaseUrl, supabaseAnonKey, fetcher);
      } else {
        failed += 1;
        mark(row, `failed_${response.status}`);
      }
    } catch (_) {
      failed += 1;
      mark(row, 'failed_network');
    }
  }

  return json({
    ok: true,
    total: subscriptions.length,
    sent,
    failed,
    expired,
    ...(thisDevice ? { thisDevice } : {})
  });
}

export async function onRequestPost(context) {
  return handleNotifyRequest(context.request, context.env || {});
}
