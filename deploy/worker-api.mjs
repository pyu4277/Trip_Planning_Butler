// cebu-dday — API + 정적 자산 서빙
// GET  /api/state?trip=<id>  → KV의 trip:<id> (없으면 cebu-2027은 옛 'state' 키에서 1회 이전)
// PUT  /api/state?trip=<id>  → trip:<id>에 저장 (256KB 이하)
// 그 외 경로                → ASSETS(cebu-dday-static)로 전달

const DEFAULT_TRIP = 'cebu-2027';
const TRIP_RE = /^[a-z0-9_-]{1,40}$/;
const MAX_BYTES = 256 * 1024;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,PUT,OPTIONS',
      'access-control-allow-headers': 'content-type',
    },
  });
}

function readTrip(url) {
  const t = (url.searchParams.get('trip') || DEFAULT_TRIP).toLowerCase();
  return TRIP_RE.test(t) ? t : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/state') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET,PUT,OPTIONS',
            'access-control-allow-headers': 'content-type',
          },
        });
      }
      const kv = env.KV || env.CEBU_DDAY_KV;
      if (!kv) return json({ error: 'kv_not_bound' }, 500);
      const trip = readTrip(url);
      if (!trip) return json({ error: 'bad_trip_id' }, 400);
      const key = 'trip:' + trip;

      if (request.method === 'GET') {
        let raw = await kv.get(key);
        if (!raw && trip === DEFAULT_TRIP) {
          const legacy = await kv.get('state'); // 예전 단일 저장 키
          if (legacy) {
            raw = legacy;
            await kv.put(key, legacy); // 기존 세부 디데이 데이터 보존
          }
        }
        return json(raw ? JSON.parse(raw) : {});
      }

      if (request.method === 'PUT') {
        const text = await request.text();
        if (text.length > MAX_BYTES) return json({ error: 'too_large', limit: MAX_BYTES }, 413);
        let doc;
        try { doc = JSON.parse(text); } catch (e) { return json({ error: 'bad_json' }, 400); }
        if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return json({ error: 'bad_doc' }, 400);
        doc.updatedAt = new Date().toISOString();
        await kv.put(key, JSON.stringify(doc));
        return json({ ok: true, trip: trip, updatedAt: doc.updatedAt, bytes: text.length });
      }

      return json({ error: 'method_not_allowed' }, 405);
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    if (!out.headers.get('content-type')) out.headers.set('content-type', 'text/html; charset=utf-8');
    out.headers.set('cache-control', 'no-store');
    return out;
  },
};
