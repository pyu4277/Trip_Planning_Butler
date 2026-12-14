// cebu-dday — API + 정적 자산 서빙
// ---------------------------------------------------------------------------
// GET  /api/state?trip=<id>   → KV의 trip:<id> (없으면 cebu-2027은 옛 'state' 키에서 1회 이전)
// PUT  /api/state?trip=<id>   → trip:<id>에 저장 (256KB 이하)
//                               · 새 방(없는 trip)이면 초대 코드(x-invite-code) 필수
//                               · 비밀번호가 걸린 방이면 방 비밀번호/토큰 필수
// POST /api/unlock?trip=<id>  → { password } 검증 후 세션 토큰 발급 (KV sess:<token>)
// POST /api/room-password?trip=<id> → { current, next } 방 비밀번호 설정·변경·해제
// GET  /api/room-info?trip=<id> → { exists, hasPassword, title } (잠금 화면 안내용)
// 그 외 경로                   → ASSETS(cebu-dday-static)로 전달
//
// 저장 키
//   trip:<id>          여행 문서(JSON)
//   meta:<id>          { v, alg, iter, salt, hash, ver, updatedAt } — 비밀번호 해시(서버 전용)
//   sess:<token>       { trip, ver, exp } — 잠금 해제 세션 (TTL)
//   rl:<id>:<ip>       잠금 해제 실패 횟수 (브루트포스 방지, TTL)
//   _sys:invite_code   초대 코드 (환경변수 INVITE_CODE가 있으면 그것이 우선)
// ---------------------------------------------------------------------------

const DEFAULT_TRIP = 'cebu-2027';
const TRIP_RE = /^[a-z0-9_-]{1,40}$/;
const MAX_BYTES = 256 * 1024;

const HASH_ALG = 'pbkdf2-sha256';
const HASH_ITER = 100000;          // Workers CPU 예산 안에서 쓰는 반복 횟수
const PASS_MIN = 4;
const PASS_MAX = 64;
const SESSION_TTL = 60 * 60 * 24 * 30;   // 30일
const FAIL_WINDOW_TTL = 60 * 10;         // 실패 집계 10분
const FAIL_MAX = 12;                     // 10분에 12회 실패하면 잠시 차단

const ALLOW_HEADERS = 'content-type,x-invite-code,x-room-pass,x-room-token';
const EXPOSE_HEADERS = 'x-room-locked,x-room-exists,x-room-title';

function corsHeaders(extra) {
  return Object.assign({
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,PUT,POST,OPTIONS',
    'access-control-allow-headers': ALLOW_HEADERS,
    'access-control-expose-headers': EXPOSE_HEADERS,
  }, extra || {});
}

function json(body, status, extra) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: corsHeaders(Object.assign({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    }, extra || {})),
  });
}

function preflight() {
  return new Response(null, { status: 204, headers: corsHeaders({ 'cache-control': 'no-store' }) });
}

function readTrip(url) {
  const t = (url.searchParams.get('trip') || DEFAULT_TRIP).toLowerCase();
  return TRIP_RE.test(t) ? t : null;
}

/* ---------------- 인코딩·해시 ---------------- */
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function unb64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function randHex(len) {
  const b = new Uint8Array(len);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
}
function eqSafe(a, b) {
  a = String(a == null ? '' : a);
  b = String(b == null ? '' : b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function derive(password, saltB64, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(saltB64), iterations: iter || HASH_ITER, hash: 'SHA-256' }, key, 256);
  return b64(new Uint8Array(bits));
}
async function makeMeta(password) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derive(password, salt, HASH_ITER);
  return { v: 1, alg: HASH_ALG, iter: HASH_ITER, salt: salt, hash: hash, ver: 1, updatedAt: new Date().toISOString() };
}
async function checkPassword(password, meta) {
  if (!meta || !meta.hash || !meta.salt) return false;
  const hash = await derive(password, meta.salt, meta.iter || HASH_ITER);
  return eqSafe(hash, meta.hash);
}

