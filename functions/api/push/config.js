/* GET /api/push/config
   클라이언트가 사용할 VAPID 공개키와 푸시 발송 준비 여부를 반환한다.
   개인키(VAPID_PRIVATE_KEY)는 절대 응답에 포함하지 않는다. */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export function handleConfigRequest(env = {}) {
  const publicKey = typeof env.VAPID_PUBLIC_KEY === 'string' ? env.VAPID_PUBLIC_KEY.trim() : '';
  const hasPrivateKey = typeof env.VAPID_PRIVATE_KEY === 'string' && env.VAPID_PRIVATE_KEY.trim().length > 0;
  return json({
    ok: true,
    enabled: Boolean(publicKey && hasPrivateKey),
    publicKey: publicKey && hasPrivateKey ? publicKey : ''
  });
}

export async function onRequestGet(context) {
  return handleConfigRequest(context.env || {});
}
