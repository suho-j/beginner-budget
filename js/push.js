/* beginner-budget-app push.js
   Web Push(알림 2차 + 새 내역 푸시):
   - 이 기기의 푸시 구독을 켜고 끄는 UI와 순수 변환 로직.
   - 구독 정보는 Supabase push_subscriptions 테이블(본인 행만, RLS)에 저장한다.
   - VAPID 공개키가 바뀌었으면 기존 구독 키 불일치를 감지해 자동/수동 재구독한다.
   - 새 내역 추가 시 Cloudflare Pages Function(/api/push/notify)으로 푸시 발송을 요청한다. */
(function (window, document) {
  'use strict';

  // VAPID 공개키 기본값 (공개돼도 되는 값). 개인키는 Cloudflare Pages 시크릿에만 있다.
  const VAPID_PUBLIC_KEY = 'BHta315yrDu290_ZcRbxd-p_YUg1nyx_tsCPSKxEefPBHCTHIQf9PcERMPs46UvOpmKXjOdxo_z4t325Ta7qlq0';
  const TABLE = 'push_subscriptions';
  const CONFIG_ENDPOINT = '/api/push/config';
  const NOTIFY_ENDPOINT = '/api/push/notify';

  function urlBase64ToUint8Array(base64String) {
    if (typeof base64String !== 'string') return null;
    if (base64String === '') return new Uint8Array(0);
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const decode = typeof atob === 'function' ? atob
      : (window && typeof window.atob === 'function' ? window.atob : null);
    if (!decode) return null;
    let raw;
    try { raw = decode(base64); } catch (_) { return null; }
    const output = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
    return output;
  }

  function bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function toUint8Array(value) {
    if (!value) return null;
    if (value instanceof Uint8Array) return value;
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return new Uint8Array(value);
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    if (typeof value === 'string') return urlBase64ToUint8Array(value);
    return null;
  }

  function subscriptionMatchesKey(subscription, publicKey) {
    if (!subscription || typeof publicKey !== 'string' || !publicKey) return false;
    const expected = urlBase64ToUint8Array(publicKey);
    if (!expected || expected.length !== 65 || expected[0] !== 0x04) return false;
    const rawKey = subscription.options && subscription.options.applicationServerKey;
    if (!rawKey) return true;
    const actual = toUint8Array(rawKey);
    if (!actual) return false;
    return bytesEqual(actual, expected);
  }

  function isValidPublicKey(publicKey) {
    if (typeof publicKey !== 'string' || !/^[A-Za-z0-9_-]+$/.test(publicKey)) return false;
    const bytes = urlBase64ToUint8Array(publicKey);
    return Boolean(bytes && bytes.length === 65 && bytes[0] === 0x04);
  }

  function subscriptionToRow(subscription, options = {}) {
    let json = subscription;
    if (json && typeof json.toJSON === 'function') {
      try { json = json.toJSON(); } catch (_) { return null; }
    }
    if (!json || typeof json !== 'object') return null;
    const endpoint = typeof json.endpoint === 'string' ? json.endpoint : '';
    const keys = json.keys && typeof json.keys === 'object' ? json.keys : {};
    const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh : '';
    const auth = typeof keys.auth === 'string' ? keys.auth : '';
    const userId = typeof options.userId === 'string' ? options.userId : '';
    if (!userId || !p256dh || !auth) return null;
    try {
      if (new URL(endpoint).protocol !== 'https:') return null;
    } catch (_) { return null; }
    const ua = typeof options.userAgent === 'string' ? options.userAgent.trim() : '';
    return {
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      user_agent: ua ? ua.slice(0, 300) : null,
      updated_at: typeof options.now === 'string' && options.now ? options.now : new Date().toISOString()
    };
  }

  function describePushState(state = {}) {
    if (!state.supported) {
      return {
        status: 'unsupported',
        message: '이 브라우저에서는 폰 푸시를 쓸 수 없어요.',
        buttonLabel: '폰 푸시 켜기',
        buttonDisabled: true
      };
    }
    if (state.permission === 'denied') {
      return {
        status: 'denied',
        message: '알림 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.',
        buttonLabel: '폰 푸시 켜기',
        buttonDisabled: true
      };
    }
    if (state.keyMismatch) {
      return {
        status: 'resubscribe',
        message: '푸시 설정이 업데이트되었어요. 버튼을 눌러 이 기기를 다시 등록해 주세요.',
        buttonLabel: '폰 푸시 다시 켜기',
        buttonDisabled: false
      };
    }
    if (state.subscribed) {
      return {
        status: 'on',
        message: '폰 푸시가 켜져 있어요. 새 내역이 추가되면 이 기기로 알려드려요.',
        buttonLabel: '폰 푸시 끄기',
        buttonDisabled: false
      };
    }
    return {
      status: 'off',
      message: '폰 푸시가 꺼져 있어요. 켜면 새 내역 알림을 이 기기로 받을 수 있어요.',
      buttonLabel: '폰 푸시 켜기',
      buttonDisabled: false
    };
  }

  function isMissingTableError(error) {
    if (!error) return false;
    if (String(error.code || '') === '42P01') return true;
    const message = String(error.message || '');
    return /push_subscriptions/.test(message)
      && /(does not exist|could not find|not find|schema cache)/i.test(message);
  }

  function buildNotifyPayload(transaction, options = {}) {
    if (!transaction || typeof transaction !== 'object') return null;
    const type = transaction.type === 'income' ? 'income'
      : transaction.type === 'expense' ? 'expense' : '';
    const amount = Math.round(Number(transaction.amount));
    if (!type || !Number.isFinite(amount) || amount < 1) return null;
    return {
      source: typeof options.source === 'string' && options.source ? options.source : 'manual',
      environment: window.BudgetCloud && window.BudgetCloud.ENVIRONMENT ? window.BudgetCloud.ENVIRONMENT.name : '',
      transaction: {
        id: typeof transaction.id === 'string' ? transaction.id : '',
        date: typeof transaction.date === 'string' ? transaction.date : '',
        type,
        category: typeof transaction.category === 'string' ? transaction.category : '',
        amount,
        memo: typeof transaction.memo === 'string' ? transaction.memo : ''
      }
    };
  }

  const api = {
    VAPID_PUBLIC_KEY,
    CONFIG_ENDPOINT,
    NOTIFY_ENDPOINT,
    urlBase64ToUint8Array,
    isValidPublicKey,
    subscriptionMatchesKey,
    subscriptionToRow,
    describePushState,
    isMissingTableError,
    buildNotifyPayload
  };
  window.BudgetPush = api;

  /* ---------- 브라우저 UI (Node 테스트 환경에서는 건너뜀) ---------- */
  if (!document || typeof document.getElementById !== 'function') return;

  const $ = (id) => document.getElementById(id);
  const navigatorRef = typeof navigator !== 'undefined' ? navigator : null;
  let activeVapidPublicKey = VAPID_PUBLIC_KEY;
  let configLoaded = false;
  let autoResubscribeAttempted = false;
  let lastState = { supported: false, permission: 'default', subscribed: false, keyMismatch: false };
  let busy = false;

  function isSupported() {
    return Boolean(navigatorRef && 'serviceWorker' in navigatorRef
      && window && 'PushManager' in window && 'Notification' in window);
  }

  async function ensureConfigLoaded() {
    if (configLoaded) return activeVapidPublicKey;
    configLoaded = true;
    if (typeof window.fetch !== 'function') return activeVapidPublicKey;
    const protocol = window.location && window.location.protocol;
    if (protocol !== 'https:' && protocol !== 'http:') return activeVapidPublicKey;
    try {
      const res = await window.fetch(CONFIG_ENDPOINT, { headers: { Accept: 'application/json' } });
      if (!res.ok) return activeVapidPublicKey;
      const data = await res.json();
      if (data && data.enabled && isValidPublicKey(data.publicKey)) {
        activeVapidPublicKey = data.publicKey;
      }
    } catch (_) { /* 정적 로컬/오프라인 환경에서는 기본 공개키를 유지 */ }
    return activeVapidPublicKey;
  }

  // 푸시 컨트롤은 알림 패널 상단과 설정 탭 두 곳에 있다. 모두 같은 상태를 그린다.
  function pushControls() {
    if (typeof document.querySelectorAll !== 'function') return [];
    return Array.from(document.querySelectorAll('[data-push-control]'))
      .map((root) => ({
        status: root.querySelector('[data-push-status]'),
        button: root.querySelector('[data-push-toggle]'),
        testButton: root.querySelector('[data-push-test]')
      }))
      .filter((control) => control.status && control.button);
  }

  function render(messageOverride) {
    const controls = pushControls();
    if (!controls.length) return;
    const described = describePushState(lastState);
    const message = typeof messageOverride === 'string' && messageOverride
      ? messageOverride : described.message;
    const showTest = Boolean(lastState.subscribed && !lastState.keyMismatch);
    for (const control of controls) {
      control.status.textContent = message;
      control.button.textContent = described.buttonLabel;
      control.button.disabled = busy || described.buttonDisabled;
      if (control.testButton) {
        control.testButton.hidden = !showTest;
        control.testButton.disabled = busy || !showTest;
      }
    }
  }

  async function getAccessToken() {
    const cloud = window.BudgetCloud;
    const client = cloud && typeof cloud.getClient === 'function' ? cloud.getClient() : null;
    if (!client || !client.auth || typeof client.auth.getSession !== 'function') return '';
    try {
      const { data } = await client.auth.getSession();
      return data && data.session && typeof data.session.access_token === 'string'
        ? data.session.access_token : '';
    } catch (_) {
      return '';
    }
  }

  async function readState() {
    if (!isSupported()) {
      return { supported: false, permission: 'default', subscribed: false, keyMismatch: false };
    }
    await ensureConfigLoaded();
    let subscribed = false;
    let keyMismatch = false;
    try {
      const registration = await navigatorRef.serviceWorker.getRegistration();
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      if (subscription) {
        if (subscriptionMatchesKey(subscription, activeVapidPublicKey)) {
          subscribed = true;
        } else {
          keyMismatch = true;
        }
      }
    } catch (_) { /* 구독 조회 실패는 꺼짐으로 본다 */ }
    return { supported: true, permission: window.Notification.permission, subscribed, keyMismatch };
  }

  async function syncMismatchedSubscriptionIfSignedIn() {
    if (autoResubscribeAttempted || busy) return false;
    if (!lastState.keyMismatch || lastState.permission !== 'granted') return false;
    const cloud = window.BudgetCloud;
    if (!cloud || typeof cloud.currentUser !== 'function') return false;
    let user = null;
    try { user = await cloud.currentUser(); } catch (_) { return false; }
    if (!user) return false;
    autoResubscribeAttempted = true;
    await enable({ silent: true });
    return true;
  }

  async function refresh(messageOverride) {
    lastState = await readState();
    render(messageOverride);
    if (!messageOverride) {
      await syncMismatchedSubscriptionIfSignedIn();
    }
  }

  function failMessage(error) {
    if (isMissingTableError(error)) return '아직 푸시 준비가 끝나지 않았어요. 잠시 뒤 다시 시도해 주세요.';
    return '폰 푸시를 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요.';
  }

  async function enable(options = {}) {
    busy = true;
    render();
    try {
      await ensureConfigLoaded();
      const permission = options.silent && window.Notification.permission === 'granted'
        ? 'granted'
        : await window.Notification.requestPermission();
      if (permission !== 'granted') {
        busy = false;
        await refresh(permission === 'denied'
          ? '알림 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.'
          : '알림 권한을 허용해야 폰 푸시를 켤 수 있어요.');
        return;
      }
      const cloud = window.BudgetCloud;
      const user = cloud && typeof cloud.currentUser === 'function' ? await cloud.currentUser() : null;
      if (!user) {
        busy = false;
        await refresh('먼저 로그인해 주세요.');
        return;
      }
      const registration = await navigatorRef.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !subscriptionMatchesKey(subscription, activeVapidPublicKey)) {
        try {
          if (cloud.getClient()) {
            await cloud.getClient().from(TABLE).delete().eq('endpoint', subscription.endpoint);
          }
        } catch (_) { /* 이전 구독 삭제 실패는 새 구독을 막지 않는다 */ }
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(activeVapidPublicKey)
        });
      }
      const row = subscriptionToRow(subscription, { userId: user.id, userAgent: navigatorRef.userAgent });
      if (!row) throw new Error('invalid subscription');
      const result = await cloud.getClient().from(TABLE).upsert(row, { onConflict: 'endpoint' });
      if (result.error) throw result.error;
      busy = false;
      await refresh(options.silent ? undefined : '폰 푸시가 켜졌어요.');
    } catch (error) {
      busy = false;
      render(options.silent ? undefined : failMessage(error));
    }
  }

  async function disable() {
    busy = true;
    render();
    try {
      const registration = await navigatorRef.serviceWorker.getRegistration();
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      if (subscription) {
        const cloud = window.BudgetCloud;
        if (cloud && typeof cloud.getClient === 'function' && cloud.getClient()) {
          await cloud.getClient().from(TABLE).delete().eq('endpoint', subscription.endpoint);
        }
        await subscription.unsubscribe();
      }
      busy = false;
      await refresh('폰 푸시가 꺼졌어요.');
    } catch (_) {
      busy = false;
      render('폰 푸시를 끄지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    }
  }

  async function sendNotifyRequest(payload) {
    if (typeof window.fetch !== 'function') return { ok: false, skipped: true };
    const protocol = window.location && window.location.protocol;
    if (protocol !== 'https:' && protocol !== 'http:') return { ok: false, skipped: true };
    const token = await getAccessToken();
    if (!token) return { ok: false, status: 401, skipped: true };
    try {
      const res = await window.fetch(NOTIFY_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok && Boolean(data.ok), status: res.status, ...data };
    } catch (_) {
      return { ok: false, status: 0 };
    }
  }

  async function notifyNewTransaction(transaction, options = {}) {
    const payload = buildNotifyPayload(transaction, options);
    if (!payload) return { ok: false, skipped: true };
    return sendNotifyRequest(payload);
  }

  async function sendTestPush() {
    if (busy) return;
    busy = true;
    render('테스트 알림을 보내고 있어요…');
    try {
      let deviceEndpoint = '';
      try {
        const registration = await navigatorRef.serviceWorker.getRegistration();
        const current = registration ? await registration.pushManager.getSubscription() : null;
        deviceEndpoint = current && typeof current.endpoint === 'string' ? current.endpoint : '';
      } catch (_) { /* 이 기기 구독 조회 실패 시 전체 결과만 안내 */ }
      const result = await sendNotifyRequest({ source: 'test', test: true, deviceEndpoint });
      busy = false;
      const summary = result.ok ? ` (등록 기기 ${result.total}대 중 ${result.sent}대 전송)` : '';
      if (result.status === 401) {
        render('먼저 로그인해 주세요.');
      } else if (result.ok && !deviceEndpoint) {
        render('이 기기는 푸시 등록이 안 돼 있어요. 폰 푸시를 다시 켜 주세요.' + summary);
      } else if (result.ok && result.thisDevice === 'not_registered') {
        render('이 기기 등록 정보가 서버에 없어요. 폰 푸시를 껐다가 다시 켜 주세요.' + summary);
      } else if (result.ok && result.thisDevice === 'expired') {
        render('이 기기 등록이 만료돼 지웠어요. 폰 푸시를 다시 켜 주세요.' + summary);
      } else if (result.ok && typeof result.thisDevice === 'string' && result.thisDevice !== 'sent') {
        render('이 기기로 보내지 못했어요 (' + result.thisDevice + '). 폰 푸시를 다시 켜 주세요.' + summary);
      } else if (result.ok && result.thisDevice === 'sent') {
        render('이 기기로 테스트 알림을 보냈어요. 알림이 안 보이면 폰 설정에서 브라우저 앱 알림과 배터리 제한(제한 없음)을 확인해 주세요.' + summary);
      } else if (result.ok && result.sent > 0) {
        render('테스트 알림을 보냈어요. 잠시 뒤 기기 알림을 확인해 주세요.');
      } else if (result.ok && result.total === 0) {
        render('등록된 기기가 없어요. 폰 푸시를 다시 켜 주세요.');
      } else {
        render('테스트 알림을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      }
    } catch (_) {
      busy = false;
      render('테스트 알림을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    }
  }

  api.refresh = refresh;
  api.notifyNewTransaction = notifyNewTransaction;
  api.sendTestPush = sendTestPush;

  function init() {
    const controls = pushControls();
    if (!controls.length) return;
    if (isSupported()) {
      // 푸시 수신용 서비스워커 등록. 캐시는 하지 않는다(sw.js는 네트워크 기본).
      navigatorRef.serviceWorker.register('sw.js').catch(() => {});
    }
    for (const control of controls) {
      control.button.addEventListener('click', () => {
        if (busy) return;
        if (lastState.subscribed && !lastState.keyMismatch) disable();
        else enable();
      });
      if (control.testButton) {
        control.testButton.addEventListener('click', () => {
          sendTestPush();
        });
      }
    }
    const bell = $('notification-button');
    if (bell) bell.addEventListener('click', () => { refresh(); });
    refresh();
  }

  document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis, typeof document !== 'undefined' ? document : undefined);