/* ---------------- 방 상태 ---------------- */
async function readMeta(kv, trip) {
  try {
    const raw = await kv.get('meta:' + trip);
    if (!raw) return null;
    const m = JSON.parse(raw);
    return m && m.hash ? m : null;
  } catch (e) { return null; }
}
async function readDocRaw(kv, trip) {
  let raw = await kv.get('trip:' + trip);
  if (!raw && trip === DEFAULT_TRIP) {
    const legacy = await kv.get('state');   // 예전 단일 저장 키
    if (legacy) {
      raw = legacy;
      await kv.put('trip:' + trip, legacy); // 기존 세부 디데이 데이터 보존
    }
  }
  return raw || null;
}
function docTitle(raw, trip) {
  if (raw) {
    try {
      const d = JSON.parse(raw);
      const t = d && d.cfg && (d.cfg.title || d.cfg.city);
      if (t) return String(t).slice(0, 60);
    } catch (e) { }
  }
  return trip;
}
async function issueToken(kv, trip, ver) {
  const token = randHex(32);
  const exp = Date.now() + SESSION_TTL * 1000;
  await kv.put('sess:' + token, JSON.stringify({ trip: trip, ver: ver || 1, exp: exp }), { expirationTtl: SESSION_TTL });
  return token;
}
// 방 접근 권한: 비밀번호 헤더 또는 세션 토큰
async function authorized(kv, request, url, trip, meta) {
  if (!meta) return { ok: true };
  const pass = request.headers.get('x-room-pass');
  if (pass != null && pass !== '' && await checkPassword(pass, meta)) return { ok: true, via: 'pass' };
  const token = request.headers.get('x-room-token') || url.searchParams.get('token') || '';
  if (/^[a-f0-9]{32,128}$/.test(token)) {
    let s = null;
    try { s = await kv.get('sess:' + token, 'json'); } catch (e) { s = null; }
    if (s && s.trip === trip && Number(s.ver) === Number(meta.ver) && Number(s.exp) > Date.now()) {
      return { ok: true, via: 'token' };
    }
  }
  return { ok: false };
}
async function inviteCodeFor(env, kv) {
  if (env.INVITE_CODE) return String(env.INVITE_CODE);
  try { return await kv.get('_sys:invite_code'); } catch (e) { return null; }
}
async function failCount(kv, trip, request) {
  const ip = request.headers.get('cf-connecting-ip') || 'na';
  try { return Number(await kv.get('rl:' + trip + ':' + ip)) || 0; } catch (e) { return 0; }
}
async function bumpFail(kv, trip, request) {
  const ip = request.headers.get('cf-connecting-ip') || 'na';
  const n = (await failCount(kv, trip, request)) + 1;
  try { await kv.put('rl:' + trip + ':' + ip, String(n), { expirationTtl: FAIL_WINDOW_TTL }); } catch (e) { }
  return n;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) return preflight();

    /* ---------- /api/state ---------- */
    if (url.pathname === '/api/state') {
      const kv = env.KV || env.CEBU_DDAY_KV;
      if (!kv) return json({ error: 'kv_not_bound' }, 500);
      const trip = readTrip(url);
      if (!trip) return json({ error: 'bad_trip_id' }, 400);
      const key = 'trip:' + trip;
      const meta = await readMeta(kv, trip);
      const raw = await readDocRaw(kv, trip);

      if (request.method === 'GET') {
        if (meta) {
          const auth = await authorized(kv, request, url, trip, meta);
          if (!auth.ok) {
            return json({ locked: true, hasPassword: true, title: docTitle(raw, trip), trip: trip }, 401, {
              'x-room-locked': '1', 'x-room-exists': raw ? '1' : '0',
            });
          }
        }
        return json(raw ? JSON.parse(raw) : {}, 200, {
          'x-room-locked': meta ? '1' : '0',
          'x-room-exists': raw ? '1' : '0',
        });
      }

      if (request.method === 'PUT') {
        const text = await request.text();
        if (text.length > MAX_BYTES) return json({ error: 'too_large', limit: MAX_BYTES }, 413);
        let doc;
        try { doc = JSON.parse(text); } catch (e) { return json({ error: 'bad_json' }, 400); }
        if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return json({ error: 'bad_doc' }, 400);

        const isNew = !raw;               // 아직 KV에 없는 방 = 새로 만드는 방
        if (isNew) {
          // 새 방 생성은 초대 코드 필요
          const expect = await inviteCodeFor(env, kv);
          if (!expect) return json({ error: 'invite_not_configured' }, 503);
          const given = (request.headers.get('x-invite-code') || '').trim();
          if (!given || !eqSafe(given.toUpperCase(), String(expect).trim().toUpperCase())) {
            return json({ error: 'bad_invite_code', message: '초대 코드가 필요합니다.' }, 403);
          }
        } else if (meta) {
          const auth = await authorized(kv, request, url, trip, meta);
          if (!auth.ok) return json({ locked: true, hasPassword: true }, 401, { 'x-room-locked': '1' });
        }

        // 새 방을 만들 때 함께 설정하는 비밀번호는 저장 전에 형식을 먼저 확인한다
        const rawPass = request.headers.get('x-new-room-pass');
        const newPass = isNew && rawPass ? String(rawPass) : '';
        if (newPass && (newPass.length < PASS_MIN || newPass.length > PASS_MAX)) {
          return json({ error: 'bad_password', message: '비밀번호는 ' + PASS_MIN + '~' + PASS_MAX + '자로 정해 주세요.' }, 400);
        }

        doc.updatedAt = new Date().toISOString();
        await kv.put(key, JSON.stringify(doc));

        let token = null;
        let hasPassword = !!meta;
        if (newPass) {
          const m = await makeMeta(newPass);
          await kv.put('meta:' + trip, JSON.stringify(m));
          token = await issueToken(kv, trip, m.ver);
          hasPassword = true;
        }
        return json({ ok: true, trip: trip, updatedAt: doc.updatedAt, bytes: text.length, created: isNew, hasPassword: hasPassword, token: token }, 200, {
          'x-room-locked': hasPassword ? '1' : '0', 'x-room-exists': '1',
        });
      }

      return json({ error: 'method_not_allowed' }, 405);
    }

    /* ---------- /api/unlock ---------- */
    if (url.pathname === '/api/unlock') {
      const kv = env.KV || env.CEBU_DDAY_KV;
      if (!kv) return json({ error: 'kv_not_bound' }, 500);
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      const trip = readTrip(url);
      if (!trip) return json({ error: 'bad_trip_id' }, 400);
      const meta = await readMeta(kv, trip);
      if (!meta) return json({ ok: true, hasPassword: false, token: null });
      if (await failCount(kv, trip, request) >= FAIL_MAX) {
        return json({ error: 'too_many_attempts', message: '잠시 뒤에 다시 시도해 주세요.' }, 429);
      }
      let body = {};
      try { body = await request.json(); } catch (e) { body = {}; }
      const pass = body && body.password != null ? String(body.password) : '';
      if (!pass || !await checkPassword(pass, meta)) {
        await bumpFail(kv, trip, request);
        return json({ error: 'bad_password', message: '비밀번호가 맞지 않습니다.' }, 401);
      }
      const token = await issueToken(kv, trip, meta.ver);
      return json({ ok: true, hasPassword: true, token: token });
    }

    /* ---------- /api/room-password ---------- */
    if (url.pathname === '/api/room-password') {
      const kv = env.KV || env.CEBU_DDAY_KV;
      if (!kv) return json({ error: 'kv_not_bound' }, 500);
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      const trip = readTrip(url);
      if (!trip) return json({ error: 'bad_trip_id' }, 400);
      const raw = await readDocRaw(kv, trip);
      if (!raw) return json({ error: 'room_not_found' }, 404);
      const meta = await readMeta(kv, trip);

      let body = {};
      try { body = await request.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }
      const current = body && body.current != null ? String(body.current) : '';
      const next = body && body.next != null ? String(body.next) : '';

      if (meta) {
        const auth = await authorized(kv, request, url, trip, meta);
        // 현재 비밀번호는 헤더가 아니라 본문으로도 받는다
        const passOk = current && await checkPassword(current, meta);
        if (!auth.ok && !passOk) {
          if (await failCount(kv, trip, request) >= FAIL_MAX) {
            return json({ error: 'too_many_attempts', message: '잠시 뒤에 다시 시도해 주세요.' }, 429);
          }
          await bumpFail(kv, trip, request);
          return json({ error: 'bad_password', message: '지금 쓰는 방 비밀번호가 맞지 않습니다.' }, 401);
        }
      }

      if (!next) {
        // 비밀번호 해제
        await kv.delete('meta:' + trip);
        return json({ ok: true, hasPassword: false, token: null });
      }
      if (next.length < PASS_MIN || next.length > PASS_MAX) {
        return json({ error: 'bad_password', message: '비밀번호는 ' + PASS_MIN + '~' + PASS_MAX + '자로 정해 주세요.' }, 400);
      }
      const m = await makeMeta(next);
      m.ver = (meta ? Number(meta.ver) || 1 : 0) + 1;   // 이전 세션 토큰 무효화
      await kv.put('meta:' + trip, JSON.stringify(m));
      const token = await issueToken(kv, trip, m.ver);
      return json({ ok: true, hasPassword: true, token: token });
    }

    /* ---------- /api/room-info ---------- */
    if (url.pathname === '/api/room-info') {
      const kv = env.KV || env.CEBU_DDAY_KV;
      if (!kv) return json({ error: 'kv_not_bound' }, 500);
      const trip = readTrip(url);
      if (!trip) return json({ error: 'bad_trip_id' }, 400);
      const raw = await readDocRaw(kv, trip);
      const meta = await readMeta(kv, trip);
      return json({ trip: trip, exists: !!raw, hasPassword: !!meta, title: docTitle(raw, trip) });
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    if (!out.headers.get('content-type')) out.headers.set('content-type', 'text/html; charset=utf-8');
    out.headers.set('cache-control', 'no-store');
    return out;
  },
};
