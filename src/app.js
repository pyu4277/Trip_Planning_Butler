/* ============================================================
   여행 디데이 + 가이드 (app.js)
   방(trip) 분리 · 설정 자유화 · AI 초안 · 일정/가계부/준비물/자료실
   ============================================================ */
(function () {
  'use strict';
  var TD = window.TRIPDATA;
  var DEFAULT_TRIP = 'cebu-2027';
  var API = '/api/state';
  var UNLOCK_API = '/api/unlock';
  var ROOMPASS_API = '/api/room-password';

  /* ---------------- 기본 유틸 ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nf(n) { n = Number(n) || 0; return Math.round(n).toLocaleString('ko-KR'); }
  function nfd(n) { n = Number(n) || 0; return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }); }
  function won(n) { return '₩' + nf(n); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function clamp(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) : s; }
  // contenteditable 값 정리: 줄끝 공백/마지막 빈 줄 제거
  function trimTxt(s) { return String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/[ \t]+$/gm, '').replace(/\n+$/, ''); }

  function tripFromUrl() {
    var p = new URLSearchParams(location.search);
    var t = (p.get('trip') || DEFAULT_TRIP).toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 40);
    return t || DEFAULT_TRIP;
  }
  function slugify(s) {
    return String(s || '').toLowerCase()
      .replace(/[\s]+/g, '-')
      .replace(/[^a-z0-9가-힣_-]/g, '')
      .replace(/[가-힣]+/g, function (m) { return m; })
      .slice(0, 30) || 'trip';
  }

  /* ---------------- 통화 변환 ---------------- */
  function curInfo(cfg) { return TD.CURRENCIES[cfg.currency] || { name: cfg.currency, sym: cfg.currency, unit: 1 }; }
  function toKRW(local, cfg) {
    var c = curInfo(cfg);
    return (Number(local) || 0) / (c.unit || 1) * (Number(cfg.rate) || 1);
  }
  function fromKRW(krw, cfg) {
    var c = curInfo(cfg);
    var r = Number(cfg.rate) || 1;
    return (Number(krw) || 0) / r * (c.unit || 1);
  }
  function rateLabel(cfg) {
    if (cfg.currency === 'KRW') return '원화(KRW)';
    var c = curInfo(cfg);
    var u = c.unit || 1;
    return (u > 1 ? u + ' ' : '1 ') + cfg.currency + ' = ' + nfd(cfg.rate) + '원';
  }

  /* ---------------- 시간대 ---------------- */
  var TZ_LIST = ['Asia/Seoul', 'Asia/Tokyo', 'Asia/Manila', 'Asia/Kuching', 'Asia/Kuala_Lumpur', 'Asia/Bangkok', 'Asia/Ho_Chi_Minh', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Taipei', 'Asia/Singapore', 'Asia/Hong_Kong', 'Asia/Macau', 'Asia/Shanghai', 'Pacific/Guam', 'Pacific/Honolulu', 'America/Los_Angeles', 'America/New_York', 'Europe/Paris', 'Europe/London', 'Australia/Sydney', 'Asia/Dubai'];
  function timeIn(tz, d) {
    try {
      return new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: tz }).format(d || new Date());
    } catch (e) {
      return new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d || new Date());
    }
  }
  function tzDiffHours(tzA, tzB, d) {
    try {
      var dt = d || new Date();
      function off(tz) {
        var s = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(dt).filter(function (p) { return p.type === 'timeZoneName'; })[0];
        var m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(s ? s.value : '');
        if (!m) return 0;
        var h = Number(m[2]) + Number(m[3] || 0) / 60;
        return m[1] === '-' ? -h : h;
      }
      return off(tzB) - off(tzA);
    } catch (e) { return 0; }
  }
  function diffLabel(h) {
    var v = Math.abs(h);
    var txt = (v % 1 === 0 ? v : v.toFixed(1)) + '시간';
    if (h === 0) return '시차 없음';
    return (h > 0 ? '현지가 ' : '현지가 ') + txt + (h > 0 ? ' 빠름' : ' 느림');
  }

  /* ---------------- 문서 만들기 ---------------- */
  function nowISO() { return new Date().toISOString(); }

  function baseCfg(tripId) {
    var inf = TD.inferSettings(tripId.replace(/[-_]/g, ' '));
    var start = TD.addDays(todayStr(), 30);
    return {
      tripId: tripId,
      title: inf.isKnown ? (inf.city + ' 여행') : '새 여행',
      city: inf.isKnown ? inf.city : '',
      country: inf.isKnown ? inf.country : '',
      region: '',
      fromCode: inf.fromCode || 'ICN',
      toCode: inf.toCode || '',
      start: start,
      end: TD.addDays(start, 3),
      currency: inf.isKnown ? inf.currency : 'KRW',
      rate: inf.isKnown ? inf.rate : 1,
      tz: inf.isKnown ? inf.tz : 'Asia/Seoul',
      homeTz: 'Asia/Seoul',
      party: 'family',
      tickets: [{ id: TD.id('t'), label: '나', pax: '', accent: 'coral', date: start, note: '' }],
      generated: false
    };
  }

  var REC_LABELS = ['일행', '일정', '예약', '준비', '기준', '진행'];
  function makeRecord(vals) {
    return REC_LABELS.map(function (label, i) {
      return { k: 'r' + i, label: label, value: (vals && vals[i]) || '' };
    });
  }

  function newDoc(tripId, cfg) {
    cfg = cfg || baseCfg(tripId);
    var doc = {
      v: 2,
      cfg: cfg,
      record: makeRecord([
        cfg.party ? (TD.PARTY[cfg.party] || {}).label || '' : '',
        TD.prettyDate(cfg.start) + ' ~ ' + TD.prettyDate(cfg.end) + ' / ' + Math.max(0, TD.daysBetween(cfg.start, cfg.end)) + '박 ' + (Math.max(0, TD.daysBetween(cfg.start, cfg.end)) + 1) + '일',
        '', '', '', ''
      ]),
      memo: '',
      schedule: skeleton(cfg),
      checklist: [{ id: 1, name: '나', data: TD.buildChecklist(cfg) }],
      currentUser: 1,
      archive: { memos: [] },
      updatedAt: nowISO()
    };
    return doc;
  }

  // 새 방의 최소 골격: D-Day 준비 + Day1 출발 + Day2 도착
  function skeleton(cfg) {
    var out = [];
    var mk = function (day, date, t, title, loc, desc, tips) {
      out.push({ id: TD.id('s'), day: day, date: date, time: t, title: title, location: loc, description: desc, details: tips || [], guideTitle: '', guideContent: '', expenses: [] });
    };
    mk('D-Day', TD.addDays(cfg.start, -1), '20:00', '짐 싸기 · 서류 확인', '집', '체크리스트를 열어 준비물을 확인하고 여권·항공권을 챙깁니다.', ['여권 유효기간 6개월', 'eSIM·환전 준비']);
    mk('Day 1', cfg.start, '15:00', '공항으로 출발', (cfg.fromCode || 'ICN') + ' 공항', '출발 공항으로 이동해 탑승 수속을 합니다.', ['여권·지갑·휴대폰']);
    mk('Day 1', cfg.start, '20:00', '비행 · ' + (cfg.city || '목적지') + '로', (cfg.fromCode || 'ICN') + ' → ' + (cfg.toCode || '도착지'), '목적지로 출발합니다.', ['입국신고서 작성']);
    mk('Day 2', TD.addDays(cfg.start, 1), '09:00', '도착 · 숙소 체크인', cfg.city || '현지', '도착 후 숙소로 이동해 체크인합니다.', ['그랩·택시', '와이파이 확인']);
    mk('Day 2', TD.addDays(cfg.start, 1), '14:00', '첫 동네 산책', cfg.city || '현지', '숙소 주변을 걸으며 지리를 익힙니다.', []);
    return out;
  }

  // 예전(state 키) 형식 → v2
  function upgradeLegacy(old) {
    var cfg = baseCfg(DEFAULT_TRIP);
    cfg.title = '세부 가족여행';
    cfg.city = '세부';
    cfg.country = '필리핀';
    cfg.region = '필리핀 · 비사야';
    cfg.fromCode = 'ICN';
    cfg.toCode = 'CEB';
    cfg.start = '2027-06-25';
    cfg.end = '2027-07-02';
    cfg.currency = 'PHP';
    cfg.rate = 24;
    cfg.tz = 'Asia/Manila';
    cfg.party = 'family';
    cfg.generated = true;
    cfg.tickets = [
      { id: TD.id('t'), label: 'PYU', pax: '1 ADULT', fromCode: 'ICN', toCode: 'CEB', accent: 'coral', date: (old && old.me) || '2027-06-25', note: '출발 창 2027.06.25 ~ 06.28 · 체류 7~10일' },
      { id: TD.id('t'), label: 'PYU Family', pax: '2 ADULTS · 2 KIDS', fromCode: 'ICN', toCode: 'CEB', accent: 'teal', date: (old && old.fam) || '2027-06-14', note: '출발 창 2027.06.14 ~ 06.28 · 귀국 7.14~7.28' },
      { id: TD.id('t'), label: 'PSY Family', pax: '동생 가족', fromCode: 'AUS', fromLabel: '호주', toCode: 'CEB', accent: 'gold', date: '2027-06-01', note: '호주에서 출발 · 2027년 6월 1일쯤 세부 도착 예정' }
    ];
    var doc = {
      v: 2,
      cfg: cfg,
      record: [
        { k: 'r0', label: '일행', value: (old && old.r_who) || 'PYU(나) · PYU Family(아내·장모·아이 둘, 네 명) · PSY Family(동생 가족) — 셋이 따로 출발' },
        { k: 'r1', label: '내 일정', value: (old && old.r_me) || 'PYU · 2027년 6월 25~28일 출발, 7~10일 체류' },
        { k: 'r2', label: '가족 일정', value: (old && old.r_fam) || 'PYU Family · 2027년 6월 14~28일 출발, 7월 14~28일 귀국 중 최저가 조합' },
        { k: 'r3', label: '동생', value: (old && old.r_bro) || 'PSY Family · 호주에서 출발, 2027년 6월 1일쯤 세부 도착 예정' },
        { k: 'r4', label: '기준', value: (old && old.r_rule) || '가는 편·오는 편 합친 왕복 총액이 가장 싼 날짜' },
        { k: 'r5', label: '진행', value: (old && old.r_now) || '세부(CEB) 왕복 최저가 조사 중 — 확정되면 위 날짜를 바꿔 넣기' }
      ],
      memo: (old && old.memo) || '',
      schedule: TD.buildDraft(cfg),
      checklist: [{ id: 1, name: '나', data: TD.buildChecklist(cfg) }],
      currentUser: 1,
      archive: { memos: [] },
      updatedAt: nowISO()
    };
    return doc;
  }

  function normalizeDoc(doc, tripId) {
    var cfg = doc.cfg || baseCfg(tripId);
    cfg.tripId = tripId;
    if (!cfg.homeTz) cfg.homeTz = 'Asia/Seoul';
    if (!Array.isArray(cfg.tickets)) {
      cfg.tickets = [{ id: TD.id('t'), label: '나', pax: '', accent: 'coral', date: cfg.start, note: '' }];
    }
    // 카드(티켓)는 대시보드에서 직접 추가·편집·삭제한다 — 비어 있어도 그대로 둔다(추가 버튼으로 만든다)
    cfg.tickets = cfg.tickets.filter(function (t) { return t && typeof t === 'object'; }).map(function (t) {
      var out = {
        id: String(t.id || TD.id('t')),
        label: String(t.label == null ? '' : t.label).slice(0, 24),
        pax: String(t.pax == null ? '' : t.pax).slice(0, 32),
        fromCode: String(t.fromCode == null ? '' : t.fromCode).slice(0, 6),
        fromLabel: String(t.fromLabel == null ? '' : t.fromLabel).slice(0, 12),
        toCode: String(t.toCode == null ? '' : t.toCode).slice(0, 6),
        toLabel: String(t.toLabel == null ? '' : t.toLabel).slice(0, 12),
        accent: String(t.accent == null ? '' : t.accent),
        status: String(t.status == null ? '' : t.status).slice(0, 8),
        date: String(t.date == null ? '' : t.date),
        note: String(t.note == null ? '' : t.note)
      };
      if (out.accent !== 'teal' && out.accent !== 'gold' && out.accent !== 'coral') out.accent = 'coral';
      if (!out.label) out.label = '티켓';
      if (!out.date) out.date = cfg.start || '';
      return out;
    });
    if (!Array.isArray(doc.record)) doc.record = makeRecord([]);
    doc.record = doc.record.filter(function (r) { return r && typeof r === 'object'; }).map(function (r, i) {
      return {
        k: String(r.k || ('r' + i)),
        label: String(r.label == null ? '' : r.label),
        value: String(r.value == null ? '' : r.value)
      };
    });
    if (!doc.record.length) doc.record = makeRecord([]);
    if (!Array.isArray(doc.schedule)) doc.schedule = [];
    if (!Array.isArray(doc.checklist) || !doc.checklist.length) doc.checklist = [{ id: 1, name: '나', data: TD.buildChecklist(cfg) }];
    doc.checklist = doc.checklist.filter(function (l) { return l && typeof l === 'object'; }).map(function (l) {
      l.data = l.data || {};
      l.ownerId = String(l.ownerId || '');
      l.sharedWith = Array.isArray(l.sharedWith) ? l.sharedWith.map(String) : [];
      if (!l.name) l.name = '준비물';
      return l;
    });
    if (!doc.checklist.length) doc.checklist = [{ id: 1, name: '나', data: TD.buildChecklist(cfg) }];
    if (!doc.archive) doc.archive = { memos: [] };
    if (!Array.isArray(doc.archive.memos)) doc.archive.memos = [];
    if (!doc.currentUser) doc.currentUser = doc.checklist[0].id;
    // 구성원(이름·소속 카드·개인 공간 이름) — 예전 문서에는 없으므로 빈 목록으로 시작
    if (!Array.isArray(doc.members)) doc.members = [];
    doc.members = doc.members.filter(function (m) { return m && m.id && m.name; }).map(function (m) {
      return {
        id: String(m.id),
        name: String(m.name).slice(0, 24),
        ticketId: String(m.ticketId || ((cfg.tickets[0] || {}).id || '')),
        personalSpaceName: String(m.personalSpaceName || '').slice(0, 24)
      };
    });
    // 일정 범위: 기존 일정(scope 없음)은 공통 일정으로 자동 취급
    doc.schedule.forEach(function (it) {
      if (!it.scope) it.scope = 'common';
      if (it.scope === 'ticket' && !it.ticketId) it.scope = 'common';
      if (it.scope === 'member' && !it.memberId) it.scope = 'common';
    });
    doc.v = 2;
    return doc;
  }

  /* ---------------- 상태 ---------------- */
  var tripId = tripFromUrl();
  var S = null;
  // 방 잠금 상태: 서버 meta:<trip> 값에서 온 정보만 담는다(해시는 절대 오지 않음)
  var auth = { hasPassword: false, locked: false, roomExists: true };
  var ui = {
    tab: 'dday',
    edit: false,
    active: 0,
    tlScroll: 0,
    calcAmount: '',
    calcDir: 'toKRW',
    chkCat: null,
    chkList: null,
    archTab: 'memo',
    loading: true,
    viewMode: 'cal',
    filter: 'all',
    filterTicket: '',
    filterMember: '',
    calMonth: '',
    back: null,
    askedMe: false,
    recordEdit: false,
    tkBack: '',
    sheet: ''
  };
  loadView();
  var saveTimer = null, lastSent = '', serverState = 'unknown';

  /* ---------------- 방 잠금: 토큰 보관 ---------------- */
  function tokenKey() { return 'cebu_pass_' + tripId; }
  function getToken() { try { return localStorage.getItem(tokenKey()) || ''; } catch (e) { return ''; } }
  function setToken(t) {
    try { if (t) localStorage.setItem(tokenKey(), t); else localStorage.removeItem(tokenKey()); } catch (e) { }
  }
  function lockFlagKey() { return 'cebu_lock_' + tripId; }
  // 이 기기에서 한 번이라도 잠긴 방임을 알았다면, 서버 확인 전에는 캐시를 보여주지 않는다
  function knownLocked() { try { return localStorage.getItem(lockFlagKey()) === '1'; } catch (e) { return false; } }
  function setKnownLocked(v) {
    try { if (v) localStorage.setItem(lockFlagKey(), '1'); else localStorage.removeItem(lockFlagKey()); } catch (e) { }
  }
  function apiHeaders(extra) {
    var h = {};
    if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    var tk = getToken();
    if (tk) h['x-room-token'] = tk;
    return h;
  }

  function cfg() { return S.cfg; }

  function currentUser() {
    var u = (S.checklist || []).filter(function (x) { return x.id === S.currentUser; })[0];
    return u || (S.checklist || [])[0] || { id: 1, name: '나', data: {} };
  }

  /* ---------------- 구성원 · 일정 범위(공통·카드별·개인별) ---------------- */
  function members() { return (S && S.members) || []; }
  function ticketById(id) {
    if (!id) return null;
    return (cfg().tickets || []).filter(function (t) { return t.id === id; })[0] || null;
  }
  function memberById(id) {
    if (!id) return null;
    return members().filter(function (m) { return m.id === id; })[0] || null;
  }
  function membersOfTicket(tid) {
    return members().filter(function (m) { return m.ticketId === tid; });
  }
  function meKey() { return 'cebu_me_' + tripId; }
  function meId() { try { return localStorage.getItem(meKey()) || ''; } catch (e) { return ''; } }
  function setMeId(id) { try { if (id) localStorage.setItem(meKey(), id); else localStorage.removeItem(meKey()); } catch (e) { } }
  function me() { return memberById(meId()); }
  function meLabel() {
    var m = me();
    if (!m) return '👤 내 이름·소속';
    var t = ticketById(m.ticketId);
    return '👤 ' + m.name + (t ? ' · ' + t.label : '');
  }
  function scopeOf(it) {
    if (it && it.scope === 'ticket' && ticketById(it.ticketId)) return 'ticket';
    if (it && it.scope === 'member' && memberById(it.memberId)) return 'member';
    return 'common';
  }
  function scopeName(it) {
    var s = scopeOf(it);
    if (s === 'ticket') { var t = ticketById(it.ticketId); return t ? t.label : '카드'; }
    if (s === 'member') { var m = memberById(it.memberId); return m ? (m.personalSpaceName || m.name) : '개인'; }
    return '공통';
  }
  function scopeChip(it) {
    var s = scopeOf(it);
    var pre = s === 'common' ? '모두 함께' : s === 'ticket' ? '카드' : '개인';
    return '<span class="scopechip sc-' + s + '">' + esc(pre) + (s === 'common' ? '' : ' · ' + esc(scopeName(it))) + '</span>';
  }
  function byDateTime(a, b) {
    var ka = (a.date || '') + (a.time || ''), kb = (b.date || '') + (b.time || '');
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  }
  function matchFilter(it) {
    var s = scopeOf(it);
    if (ui.filter === 'common') return s === 'common';
    if (ui.filter === 'ticket') return s === 'ticket' && (!ui.filterTicket || it.ticketId === ui.filterTicket);
    if (ui.filter === 'member') return s === 'member' && (!ui.filterMember || it.memberId === ui.filterMember);
    return true;
  }
  function visibleItems() {
    return (S.schedule || []).filter(matchFilter).slice().sort(byDateTime);
  }
  function ensureFilterTarget() {
    if (ui.filter === 'ticket' && !ticketById(ui.filterTicket)) ui.filterTicket = ((cfg().tickets || [])[0] || {}).id || '';
    if (ui.filter === 'member' && !memberById(ui.filterMember)) ui.filterMember = (me() || members()[0] || {}).id || '';
  }

  /* ---------------- 보기 모드 · 필터 기억 ---------------- */
  function viewKey() { return 'cebu_view_' + tripId; }
  function loadView() {
    try {
      var v = JSON.parse(localStorage.getItem(viewKey()) || '{}');
      if (v.mode === 'tl' || v.mode === 'cal') ui.viewMode = v.mode;
      if (['all', 'common', 'ticket', 'member'].indexOf(v.filter) >= 0) ui.filter = v.filter;
      if (v.ticketId) ui.filterTicket = String(v.ticketId);
      if (v.memberId) ui.filterMember = String(v.memberId);
      if (v.calMonth) ui.calMonth = String(v.calMonth);
    } catch (e) { }
  }
  function saveView() {
    try {
      localStorage.setItem(viewKey(), JSON.stringify({
        mode: ui.viewMode, filter: ui.filter,
        ticketId: ui.filterTicket, memberId: ui.filterMember, calMonth: ui.calMonth
      }));
    } catch (e) { }
  }

  /* ---------------- 준비물 목록(개인 · 공동) ---------------- */
  function currentList() {
    var L = (S && S.checklist) || [];
    if (!L.length) return null;
    var l = L.filter(function (x) { return String(x.id) === String(S.currentUser); })[0];
    return l || L[0];
  }
  function listOwner(l) { return l && l.ownerId ? memberById(l.ownerId) : null; }
  function listParticipants(l) {
    var ids = [];
    if (!l) return [];
    if (l.ownerId) ids.push(l.ownerId);
    (l.sharedWith || []).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    return ids.map(memberById).filter(Boolean);
  }
  function listShared(l) { return !!(l && l.sharedWith && l.sharedWith.length); }
  function listBadge(l) {
    if (!listShared(l)) return '<span class="lbadge personal">👤 개인</span>';
    var p = listParticipants(l);
    var owner = listOwner(l);
    var base = owner ? owner.name : (p[0] ? p[0].name : l.name);
    var others = Math.max(0, p.length - 1);
    return '<span class="lbadge shared">👥 공동 · ' + esc(base) + (others ? ' 외 ' + others + '명' : '') + '</span>';
  }
  function listWho(l) {
    var p = listParticipants(l);
    if (!p.length) return '';
    return p.map(function (m) { return m.name; }).join(', ');
  }
  function ensureMemberList(m) {
    if (!m) return null;
    S.checklist = S.checklist || [];
    var l = S.checklist.filter(function (x) { return x.ownerId === m.id; })[0];
    if (l) { if (l.name !== m.name) l.name = m.name; return l; }
    // 예전 기본 목록('나')이 아직 주인이 없으면 그대로 물려받아 기존 항목을 지킨다
    var legacy = S.checklist.filter(function (x) {
      return !x.ownerId && !(x.sharedWith && x.sharedWith.length) && (x.name === '나' || x.name === m.name);
    })[0];
    if (legacy) { legacy.ownerId = m.id; legacy.name = m.name; return legacy; }
    l = { id: Date.now() + Math.floor(Math.random() * 1000), name: m.name, ownerId: m.id, sharedWith: [], data: TD.buildChecklist(cfg()) };
    S.checklist.push(l);
    return l;
  }

  function docJSON() {
    var copy = JSON.parse(JSON.stringify(S));
    delete copy._photos; delete copy._files;
    return JSON.stringify(copy);
  }

  function cacheLocal() {
    try { localStorage.setItem('trip.doc.' + tripId, docJSON()); } catch (e) { }
    try {
      var rooms = roomList();
      var i = -1;
      rooms.forEach(function (r, idx) { if (r.id === tripId) i = idx; });
      var rec = { id: tripId, title: cfg().title, city: cfg().city, start: cfg().start, updatedAt: S.updatedAt || nowISO(), locked: !!auth.hasPassword };
      if (i >= 0) rooms[i] = rec; else rooms.unshift(rec);
      localStorage.setItem('trip.rooms', JSON.stringify(rooms.slice(0, 30)));
    } catch (e) { }
  }
  function roomList() {
    try { return JSON.parse(localStorage.getItem('trip.rooms') || '[]'); } catch (e) { return []; }
  }

  function save(now) {
    S.updatedAt = nowISO();
    cacheLocal();
    serverState = 'saving';
    clearTimeout(saveTimer);
    var go = function () {
      var body = docJSON();
      if (body === lastSent) { serverState = 'saved'; return; }
      fetch(API + '?trip=' + encodeURIComponent(tripId), {
        method: 'PUT', headers: apiHeaders({ 'content-type': 'application/json' }), body: body, cache: 'no-store'
      }).then(function (r) {
        if (r.status === 401) {              // 잠긴 방 — 세션 만료/비밀번호 변경
          setToken('');
          serverState = 'locked';
          showLock(cfg().title, '잠금이 다시 걸렸습니다. 방 비밀번호를 입력해 주세요.');
          return;
        }
        if (r.status === 403) {              // 아직 없는 방 — 초대 코드 필요
          serverState = 'locked';
          showCreateGate();
          return;
        }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        lastSent = body; serverState = 'saved'; toast('저장됨 · 모든 기기에 공유', true);
      }).catch(function () {
        serverState = 'local'; toast('서버 저장 실패 · 이 기기에만 저장됨', false);
      });
    };
    if (now) go(); else saveTimer = setTimeout(go, 700);
  }

  function touch() { save(false); }

  var tipTimer = null;
  function toast(msg, ok) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast on' + (ok ? '' : ' bad');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { t.className = 'toast'; }, 1900);
  }

  /* ---------------- 🔒 방 잠금 화면 ---------------- */
  function lockErr(msg) {
    var el = $('#lperr');
    if (el) el.textContent = msg || '';
  }
  function showLock(title, msg) {
    auth.locked = true;
    closeSheet();
    var app = $('#app');
    if (app) app.innerHTML = '';                 // 뒤에 남은 내용은 지운다
    if ($('#lockwrap')) { lockErr(msg); return; }
    var w = document.createElement('div');
    w.className = 'lockwrap';
    w.id = 'lockwrap';
    w.innerHTML = '' +
      '<div class="lockcard">' +
      '  <div class="lockicon">🔒</div>' +
      '  <p class="eyebrow">비밀번호로 잠긴 여행 방</p>' +
      '  <h1>' + esc(title || tripId) + '</h1>' +
      '  <p class="muted small">링크를 아는 사람도 방 비밀번호를 넣어야 열 수 있어요.</p>' +
      '  <input id="lp" type="password" placeholder="방 비밀번호" autocomplete="current-password" enterkeyhint="go">' +
      '  <p class="lockerr" id="lperr">' + esc(msg || '') + '</p>' +
      '  <button class="btn primary" id="lpbtn" data-act="unlock">열기</button>' +
      '  <p class="muted tiny" style="margin-top:12px">비밀번호를 잊었다면 방을 만든 사람에게 문의하세요.</p>' +
      '</div>';
    document.body.appendChild(w);
    var inp = $('#lp');
    if (inp) setTimeout(function () { try { inp.focus(); } catch (e) { } }, 60);
  }
  function hideLock() {
    auth.locked = false;
    var w = $('#lockwrap');
    if (w && w.parentNode) w.parentNode.removeChild(w);
  }
  function doUnlock() {
    var inp = $('#lp');
    if (!inp) return;
    var p = inp.value || '';
    if (!p) { lockErr('비밀번호를 입력하세요'); return; }
    var btn = $('#lpbtn');
    if (btn) { btn.disabled = true; btn.textContent = '확인 중…'; }
    lockErr('');
    fetch(UNLOCK_API + '?trip=' + encodeURIComponent(tripId), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: p }), cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { return { s: r.status, b: b }; });
    }).then(function (o) {
      if (o.s === 200 && o.b && o.b.token) {
        setToken(o.b.token);
        setKnownLocked(true);
        auth.hasPassword = true;
        hideLock();
        load();                                  // 토큰으로 다시 불러오기
      } else {
        lockErr((o.b && o.b.message) || '비밀번호가 맞지 않습니다');
        if (btn) { btn.disabled = false; btn.textContent = '열기'; }
        try { inp.select(); } catch (e) { }
      }
    }).catch(function () {
      lockErr('서버에 연결하지 못했습니다');
      if (btn) { btn.disabled = false; btn.textContent = '열기'; }
    });
  }

  // 방 비밀번호 설정 · 변경 · 해제 (서버 meta:<trip> 갱신)
  function setRoomPass(current, next) {
    fetch(ROOMPASS_API + '?trip=' + encodeURIComponent(tripId), {
      method: 'POST', headers: apiHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ current: current || '', next: next || '' }), cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { return { s: r.status, b: b }; });
    }).then(function (o) {
      if (o.s === 200 && o.b && o.b.ok) {
        auth.hasPassword = !!o.b.hasPassword;
        setKnownLocked(auth.hasPassword);
        if (o.b.token) setToken(o.b.token);
        else if (!auth.hasPassword) setToken('');
        closeSheet(); render();
        toast(auth.hasPassword ? '🔒 방 비밀번호를 설정했어요 · 이제 링크를 알아도 비밀번호가 필요해요' : '잠금을 풀었어요', true);
      } else {
        toast((o.b && o.b.message) || '비밀번호를 바꾸지 못했습니다', false);
      }
    }).catch(function () { toast('서버에 연결하지 못했습니다', false); });
  }

  // 아직 없는 주소로 들어왔을 때: 초대 코드를 받아 새 방 만들기
  function showCreateGate() {
    if ($('#cg_invite')) return;                 // 이미 열려 있음
    var body = '' +
      '<p class="muted small" style="margin-top:0">이 주소의 여행 방이 아직 없습니다. 새로 만들려면 초대 코드가 필요합니다.</p>' +
      '<p class="muted tiny">방 ID: <b>' + esc(tripId) + '</b></p>' +
      '<label>초대 코드 <input id="cg_invite" placeholder="초대 코드" autocomplete="off"></label>' +
      '<label>방 비밀번호 (선택 · 권장) <input id="cg_pass" type="password" placeholder="비워 두면 잠그지 않습니다" autocomplete="new-password"></label>' +
      '<p class="muted tiny">비밀번호를 정하면 이 방은 링크를 아는 사람도 비밀번호를 넣어야 열 수 있습니다.</p>';
    openSheet('🔒 새 방 만들기 · 초대 코드', body,
      '<button class="btn primary wide" data-act="gatecreate">초대 코드 확인하고 방 만들기</button>');
  }

  function createHere(invite, pass) {
    var body = docJSON();
    fetch(API + '?trip=' + encodeURIComponent(tripId), {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-invite-code': invite, 'x-new-room-pass': pass || '' },
      body: body, cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { return { s: r.status, b: b }; });
    }).then(function (o) {
      if (o.s === 200 && o.b && o.b.ok) {
        if (o.b.token) { setToken(o.b.token); setKnownLocked(true); }
        try { localStorage.setItem('trip.doc.' + tripId, body); } catch (e) { }
        auth.hasPassword = !!o.b.hasPassword;
        toast(auth.hasPassword ? '방을 만들고 잠갔어요' : '방을 만들었어요', true);
        closeSheet();
        setTimeout(function () { location.reload(); }, 400);
      } else {
        toast((o.b && o.b.message) || '초대 코드가 맞지 않습니다', false);
      }
    }).catch(function () { toast('서버에 연결하지 못했습니다', false); });
  }

  /* ---------------- 불러오기 ---------------- */
  function load() {
    var cached = null, fromCache = false;
    try { cached = JSON.parse(localStorage.getItem('trip.doc.' + tripId) || 'null'); } catch (e) { }
    // 잠긴 방이면 서버가 열어 줄 때까지 캐시 내용을 화면에 올리지 않는다
    var waitServer = knownLocked() && !getToken();
    if (!waitServer) {
      if (cached && cached.v === 2) { S = normalizeDoc(cached, tripId); fromCache = true; }
      else { S = normalizeDoc(newDoc(tripId), tripId); }
      ui.loading = false;
      render();
    }

    fetch(API + '?trip=' + encodeURIComponent(tripId), { cache: 'no-store', headers: apiHeaders() })
      .then(function (r) {
        if (r.status === 401) {
          return r.json().catch(function () { return {}; }).then(function (b) {
            showLock((b && b.title) || '', '');
            return null;
          });
        }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var lockedHdr = r.headers.get('x-room-locked');
        var existsHdr = r.headers.get('x-room-exists');
        auth.hasPassword = lockedHdr === '1';
        auth.roomExists = existsHdr !== '0';
        setKnownLocked(auth.hasPassword);
        if (!waitServer) hideLock();
        return r.json();
      })
      .then(function (doc) {
        if (!doc) return;                                  // 잠금 화면을 띄웠음
        var empty = !doc || (typeof doc === 'object' && Object.keys(doc).length === 0);
        if (empty) {
          lastSent = '';                                   // 서버가 비었으니 지금 화면을 올림
          if (!auth.roomExists) { showCreateGate(); return; }   // 새 방 → 초대 코드 필요
          if (!fromCache) save(true);
          return;
        }
        var incoming = (doc.v === 2) ? normalizeDoc(doc, tripId) : upgradeLegacy(doc);
        var localNewer = fromCache && S && S.updatedAt && incoming.updatedAt && (new Date(S.updatedAt) > new Date(incoming.updatedAt));
        if (localNewer) { lastSent = JSON.stringify(incoming); return; }
        S = incoming;
        lastSent = JSON.stringify(doc);                  // 서버가 가진 내용
        if (doc.v !== 2) { cacheLocal(); save(true); }   // 예전 형식 → 새 형식 저장
        render();
        setTimeout(maybeAskMe, 700);
      })
      .catch(function () {
        if (!S) { S = normalizeDoc(newDoc(tripId), tripId); ui.loading = false; render(); }
        if (!fromCache && S) save(false);
        toast('서버에 연결하지 못했습니다 · 이 기기에만 표시', false);
        setTimeout(maybeAskMe, 600);
      });
  }

  /* ---------------- 계산 ---------------- */
  function ddayOf(dateStr) {
    var d = TD.parseYMD(dateStr);
    if (!d) return null;
    var n = new Date();
    var t = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.round((d - t) / 86400000);
  }
  function nights() { return Math.max(0, TD.daysBetween(cfg().start, cfg().end)); }
  function itemCostKRW(it) {
    return (it.expenses || []).reduce(function (s, e) {
      return s + (e.currency === 'KRW' ? Number(e.amount) || 0 : toKRW(e.amount, cfg()));
    }, 0);
  }
  function totalCostKRW() {
    return (S.schedule || []).reduce(function (s, it) { return s + itemCostKRW(it); }, 0);
  }
  function checklistProgress(data) {
    var total = 0, done = 0;
    Object.keys(data || {}).forEach(function (cat) {
      (data[cat] || []).forEach(function (it) {
        if (it.excluded) return;
        total++; if (it.checked) done++;
      });
    });
    return { total: total, done: done, pct: total ? Math.round(done / total * 100) : 0 };
  }

  /* ---------------- 렌더 ---------------- */
  function render() {
    if (!S) return;
    var app = $('#app');
    var scrollTop = ui.tab === 'guide' ? ui.tlScroll : 0;
    app.innerHTML = viewTop() + (ui.tab === 'dday' ? viewDday() : viewGuide());
    document.title = cfg().title + ' · 디데이';
    var tl = $('.tl-scroll');
    if (tl) { tl.scrollTop = scrollTop; tl.addEventListener('scroll', onTlScroll, { passive: true }); }
    updateActive();
  }

  function ddayChip() {
    var n = ddayOf(cfg().start);
    if (n === null) return '';
    if (n > 0) return 'D-' + n;
    if (n === 0) return 'D-DAY';
    return 'D+' + (-n);
  }

  function viewTop() {
    var c = cfg();
    var n = ddayOf(c.start);
    var pill = n === null ? '' :
      (n > 0 ? 'D-' + n : n === 0 ? 'D-DAY' : 'D+' + (-n));
    var sub = [c.city || c.title, TD.prettyDate(c.start) + (c.end ? ' ~ ' + TD.prettyDate(c.end) : '')].filter(Boolean).join(' · ');
    return '' +
      '<header class="top">' +
      '  <div class="brandrow">' +
      '    <button class="brandbtn" data-act="rooms">' +
      '      <span class="eyebrow">' + esc((c.toCode || '—') + ' · ' + (c.country || '여행')) + '</span>' +
      '      <strong>' + esc(c.title || '새 여행') + ' <i class="chev">▾</i></strong>' +
      '    </button>' +
      '    <div class="topbtns">' +
      (pill ? '<span class="pill">' + pill + '</span>' : '') +
      (auth.hasPassword
        ? '      <button class="iconbtn" data-act="locknow" title="방 잠그기 (비밀번호 다시 입력)">🔓</button>'
        : '      <button class="iconbtn" data-act="passhint" title="방 비밀번호 설정">🔒</button>') +
      '      <button class="iconbtn" data-act="rooms" title="방 전환">⇄</button>' +
      '      <button class="iconbtn" data-act="settings" title="여행 설정">⚙︎</button>' +
      '    </div>' +
      '  </div>' +
      (!auth.hasPassword
        ? '  <button class="lockbadge" data-act="passhint">🔓 비밀번호 미설정 — 설정에서 이 방 잠그기</button>'
        : '') +
      '  <nav class="tabs">' +
      '    <button class="tab' + (ui.tab === 'dday' ? ' on' : '') + '" data-act="tab" data-tab="dday">✈️ 디데이 &amp; 현황</button>' +
      '    <button class="tab' + (ui.tab === 'guide' ? ' on' : '') + '" data-act="tab" data-tab="guide">🗓️ 여행 가이드 &amp; 일정</button>' +
      '  </nav>' +
      '  <button class="mebadge' + (me() ? '' : ' empty') + '" data-act="me">' + esc(meLabel()) + '</button>' +
      '</header>';
  }

  /* ---- 탭 1 ---- */
  function viewDday() {
    var c = cfg();
    var tickets = (c.tickets || []).map(ticketHTML).join('');
    var n = nights();
    var tzd = tzDiffHours(c.homeTz || 'Asia/Seoul', c.tz || 'Asia/Seoul');
    var inf = TD.inferSettings(c.city || '');
    var heroEyebrow = (c.region || (inf.region || '')) || (c.country || 'MY TRIP');
    return '' +
      '<section class="view">' +
      '  <div class="hero" data-act="settings" title="누르면 여행 정보를 바로 고칩니다">' +
      '    <button class="heroedit" data-act="settings" title="히어로 문구·기간·공항·통화·시차 고치기">✏️</button>' +
      '    <p class="eyebrow">' + esc(heroEyebrow) + '</p>' +
      '    <h1>' + (c.headline ? esc(c.headline) : esc(c.city || c.title || '여행') + ' 가는 날까지 <em>디데이</em>') + '</h1>' +
      '    <p class="sub">' + esc(TD.prettyDate(c.start) + ' ~ ' + TD.prettyDate(c.end) + ' · ' + n + '박 ' + (n + 1) + '일') + '</p>' +
      '  </div>' +

      '  <div class="chips">' +
      '    <button class="chip" data-act="settings" title="기간 고치기"><b>' + n + '박 ' + (n + 1) + '일</b><span>기간</span></button>' +
      '    <button class="chip" data-act="settings" title="출발·도착 공항 고치기"><b>' + esc(c.fromCode || '—') + ' → ' + esc(c.toCode || '—') + '</b><span>항공</span></button>' +
      '    <button class="chip" data-act="settings" title="통화·환율 고치기"><b>' + esc(rateLabel(c)) + '</b><span>' + esc((curInfo(c).name || c.currency)) + '</span></button>' +
      '    <button class="chip" data-act="settings" title="시간대 고치기"><b>' + esc(diffLabel(tzd)) + '</b><span>' + esc((c.tz || '').replace('Asia/', '').replace('Pacific/', '')) + '</span></button>' +
      '  </div>' +
      '  <p class="chiphint">문구·요약 칩을 누르면 기간·공항·환율·시차를 바로 고칠 수 있어요</p>' +

      '  <div class="tickets">' + tickets + (tickets ? '' : '<p class="tkempty">아직 카드(일행)가 없어요. 아래 버튼으로 첫 카드를 만들어 주세요.</p>') + '</div>' +
      '  <div class="addtkrow">' +
      '    <button class="addticket" data-act="tknew">＋ 카드(일행) 추가</button>' +
      '    <button class="addticket sub" data-act="settings" title="여행 전체 설정">⚙︎ 전체 설정</button>' +
      '  </div>' +

      '  <section class="record">' +
      '    <div class="rechd">' +
      '      <h2>지금의 기록 <span class="muted">' + esc(TD.prettyDate(c.start).slice(0, 10)) + '</span></h2>' +
      '      <button class="recbtn' + (ui.recordEdit ? ' on' : '') + '" data-act="recordedit">' + (ui.recordEdit ? '✓ 편집 완료' : '✏️ 편집') + '</button>' +
      '    </div>' +
      recordRowsHTML() +
      '    <p class="memo-label">메모 · 고칠 수 있어요</p>' +
      '    <div class="memo" id="memo" contenteditable="true" data-memo="1" data-placeholder="예: 발권 완료, 숙소 주소, 만나는 시간...">' + esc(S.memo || '') + '</div>' +
      '    <p class="foot">고친 내용은 서버(KV)에 저장되어 이 주소를 아는 모든 기기·모든 사람에게 그대로 보입니다. 공개 페이지이니 개인정보는 적지 마세요.</p>' +
      '  </section>' +

      '  <footer class="foot-line">' + esc((c.city || '여행') + ' · ' + (c.toCode || '')) + ' <span class="sep">·</span> ' + esc(c.title || '') + '</footer>' +
      '</section>';
  }

  /* ---- 지금의 기록: 읽기 뷰 ↔ 항목 편집 뷰 ---- */
  function recordRowsHTML() {
    var rows = S.record || [];
    if (ui.recordEdit) {
      return '<div class="recwrap edit">' + rows.map(function (r) {
        return '<div class="recrow edit">' +
          '<input class="reckeyin" data-reclabel="' + esc(r.k) + '" value="' + esc(r.label) + '" placeholder="항목 이름" maxlength="24" aria-label="항목 이름">' +
          '<textarea class="recvalin" data-recval="' + esc(r.k) + '" rows="2" placeholder="내용을 적어 주세요" aria-label="항목 내용">' + esc(r.value) + '</textarea>' +
          '<button class="ckx del" data-act="recdel" data-k="' + esc(r.k) + '" title="이 항목 지우기">✕</button>' +
          '</div>';
      }).join('') +
        '<button class="recadd" data-act="recadd">＋ 항목 추가</button>' +
        '</div>';
    }
    return '<div class="recwrap">' + rows.map(function (r) {
      return '<div class="recrow">' +
        '<div class="reckey">' + esc(r.label) + '</div>' +
        '<div class="recval">' + esc(r.value) + '</div>' +
        '</div>';
    }).join('') + '</div>';
  }

  function ticketHTML(t, idx) {
    var c = cfg();
    var n = ddayOf(t.date || c.start);
    var pre = '', num = '—', cap = '';
    if (n === null) { cap = '날짜 없음'; }
    else if (n > 0) { pre = 'D-'; num = String(n); cap = '출발까지'; }
    else if (n === 0) { num = 'DAY'; cap = '오늘이 출발일'; }
    else { pre = 'D+'; num = String(-n); cap = '출발한 지'; }
    var accent = t.accent === 'teal' ? 'var(--teal)' : t.accent === 'gold' ? 'var(--gold)' : 'var(--coral)';
    var from = t.fromLabel || t.fromCode || c.fromCode || '—';
    var to = t.toLabel || t.toCode || c.toCode || '—';
    var status = String(t.status || '').trim();
    var flagTxt = status || (n !== null && n <= 0 ? '출발' : '예정');
    var flagOff = !status && !(n !== null && n <= 0);
    var mems = membersOfTicket(t.id);
    var cardItems = (S.schedule || []).filter(function (it) { return scopeOf(it) === 'ticket' && it.ticketId === t.id; }).length;
    var memItems = (S.schedule || []).filter(function (it) {
      return scopeOf(it) === 'member' && mems.some(function (m) { return m.id === it.memberId; });
    }).length;
    return '<article class="ticket tappable" style="--accent:' + accent + '" data-act="ticketdraw" data-tk="' + esc(t.id) + '" title="카드를 누르면 카드·개인 일정이 열립니다">' +
      '<div class="tk-main">' +
      '  <div class="who">' + esc(t.label || '티켓') + (t.pax ? ' <span class="pax">' + esc(t.pax) + '</span>' : '') +
      '    <button class="tkedit" data-act="tkedit" data-tk="' + esc(t.id) + '" title="카드 이름·인원·출발지·날짜 수정">✏️</button></div>' +
      '  <div class="dday"><span class="pre">' + pre + '</span><span class="num">' + num + '</span><span class="cap">' + esc(cap) + '</span></div>' +
      '  <div class="route"><span>' + esc(from) + '</span>' +
      '    <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 6 H98" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 4" fill="none"/><path d="M88 2 L96 6 L88 10" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>' +
      '    <span>' + esc(to) + '</span></div>' +
      (t.note ? '  <p class="meta">' + esc(t.note) + '</p>' : '') +
      (mems.length
        ? '  <div class="tkmem">👥 ' + mems.map(function (m) { return '<span>' + esc(m.name) + '</span>'; }).join('') + '</div>'
        : '') +
      '  <div class="tkhint">🎫 카드·개인 일정 ' + (cardItems + memItems ? '<b>' + (cardItems + memItems) + '</b>' : '열기') + '</div>' +
      '</div>' +
      '<div class="stub">' +
      '  <label>확정 출발일</label>' +
      '  <input type="date" value="' + esc(t.date || c.start) + '" data-ticketdate="' + esc(t.id) + '">' +
      '  <div class="flag' + (flagOff ? ' off' : '') + '">' + esc(flagTxt) + '</div>' +
      '</div>' +
      '</article>';
  }

  /* ---- 탭 2 ---- */
  function viewGuide() {
    var c = cfg();
    var all = S.schedule || [];
    ensureFilterTarget();
    var vis = visibleItems();
    var isCal = ui.viewMode !== 'tl';
    var chk = checklistProgress((currentList() || {}).data || {});
    var total = totalCostKRW();
    return '' +
      '<section class="view guide">' +
      '  <div class="gbar">' +
      '    <div class="clocks">' +
      '      <div class="clock"><span>한국</span><b data-clock="home">' + timeIn(c.homeTz || 'Asia/Seoul') + '</b></div>' +
      '      <div class="clock local"><span>' + esc((c.city || '현지')) + '</span><b data-clock="local">' + timeIn(c.tz || 'Asia/Seoul') + '</b></div>' +
      '    </div>' +
      (c.currency === 'KRW'
        ? '    <div class="calc"><span class="calcout wide">원화 여행 · 환율 계산이 필요 없어요</span></div>'
        : '    <div class="calc">' +
          '      <button class="calcdir" data-act="calcdir">' + (ui.calcDir === 'toKRW' ? c.currency + ' → 원' : '원 → ' + c.currency) + '</button>' +
          '      <input class="calcinput" type="number" inputmode="decimal" placeholder="금액" value="' + esc(ui.calcAmount) + '" data-calc="1">' +
          '      <span class="calcout">' + esc(calcOut()) + '</span>' +
          '    </div>') +
      '    <div class="gbtns">' +
      '      <button class="gbtn" data-act="draft">✨ 초안</button>' +
      '      <button class="gbtn" data-act="budget">💰 가계부 <i>' + won(total) + '</i></button>' +
      '      <button class="gbtn" data-act="checklist">🎒 준비물 <i>' + chk.pct + '%</i></button>' +
      '      <button class="gbtn" data-act="archive">📁 자료실</button>' +
      '      <button class="gbtn' + (ui.edit ? ' on' : '') + '" data-act="editmode">' + (ui.edit ? '✓ 편집 끝' : '✏️ 편집') + '</button>' +
      '    </div>' +
      '  </div>' +

      (cfg().generated ? '' : '<button class="hintbar" data-act="draft">✨ 목적지·날짜만 정하면 일정·준비물 초안을 만들어 드려요</button>') +

      '  <div class="viewbar">' +
      '    <div class="vmodes">' +
      '      <button class="vmode' + (isCal ? ' on' : '') + '" data-act="viewmode" data-mode="cal">📅 달력</button>' +
      '      <button class="vmode' + (!isCal ? ' on' : '') + '" data-act="viewmode" data-mode="tl">✈️ 타임라인</button>' +
      '    </div>' +
      '    <span class="vcount">' + vis.length + ' / ' + all.length + '개</span>' +
      '  </div>' +
      filterBarHTML() +

      (all.length === 0
        ? '<div class="emptybox"><p>아직 일정이 없어요.</p><button class="btn primary" data-act="draft">✨ 목적지에 맞춰 일정 초안 만들기</button></div>'
        : (vis.length === 0
          ? '<div class="emptybox"><p>이 조건에 맞는 일정이 없어요.</p><button class="btn ghost" data-act="filter" data-filter="all">전체 일정 보기</button></div>'
          : (isCal ? calHTML() : timelineHTML(vis)))) +

      (ui.edit ? '<div class="editbar"><button class="btn primary wide" data-act="additem">＋ 일정 추가</button></div>' : '') +
      '</section>';
  }

  /* ---- 일정 필터 ---- */
  function filterBarHTML() {
    var tk = cfg().tickets || [];
    var mems = members();
    function seg(v, label) {
      return '<button class="fchip' + (ui.filter === v ? ' on' : '') + '" data-act="filter" data-filter="' + v + '">' + label + '</button>';
    }
    var h = '<div class="filters">' + seg('all', '전체') + seg('common', '공통만') + seg('ticket', '카드별') + seg('member', '개인별') +
      '<button class="fadd" data-act="additem">＋ 일정</button></div>';
    if (ui.filter === 'ticket') {
      h += '<div class="subfilters">' + tk.map(function (t) {
        return '<button class="schip' + (ui.filterTicket === t.id ? ' on' : '') + '" data-act="pickticket" data-id="' + esc(t.id) + '">' + esc(t.label) + '</button>';
      }).join('') + '</div>';
    } else if (ui.filter === 'member') {
      h += '<div class="subfilters">' + (mems.length ? mems.map(function (m) {
        var t = ticketById(m.ticketId);
        return '<button class="schip' + (ui.filterMember === m.id ? ' on' : '') + '" data-act="pickmember" data-id="' + esc(m.id) + '">' + esc(m.name) + (t ? ' · ' + esc(t.label) : '') + '</button>';
      }).join('') : '<span class="muted small">아직 등록된 구성원이 없어요. 아래에서 이름·소속을 정해 주세요.</span>') +
        '<button class="schip add" data-act="me">＋ 구성원</button></div>';
    }
    return h;
  }

  /* ---- 타임라인 ---- */
  function timelineHTML(vis) {
    return '<div class="tl">' +
      '  <button class="tl-now" data-act="jumpnow">✈︎ 현재 일정으로</button>' +
      '  <div class="tl-scroll">' +
      '    <div class="tl-rail"></div>' +
      '    <div class="tl-plane" id="plane">✈︎</div>' +
      '    <div class="tl-list">' + vis.map(function (it, i) { return cardHTML(it, i); }).join('') + '</div>' +
      '    <div class="tl-end"><span>HOME</span></div>' +
      '  </div>' +
      '</div>';
  }

  /* ---- 달력 (여행 기간 앞뒤 1개월) ---- */
  function monthKey(s) { return String(s || '').slice(0, 7); }
  function monthShift(mk, n) {
    var y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7)) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + pad2(m + 1);
  }
  function tripRange() {
    var ds = [];
    (S.schedule || []).forEach(function (it) { if (it.date) ds.push(it.date); });
    (cfg().tickets || []).forEach(function (t) { if (t.date) ds.push(t.date); });
    if (cfg().start) ds.push(cfg().start);
    if (cfg().end) ds.push(cfg().end);
    ds.sort();
    return { min: ds[0] || todayStr(), max: ds[ds.length - 1] || todayStr() };
  }
  function calBounds() {
    var r = tripRange();
    return { min: monthShift(monthKey(r.min), -1), max: monthShift(monthKey(r.max), 1) };
  }
  function calHTML() {
    var b = calBounds();
    var startMk = monthKey(cfg().start);
    if (!ui.calMonth) ui.calMonth = startMk;
    if (ui.calMonth < b.min) ui.calMonth = b.min;
    if (ui.calMonth > b.max) ui.calMonth = b.max;
    var mk = ui.calMonth;
    var y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7));
    var lead = new Date(y, m - 1, 1).getDay();
    var daysInMonth = new Date(y, m, 0).getDate();
    var items = visibleItems();
    var byDate = {};
    items.forEach(function (it) { if (it.date) (byDate[it.date] = byDate[it.date] || []).push(it); });
    var tri = tripRange();
    var cells = [];
    for (var i = 0; i < lead; i++) cells.push('<div class="calcell blank"></div>');
    for (var d = 1; d <= daysInMonth; d++) {
      var ds = y + '-' + pad2(m) + '-' + pad2(d);
      var evs = byDate[ds] || [];
      var dow = new Date(y, m - 1, d).getDay();
      var inTrip = ds >= tri.min && ds <= tri.max;
      var dots = evs.slice(0, 4).map(function (it) { return '<i class="cdot sc-' + scopeOf(it) + '"></i>'; }).join('');
      cells.push('<button class="calcell' + (inTrip ? ' intrip' : '') + (ds === todayStr() ? ' today' : '') +
        (dow === 0 ? ' sun' : dow === 6 ? ' sat' : '') + (evs.length ? ' has' : '') +
        '" data-act="calday" data-date="' + ds + '">' +
        '<span class="cald">' + d + '</span>' +
        (evs.length ? '<span class="caln">' + evs.length + '</span>' : '') +
        '<span class="caldots">' + dots + '</span>' +
        '</button>');
    }
    while (cells.length % 7 !== 0) cells.push('<div class="calcell blank"></div>');
    var dowNames = ['일', '월', '화', '수', '목', '금', '토'].map(function (n, i) {
      return '<span class="' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + n + '</span>';
    }).join('');
    return '<div class="calwrap">' +
      '<div class="calhd">' +
      '  <button class="calnav" data-act="calnav" data-dir="-1"' + (mk > b.min ? '' : ' disabled') + '>‹</button>' +
      '  <b>' + y + '년 ' + m + '월</b>' +
      '  <button class="calnav" data-act="calnav" data-dir="1"' + (mk < b.max ? '' : ' disabled') + '>›</button>' +
      '</div>' +
      '<div class="callegend">' +
      '  <span><i class="cdot sc-common"></i>공통</span><span><i class="cdot sc-ticket"></i>카드별</span><span><i class="cdot sc-member"></i>개인별</span>' +
      (mk !== startMk ? '<button class="calstart" data-act="calstart">여행 시작 ' + esc(TD.prettyDate(cfg().start).slice(0, 7)) + '</button>' : '<span class="lgcount">' + items.length + '개 일정</span>') +
      '</div>' +
      '<div class="caldow">' + dowNames + '</div>' +
      '<div class="calgrid">' + cells.join('') + '</div>' +
      '<p class="calhint">날짜를 누르면 그날 일정이 열립니다 · 여행 기간 ' + esc(TD.prettyDate(tri.min)) + ' ~ ' + esc(TD.prettyDate(tri.max)) + '</p>' +
      '</div>';
  }

  /* ---- 그날 세부 일정 ---- */
  function openDay(date) {
    var items = visibleItems().filter(function (it) { return it.date === date; });
    var allDay = (S.schedule || []).filter(function (it) { return it.date === date; });
    ui.back = { type: 'day', date: date };
    var rows = items.map(function (it) {
      return dayRowHTML(it, true);
    }).join('');
    var body = '' +
      '<div class="dayhd"><p class="muted small" style="margin:0">' + esc(TD.prettyDate(date)) + ' · ' + items.length + '개' +
      (ui.filter !== 'all' ? ' (필터: ' + esc(ui.filter === 'common' ? '공통' : ui.filter === 'ticket' ? '카드별' : '개인별') + ')' : '') + '</p></div>' +
      (items.length ? '<div class="daylist">' + rows + '</div>' : '<p class="muted small">이 날은 아직 일정이 없습니다.' + (allDay.length ? ' (다른 범위 일정 ' + allDay.length + '개 — 필터를 ‘전체’로 바꾸면 보입니다)' : '') + '</p>') +
      '<p class="muted tiny">시간·제목을 누르면 상세가 열리고, ✏️는 수정, ▶는 유튜브, 💰는 지출 기록입니다.</p>';
    openSheet('📅 ' + TD.prettyDate(date), body,
      '<button class="btn ghost" data-act="additemday" data-date="' + esc(date) + '">＋ 이 날 일정 추가</button>' +
      '<button class="btn primary" data-act="close">닫기</button>');
  }
  function dayRowHTML(it, withScope) {
    return '<div class="dayrow" data-act="openitem" data-id="' + esc(it.id) + '" data-src="day">' +
      '<div class="drtime"><b>' + esc(it.time || '—') + '</b></div>' +
      '<div class="drmain"><b>' + esc(it.title || '(제목 없음)') + '</b>' +
      (withScope ? ' ' + scopeChip(it) : '') +
      (it.location ? '<span class="drloc">📍 ' + esc(it.location) + '</span>' : '') + '</div>' +
      '<div class="dract">' +
      '  <button data-act="edititem" data-id="' + esc(it.id) + '" title="수정">✏️</button>' +
      '  <button data-act="yt" data-id="' + esc(it.id) + '" title="유튜브">▶</button>' +
      '  <button data-act="expense" data-id="' + esc(it.id) + '" title="지출">💰</button>' +
      '  <button data-act="delitem" data-id="' + esc(it.id) + '" title="삭제">🗑</button>' +
      '</div></div>';
  }

  function calcOut() {
    var c = cfg();
    var v = parseFloat(ui.calcAmount);
    if (!v || isNaN(v)) return '0';
    if (ui.calcDir === 'toKRW') return won(toKRW(v, c));
    return nf(fromKRW(v, c)) + ' ' + c.currency;
  }

  function cardHTML(it, i) {
    var cost = itemCostKRW(it);
    var active = i === ui.active;
    return '<div class="tl-card' + (active ? ' now' : '') + (ui.edit ? ' editing' : '') + '" data-idx="' + i + '" data-act="openitem" data-id="' + esc(it.id) + '">' +
      '  <div class="cday"><b>' + esc(it.day || '') + '</b><span>' + esc((it.date || '').replace(/-/g, '.')) + '</span>' + (active ? '<span class="nowtag">NOW</span>' : '') + '</div>' +
      '  <div class="ctime">' + esc(it.time || '') + '</div>' +
      '  <h3>' + esc(it.title || '(제목 없음)') + '</h3>' +
      '  <div class="cscope">' + scopeChip(it) + '</div>' +
      (it.location ? '<p class="cloc">📍 ' + esc(it.location) + '</p>' : '') +
      (cost > 0 ? '<span class="ccost">' + won(cost) + '</span>' : '') +
      (ui.edit ? '<div class="cedit"><button data-act="edititem" data-id="' + esc(it.id) + '">수정</button><button data-act="delitem" data-id="' + esc(it.id) + '">삭제</button></div>' : '') +
      '</div>';
  }

  /* ---------------- 타임라인 스크롤 ---------------- */
  function onTlScroll(e) {
    ui.tlScroll = e.target.scrollTop;
    updateActive();
  }
  function updateActive() {
    var sc = $('.tl-scroll');
    if (!sc) return;
    var cards = $$('.tl-card', sc);
    if (!cards.length) return;
    var anchor = sc.getBoundingClientRect().top + sc.clientHeight * 0.38;
    var best = 0, bestD = 1e9;
    cards.forEach(function (el, i) {
      var r = el.getBoundingClientRect();
      var d = Math.abs(r.top + r.height / 2 - anchor);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best !== ui.active) {
      ui.active = best;
      cards.forEach(function (el, i) { el.classList.toggle('now', i === best); });
      $$('.nowtag', sc).forEach(function (t) { t.remove(); });
      var tag = document.createElement('span');
      tag.className = 'nowtag'; tag.textContent = 'NOW';
      var dayRow = cards[best].querySelector('.cday');
      if (dayRow) dayRow.appendChild(tag);
    }
    var plane = $('#plane');
    if (plane) {
      var r0 = cards[best].getBoundingClientRect(), rs = sc.getBoundingClientRect();
      plane.style.top = (r0.top - rs.top + sc.scrollTop + r0.height / 2 - 14) + 'px';
    }
  }
  function jumpToNow() {
    var sc = $('.tl-scroll');
    if (!sc) return;
    var items = visibleItems();
    var now = new Date();
    var best = 0, bestDiff = 1e15;
    items.forEach(function (it, i) {
      var d = TD.parseYMD(it.date || cfg().start);
      if (!d) return;
      var hm = /(\d{1,2}):(\d{2})/.exec(it.time || '');
      if (hm) d.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
      var diff = Math.abs(d - now);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    });
    var card = $$('.tl-card', sc)[best];
    if (card) sc.scrollTo({ top: card.offsetTop - sc.clientHeight * 0.3, behavior: 'smooth' });
  }

  /* ---------------- 모달 ---------------- */
  function openSheet(title, body, foot) {
    var root = $('#modal');
    root.innerHTML = '<div class="sheetwrap" data-act="close"><div class="sheet" data-stop="1">' +
      '<div class="sheethd"><h2>' + esc(title) + '</h2><button class="x" data-act="close">✕</button></div>' +
      '<div class="sheetbd">' + body + '</div>' +
      (foot ? '<div class="sheetft">' + foot + '</div>' : '') +
      '</div></div>';
    root.classList.add('open');
    document.body.classList.add('noscroll');
  }
  function closeSheet() {
    var root = $('#modal');
    root.classList.remove('open');
    root.innerHTML = '';
    document.body.classList.remove('noscroll');
    ui.sheet = '';
  }

  /* ---- 유튜브 추천 ---- */
  function openYt(id) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0] || {};
    var c = cfg();
    var key = TD.findDest(c.city || c.title || '');
    var dest = key ? TD.DEST[key] : null;
    var topics = (dest && dest.yt && dest.yt.length) ? dest.yt.slice() : [
      (c.city || c.title || '여행') + ' 여행 브이로그',
      (c.city || '여행') + ' 맛집 추천',
      (c.city || '여행') + ' 여행 꿀팁'
    ];
    var rows = topics.map(function (q) {
      return '<a class="ytrow" target="_blank" rel="noopener" href="' + esc('https://www.youtube.com/results?search_query=' + encodeURIComponent(q)) + '">' +
        '<span>▶</span>' + esc(q) + '</a>';
    }).join('');
    var body = '<p class="muted small">' + esc((dest ? (dest.ko[0] + ' · ') : '') + '여행 준비에 도움 되는 영상 검색') + '</p>' +
      rows +
      '<h4 class="sect">이 일정</h4>' +
      '<a class="ytrow" target="_blank" rel="noopener" href="' + esc(TD.ytSearch(c.city || c.title, it.title || '')) + '"><span>▶</span>' + esc((c.city || '') + ' ' + (it.title || '') + ' 검색') + '</a>' +
      '<p class="muted tiny">유튜브 검색 결과로 연결됩니다. 광고·협찬 영상은 걸러서 보세요.</p>';
    openSheet('유튜브로 미리 보기', body, '<button class="btn primary" data-act="close">닫기</button>');
  }

  /* ---- 일정 상세 ---- */
  function openItem(id) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    var c = cfg();
    var cost = itemCostKRW(it);
    var body = '' +
      '<div class="dhead"><div class="dmeta">' + esc(it.day || '') + ' · ' + esc(TD.prettyDate(it.date || c.start)) + ' ' + esc(it.time || '') + '</div>' +
      '<h3>' + esc(it.title || '') + '</h3>' + scopeChip(it) + '</div>' +
      (it.location ? '<a class="locline" target="_blank" rel="noopener" href="' + esc(TD.mapSearch(c.city || c.title, it.location)) + '">📍 ' + esc(it.location) + '<span>지도</span></a>' : '') +
      (it.description ? '<p class="desc">' + esc(it.description) + '</p>' : '') +
      (it.guideTitle || it.guideContent ? '<div class="tipbox"><b>💡 ' + esc(it.guideTitle || '가이드') + '</b><p>' + esc(it.guideContent || '') + '</p></div>' : '') +
      ((it.details || []).length ? '<div class="detbox"><b>체크 포인트</b><ul>' + it.details.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul></div>' : '') +
      '<div class="drow2">' +
      '  <button class="btn ghost" data-act="yt" data-id="' + esc(it.id) + '">▶ 유튜브</button>' +
      '  <a class="btn ghost" target="_blank" rel="noopener" href="https://search.naver.com/search.naver?query=' + encodeURIComponent((c.city || '') + ' ' + (it.title || '') + ' 후기') + '">🔎 후기</a>' +
      '</div>' +
      '<button class="btn wide ' + (cost > 0 ? 'money' : 'ghost') + '" data-act="expense" data-id="' + esc(it.id) + '">' +
      (cost > 0 ? '💰 지출 ' + won(cost) + ' · 내역 보기' : '💰 지출 기록 추가') + '</button>';
    var foot = '<button class="btn ghost" data-act="edititem" data-id="' + esc(it.id) + '">수정</button>' +
      '<button class="btn danger" data-act="delitem" data-id="' + esc(it.id) + '">삭제</button>' +
      '<button class="btn primary" data-act="close">닫기</button>';
    openSheet(it.day + ' 일정', body, foot);
  }

  function dayLabelFor(date) {
    if (!date) return '';
    var d = TD.daysBetween(cfg().start, date);
    if (d === 0) return 'Day 1';
    if (d > 0) return 'Day ' + (d + 1);
    if (d === -1) return 'D-Day';
    return 'D' + d;
  }

  function openItemEdit(id, defaults) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0];
    var isNew = !it;
    defaults = defaults || {};
    if (isNew) {
      var d0 = defaults.date || cfg().start;
      it = {
        id: TD.id('s'), day: dayLabelFor(d0), date: d0, time: '10:00', title: '', location: '',
        description: '', details: [], guideTitle: '', guideContent: '', expenses: [],
        scope: defaults.scope || 'common', ticketId: defaults.ticketId || '', memberId: defaults.memberId || ''
      };
    }
    var sc = it.scope || 'common';
    var opts = '<option value="common"' + (sc === 'common' ? ' selected' : '') + '>공통 일정 · 모두 함께</option>';
    (cfg().tickets || []).forEach(function (t) {
      opts += '<option value="ticket|' + esc(t.id) + '"' + (sc === 'ticket' && it.ticketId === t.id ? ' selected' : '') + '>카드별 · ' + esc(t.label) + '</option>';
    });
    members().forEach(function (m) {
      var tk = ticketById(m.ticketId);
      opts += '<option value="member|' + esc(m.id) + '"' + (sc === 'member' && it.memberId === m.id ? ' selected' : '') + '>개인별 · ' + esc(m.name) + (tk ? ' (' + esc(tk.label) + ')' : '') + '</option>';
    });
    var body = '' +
      '<label>일정 범위 <select id="f_scope">' + opts + '</select></label>' +
      (members().length ? '' : '<p class="muted tiny">개인별 일정을 만들려면 먼저 오른쪽 위 프로필 배지를 눌러 이름·소속을 정해 주세요.</p>') +
      '<div class="form2">' +
      '  <label>구분 <input id="f_day" value="' + esc(it.day) + '" placeholder="Day 1"></label>' +
      '  <label>날짜 <input id="f_date" type="date" value="' + esc(it.date) + '"></label>' +
      '</div>' +
      '<label>시간 <input id="f_time" value="' + esc(it.time) + '" placeholder="10:00"></label>' +
      '<label>제목 <input id="f_title" value="' + esc(it.title) + '" placeholder="예: 호핑투어 출발"></label>' +
      '<label>장소 <input id="f_loc" value="' + esc(it.location) + '" placeholder="예: 제셀톤 포인트"></label>' +
      '<label>설명 <textarea id="f_desc" rows="3">' + esc(it.description) + '</textarea></label>' +
      '<label>체크 포인트 (한 줄에 하나씩) <textarea id="f_details" rows="3">' + esc((it.details || []).join('\n')) + '</textarea></label>' +
      '<label>가이드 제목 <input id="f_gt" value="' + esc(it.guideTitle) + '"></label>' +
      '<label>가이드 내용 <textarea id="f_gc" rows="3">' + esc(it.guideContent) + '</textarea></label>';
    openSheet(isNew ? '일정 추가' : '일정 수정', body,
      '<button class="btn ghost" data-act="cancelitem">취소</button><button class="btn primary" data-act="saveitem" data-id="' + esc(it.id) + '" data-new="' + (isNew ? '1' : '') + '">저장</button>');
  }

  function saveItemForm(id, isNew) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0];
    var sel = $('#f_scope') ? $('#f_scope').value : 'common';
    var parts = String(sel).split('|');
    var scope = parts[0] || 'common';
    var sid = parts[1] || '';
    var data = {
      day: $('#f_day').value.trim(),
      date: $('#f_date').value,
      time: $('#f_time').value.trim(),
      title: $('#f_title').value.trim() || '새 일정',
      location: $('#f_loc').value.trim(),
      description: $('#f_desc').value.trim(),
      details: $('#f_details').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
      guideTitle: $('#f_gt').value.trim(),
      guideContent: $('#f_gc').value.trim(),
      scope: scope === 'ticket' && sid ? 'ticket' : scope === 'member' && sid ? 'member' : 'common',
      ticketId: scope === 'ticket' ? sid : '',
      memberId: scope === 'member' ? sid : ''
    };
    if (!it) {
      it = { id: id, expenses: [] };
      S.schedule.push(it);
      S.schedule.sort(byDateTime);
    }
    Object.keys(data).forEach(function (k) { it[k] = data[k]; });
    touch(); render(); backTo();
    toast('일정을 저장했어요 · ' + (scopeName(it)), true);
  }

  function backTo() {
    var b = ui.back;
    closeSheet();
    if (b && b.type === 'day') openDay(b.date);
    else if (b && b.type === 'ticket') openTicket(b.id);
  }

  function deleteItem(id) {
    if (!confirm('이 일정을 삭제할까요?')) return;
    S.schedule = (S.schedule || []).filter(function (x) { return x.id !== id; });
    touch(); render(); backTo();
  }

  /* ---- 티켓(카드) 전용 일정 서랍 ---- */
  function openTicket(tid) {
    var t = ticketById(tid);
    if (!t) return;
    var c = cfg();
    ui.back = { type: 'ticket', id: tid };
    ui.sheet = 'ticket';
    var n = ddayOf(t.date || c.start);
    var cd = (S.schedule || []).filter(function (it) { return scopeOf(it) === 'ticket' && it.ticketId === tid; }).sort(byDateTime);
    var mems = membersOfTicket(tid);
    function rows(list) {
      if (!list.length) return '<p class="muted small" style="margin:2px 0 6px">아직 일정이 없습니다.</p>';
      return '<div class="drawlist">' + list.map(function (it) { return dayRowHTML(it, false); }).join('') + '</div>';
    }
    var body = '' +
      '<div class="drawhd">' +
      '  <div class="who">' + esc(t.label) + (t.pax ? ' <span class="pax">' + esc(t.pax) + '</span>' : '') +
      (t.status ? ' <span class="tkbadge">' + esc(t.status) + '</span>' : '') + '</div>' +
      '  <div class="drawmeta">' + esc(t.fromLabel || t.fromCode || c.fromCode || '—') + ' → ' + esc(t.toLabel || t.toCode || c.toCode || '—') +
      ' · ' + esc(TD.prettyDate(t.date || c.start)) + (n === null ? '' : ' · ' + (n > 0 ? 'D-' + n : n === 0 ? 'D-DAY' : 'D+' + (-n))) + '</div>' +
      '</div>' +
      '<div class="tkacts">' +
      '  <button class="btn ghost" data-act="tkedit" data-tk="' + esc(tid) + '">✏️ 카드 정보 수정</button>' +
      '  <button class="btn danger" data-act="tkdelcard" data-tk="' + esc(tid) + '">🗑 카드 삭제</button>' +
      '</div>' +
      '<h4 class="sect">카드 일정 · ' + esc(t.label) + ' 전체</h4>' +
      rows(cd) +
      '<button class="btn ghost wide" data-act="addticketitem" data-id="' + esc(tid) + '">＋ ' + esc(t.label) + ' 카드 일정 추가</button>' +
      '<h4 class="sect">개인별 일정 · 구성원</h4>' +
      (mems.length ? mems.map(function (m) {
        var mi = (S.schedule || []).filter(function (it) { return scopeOf(it) === 'member' && it.memberId === m.id; }).sort(byDateTime);
        return '<div class="memcard">' +
          '<div class="memhd"><b>' + esc(m.name) + '</b>' + (m.id === meId() ? '<i class="lme">나</i>' : '') +
          '<button class="ckx del" data-act="delmember" data-id="' + esc(m.id) + '" title="구성원 삭제">✕</button></div>' +
          '<label class="spacelb">개인 공간 이름 <input class="msp" data-msp="' + esc(m.id) + '" value="' + esc(m.personalSpaceName || '') + '" placeholder="예: ' + esc(m.name) + '의 일정" maxlength="20"></label>' +
          rows(mi) +
          '<button class="btn ghost wide" data-act="addmemberitem" data-id="' + esc(m.id) + '">＋ ' + esc(m.name) + ' 개인 일정 추가</button>' +
          '</div>';
      }).join('') : '<p class="muted small">이 카드에 속한 구성원이 아직 없습니다. 아래에서 구성원을 추가하거나, 헤더의 👤 배지에서 내 소속을 골라 주세요.</p>') +
      '<div class="addrow"><input id="newmem" placeholder="구성원 이름 (예: 혜진)" maxlength="20"><button class="btn primary" data-act="addmember" data-id="' + esc(tid) + '">＋ 구성원</button></div>' +
      '<p class="muted tiny">여기서 만든 카드·개인 일정은 <b>여행 가이드 &amp; 일정</b> 달력·타임라인에 그대로 나타납니다.</p>';
    openSheet('🎫 ' + t.label + ' · 카드 & 개인 일정', body,
      '<button class="btn ghost" data-act="drawerfilter" data-id="' + esc(tid) + '">📅 달력에서 보기</button>' +
      '<button class="btn primary" data-act="close">닫기</button>');
  }

  /* ---- 카드(티켓) 추가 · 편집 · 삭제 ---- */
  function accentOptions(cur) {
    var list = [['coral', '🔴 산호색'], ['teal', '🟢 청록색'], ['gold', '🟡 금색']];
    return list.map(function (p) {
      return '<option value="' + p[0] + '"' + (p[0] === cur ? ' selected' : '') + '>' + p[1] + '</option>';
    }).join('');
  }
  function openTicketEdit(tid) {
    var c = cfg();
    var t = tid ? ticketById(tid) : null;
    var isNew = !t;
    var d = t || {
      label: '', pax: '', fromCode: c.fromCode || '', fromLabel: '', toCode: c.toCode || '',
      toLabel: '', accent: 'coral', status: '', date: c.start, note: ''
    };
    // 서랍에서 열었으면 저장 뒤 서랍으로, 설정에서 열었으면 설정으로 돌아온다
    ui.tkBack = (tid && ui.sheet === 'ticket') ? tid : (ui.sheet === 'settings' ? 'settings' : '');
    ui.sheet = 'tkedit';
    var body = '' +
      '<p class="muted small" style="margin-top:0">카드 한 장이 한 일행의 여행 티켓입니다. 여기서 고치면 대시보드 카드와 전체 설정에 똑같이 반영됩니다.</p>' +
      '<label>카드 이름 <input id="t_label" value="' + esc(d.label) + '" placeholder="예: PYU · PYU Family" maxlength="24"></label>' +
      '<label>인원·구성 태그 (선택) <input id="t_pax" value="' + esc(d.pax) + '" placeholder="예: 1 ADULT · 2 ADULTS · 2 KIDS" maxlength="32"></label>' +
      '<div class="form2">' +
      '  <label>출발지 코드 <input id="t_from" value="' + esc(d.fromCode) + '" placeholder="ICN" maxlength="6"></label>' +
      '  <label>출발지 표시 (선택) <input id="t_fromlabel" value="' + esc(d.fromLabel) + '" placeholder="예: 호주" maxlength="12"></label>' +
      '</div>' +
      '<div class="form2">' +
      '  <label>도착지 코드 <input id="t_to" value="' + esc(d.toCode) + '" placeholder="CEB" maxlength="6"></label>' +
      '  <label>도착지 표시 (선택) <input id="t_tolabel" value="' + esc(d.toLabel) + '" placeholder="예: 세부" maxlength="12"></label>' +
      '</div>' +
      '<div class="form2">' +
      '  <label>확정 출발일 <input id="t_date" type="date" value="' + esc(d.date || c.start) + '"></label>' +
      '  <label>상태 배지 <input id="t_status" list="statlist" value="' + esc(d.status) + '" placeholder="예정 · 확정" maxlength="8">' +
      '    <datalist id="statlist"><option>예정</option><option>확정</option><option>미정</option><option>취소</option></datalist></label>' +
      '</div>' +
      '<label>하단 설명 문구 (선택) <input id="t_note" value="' + esc(d.note) + '" placeholder="예: 출발 창 2027.06.25 ~ 06.28 · 체류 7~10일" maxlength="160"></label>' +
      '<label>포인트 색상 <select id="t_accent">' + accentOptions(d.accent) + '</select></label>' +
      '<p class="muted tiny">비워 두면 공항 코드는 여행 전체 설정(출발·도착 공항)을 그대로 따릅니다.</p>';
    openSheet(isNew ? '＋ 새 카드(일행) 추가' : '✏️ 카드 정보 수정', body,
      '<button class="btn ghost" data-act="' + (ui.tkBack === 'settings' ? 'settings' : ui.tkBack ? 'ticketdraw' : 'close') + '"' +
      (ui.tkBack && ui.tkBack !== 'settings' ? ' data-tk="' + esc(ui.tkBack) + '"' : '') + '>취소</button>' +
      '<button class="btn primary" data-act="saveticket" data-tk="' + esc(tid || '') + '" data-new="' + (isNew ? '1' : '') + '">' + (isNew ? '카드 추가' : '저장') + '</button>');
  }

  function saveTicketForm(tid, isNew) {
    var c = cfg();
    c.tickets = c.tickets || [];
    var v = function (id) { var el = $('#' + id); return el ? String(el.value || '').trim() : ''; };
    var label = v('t_label') || (isNew ? '새 카드' : '');
    if (!label) { toast('카드 이름을 입력하세요', false); return; }
    var t = tid ? ticketById(tid) : null;
    if (!t) { t = { id: TD.id('t') }; c.tickets.push(t); }
    t.label = label.slice(0, 24);
    t.pax = v('t_pax').slice(0, 32);
    t.fromCode = v('t_from').toUpperCase().slice(0, 6);
    t.fromLabel = v('t_fromlabel').slice(0, 12);
    t.toCode = v('t_to').toUpperCase().slice(0, 6);
    t.toLabel = v('t_tolabel').slice(0, 12);
    t.date = v('t_date') || c.start;
    t.status = v('t_status').slice(0, 8);
    t.note = v('t_note').slice(0, 160);
    t.accent = v('t_accent') === 'teal' ? 'teal' : v('t_accent') === 'gold' ? 'gold' : 'coral';
    var back = ui.tkBack; ui.tkBack = '';
    touch();
    if (back === 'settings') openSettings();
    else if (back && ticketById(back)) openTicket(back);
    else { ui.sheet = ''; closeSheet(); }
    render();
    toast(isNew ? '카드를 추가했어요 · ' + t.label : '카드 정보를 저장했어요 · ' + t.label, true);
  }

  function deleteTicket(tid) {
    var t = ticketById(tid);
    if (!t) return;
    var c = cfg();
    var mems = membersOfTicket(tid);
    var memIds = mems.map(function (m) { return m.id; });
    var cardItems = (S.schedule || []).filter(function (it) { return scopeOf(it) === 'ticket' && it.ticketId === tid; }).length;
    var memItems = (S.schedule || []).filter(function (it) { return scopeOf(it) === 'member' && memIds.indexOf(it.memberId) >= 0; }).length;
    var msg = '‘' + (t.label || '카드') + '’ 카드를 삭제할까요?';
    if (cardItems || memItems || mems.length) {
      msg += '\n\n이 카드의 일정 ' + cardItems + '개' + (mems.length ? ' · 구성원 ' + mems.length + '명의 개인 일정 ' + memItems + '개' : '') + '도 함께 삭제됩니다.';
    }
    if (!confirm(msg)) return;
    c.tickets = (c.tickets || []).filter(function (x) { return x.id !== tid; });
    S.members = members().filter(function (m) { return m.ticketId !== tid; });
    S.schedule = (S.schedule || []).filter(function (it) {
      if (it.ticketId === tid) return false;
      if (it.memberId && memIds.indexOf(it.memberId) >= 0) return false;
      return true;
    });
    (S.checklist || []).forEach(function (l) {
      if (memIds.indexOf(l.ownerId) >= 0) l.ownerId = '';
      l.sharedWith = (l.sharedWith || []).filter(function (x) { return memIds.indexOf(x) < 0; });
    });
    if (memIds.indexOf(meId()) >= 0) setMeId('');
    if (ui.filterTicket === tid) ui.filterTicket = '';
    if (memIds.indexOf(ui.filterMember) >= 0) ui.filterMember = '';
    ui.back = null; ui.tkBack = ''; ui.sheet = '';
    closeSheet(); saveView(); touch(); render();
    toast('카드를 삭제했어요 · ' + (t.label || ''), true);
  }

  /* ---- 내 프로필 (이름 · 소속 카드) ---- */
  function openMe(firstTime) {
    var m = me();
    var tickets = cfg().tickets || [];
    var selT = m ? m.ticketId : ((ui.meTicket && ticketById(ui.meTicket)) ? ui.meTicket : ((tickets[0] || {}).id || ''));
    ui.meTicket = selT;
    var others = members();
    var body = '' +
      (firstTime ? '<p class="muted small">이 방에서 나를 알아볼 이름과 소속 카드를 정해 주세요. 헤더의 👤 배지를 누르면 언제든 바꿀 수 있어요.</p>' : '') +
      '<label>내 이름 (닉네임) <input id="me_name" value="' + esc(m ? m.name : '') + '" placeholder="예: 용운" maxlength="20" autocomplete="nickname"></label>' +
      '<p class="lbl">소속 카드</p>' +
      '<div class="tkpick">' + tickets.map(function (t) {
        return '<button class="tkpickc' + (t.id === selT ? ' on' : '') + '" data-act="mepick" data-id="' + esc(t.id) + '"><b>' + esc(t.label) + '</b><span>' + esc(t.pax || '') + '</span><i>' + esc(TD.prettyDate(t.date || cfg().start).slice(0, 10)) + '</i></button>';
      }).join('') + '</div>' +
      '<input type="hidden" id="me_ticket" value="' + esc(selT) + '">' +
      '<label>개인 공간 이름 (선택) <input id="me_space" value="' + esc(m ? (m.personalSpaceName || '') : '') + '" placeholder="예: 용운의 일정" maxlength="20"></label>' +
      (others.length ? '<p class="lbl">이 방의 구성원 (' + others.length + '명)</p><div class="memlist">' + others.map(function (x) {
        var tk = ticketById(x.ticketId);
        return '<button class="memrow' + (m && x.id === m.id ? ' on' : '') + '" data-act="pickme" data-id="' + esc(x.id) + '">' +
          '<b>' + esc(x.name) + '</b><span>' + esc(tk ? tk.label : '') + (x.personalSpaceName ? ' · ' + esc(x.personalSpaceName) : '') + '</span>' +
          (m && x.id === m.id ? '<i>나</i>' : '') + '</button>';
      }).join('') + '</div>' : '') +
      '<p class="muted tiny">이름·소속은 이 방을 함께 보는 모든 사람에게 공유됩니다. 내 선택은 이 기기에만 기억됩니다.</p>';
    openSheet(firstTime ? '👤 이름과 소속을 선택해 주세요' : '👤 내 프로필', body,
      '<button class="btn ghost" data-act="' + (firstTime ? 'meskip' : 'close') + '">' + (firstTime ? '건너뛰기' : '닫기') + '</button>' +
      '<button class="btn primary" data-act="saveme">저장</button>');
  }

  function saveMe() {
    var clean = function (v, n) { return String(v || '').replace(/[<>]/g, '').trim().slice(0, n || 20); };
    var name = clean($('#me_name') ? $('#me_name').value : '');
    var tid = ($('#me_ticket') ? $('#me_ticket').value : '');
    var space = clean($('#me_space') ? $('#me_space').value : '');
    if (!name) { toast('이름을 입력하세요', false); return; }
    if (!tid || !ticketById(tid)) { toast('소속 카드를 골라 주세요', false); return; }
    S.members = S.members || [];
    var m = me();
    if (!m) {
      m = { id: TD.id('u'), name: name, ticketId: tid, personalSpaceName: space };
      S.members.push(m);
      setMeId(m.id);
    } else {
      m.name = name; m.ticketId = tid; m.personalSpaceName = space;
    }
    var list = ensureMemberList(m);
    if (list) S.currentUser = list.id;
    touch(); closeSheet(); render();
    toast('프로필 저장 · ' + name + ' · ' + ((ticketById(tid) || {}).label || ''), true);
  }

  function maybeAskMe() {
    if (ui.askedMe || meId() || auth.locked || $('#lockwrap') || $('#cg_invite')) return;
    try { if (localStorage.getItem('cebu_me_skip_' + tripId) === '1') return; } catch (e) { }
    if (!S || !S.cfg) return;
    var md = $('#modal');
    if (md && md.classList.contains('open')) return;
    ui.askedMe = true;
    openMe(true);
  }

  /* ---- 지출 ---- */
  function openExpense(id) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    it.expenses = it.expenses || [];
    var c = cfg();
    var list = it.expenses.length ? it.expenses.map(function (e) {
      return '<div class="exprow"><span class="cat">' + esc(e.category || '기타') + '</span>' +
        '<span class="amt">' + (e.currency === 'KRW' ? won(e.amount) : nf(e.amount) + ' ' + e.currency) + '</span>' +
        '<span class="krw">' + won(e.currency === 'KRW' ? e.amount : toKRW(e.amount, cfg())) + '</span>' +
        '<button class="del" data-act="delexpense" data-id="' + esc(it.id) + '" data-exp="' + esc(e.id) + '">✕</button></div>';
    }).join('') : '<p class="muted small">기록된 지출이 없습니다.</p>';
    var body = '' +
      '<p class="muted small">' + esc(it.title) + ' · ' + esc(it.day || '') + '</p>' +
      '<div class="explist">' + list + '</div>' +
      '<div class="form2">' +
      '  <label>금액 <input id="e_amt" type="number" inputmode="decimal" placeholder="0"></label>' +
      '  <label>통화 <select id="e_cur"><option value="KRW">원(KRW)</option><option value="' + esc(c.currency) + '"' + (c.currency === 'KRW' ? ' disabled' : '') + '>' + esc(c.currency) + '</option></select></label>' +
      '</div>' +
      '<label>항목 <input id="e_cat" list="catlist" placeholder="식비 · 교통 · 입장료 …">' +
      '<datalist id="catlist"><option>식비</option><option>교통</option><option>숙박</option><option>입장료</option><option>쇼핑</option><option>기타</option></datalist></label>' +
      '<label>메모 <input id="e_note" placeholder="선택"></label>';
    openSheet('지출 기록', body,
      '<button class="btn primary" data-act="addexpense" data-id="' + esc(it.id) + '">추가</button>');
  }
  function addExpense(id) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    var amt = parseFloat($('#e_amt').value);
    if (!amt || amt <= 0) { toast('금액을 입력하세요', false); return; }
    it.expenses = it.expenses || [];
    it.expenses.push({ id: TD.id('e'), amount: amt, currency: $('#e_cur').value, category: $('#e_cat').value.trim() || '기타', note: $('#e_note').value.trim() });
    touch(); openExpense(id); render();
  }
  function delExpense(id, eid) {
    var it = (S.schedule || []).filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    it.expenses = (it.expenses || []).filter(function (e) { return e.id !== eid; });
    touch(); openExpense(id); render();
  }

  /* ---- 가계부 ---- */
  function openBudget() {
    var c = cfg();
    var total = totalCostKRW();
    var byCat = {};
    (S.schedule || []).forEach(function (it) {
      (it.expenses || []).forEach(function (e) {
        var k = e.category || '기타';
        byCat[k] = (byCat[k] || 0) + (e.currency === 'KRW' ? Number(e.amount) : toKRW(e.amount, c));
      });
    });
    var cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
    var bars = cats.map(function (k) {
      var pct = total ? Math.round(byCat[k] / total * 100) : 0;
      return '<div class="barrow"><span>' + esc(k) + '</span><div class="bar"><i style="width:' + pct + '%"></i></div><b>' + won(byCat[k]) + '</b></div>';
    }).join('');
    var rows = [];
    (S.schedule || []).forEach(function (it) {
      (it.expenses || []).forEach(function (e) {
        rows.push('<div class="exprow"><span class="cat">' + esc(it.day || '') + ' ' + esc(e.category || '') + '</span>' +
          '<span class="amt">' + (e.currency === 'KRW' ? won(e.amount) : nf(e.amount) + ' ' + e.currency) + '</span>' +
          '<span class="krw">' + won(e.currency === 'KRW' ? e.amount : toKRW(e.amount, c)) + '</span>' +
          '<button class="del" data-act="delexpense" data-id="' + esc(it.id) + '" data-exp="' + esc(e.id) + '">✕</button></div>');
      });
    });
    var perDay = nights() + 1;
    var PAXN = { family: 4, parents: 2, couple: 2, friends: 2, adults: 3, solo: 1 };
    var paxN = PAXN[c.party] || 1;
    var est = 90000 * perDay * paxN;
    var body = '' +
      '<div class="sumcard"><span>총 지출</span><b>' + won(total) + '</b><i>약 ' + nf(fromKRW(total, c)) + ' ' + esc(c.currency) + '</i></div>' +
      (bars ? '<div class="bars">' + bars + '</div>' : '<p class="muted small">지출을 기록하면 항목별 비중이 보입니다.</p>') +
      '<p class="muted small">참고용 예상 경비: 약 ' + won(est) + ' (1인 1일 9만원 × ' + (perDay) + '일 × ' + paxN + '명) — 실제와 다를 수 있어요.</p>' +
      '<h4 class="sect">내역</h4><div class="explist">' + (rows.join('') || '<p class="muted small">아직 지출 내역이 없습니다.</p>') + '</div>';
    openSheet('가계부 · 예산', body,
      '<button class="btn ghost" data-act="csv">CSV 내보내기</button><button class="btn primary" data-act="close">닫기</button>');
  }
  function exportCSV() {
    var c = cfg();
    var lines = ['Day,Date,Time,Title,Category,Currency,Amount,KRW,Note'];
    (S.schedule || []).forEach(function (it) {
      (it.expenses || []).forEach(function (e) {
        lines.push(['"' + (it.day || '') + '"', it.date || '', it.time || '', '"' + (it.title || '').replace(/"/g, '""') + '"',
          '"' + (e.category || '') + '"', e.currency, e.amount,
          Math.round(e.currency === 'KRW' ? e.amount : toKRW(e.amount, c)), '"' + (e.note || '') + '"'].join(','));
      });
    });
    download('가계부_' + tripId + '_' + todayStr() + '.csv', lines.join('\n'), 'text/csv');
  }

  /* ---- 준비물 (개인 목록 · 공동 작성) ---- */
  function openChecklist() {
    S.checklist = S.checklist || [];
    if (!S.checklist.length) S.checklist.push({ id: 1, name: '나', ownerId: '', sharedWith: [], data: TD.buildChecklist(cfg()) });
    var cur = currentList();
    if (!cur) cur = S.checklist[0];
    S.currentUser = cur.id;
    var data = cur.data || {};
    var cats = Object.keys(data);
    if (!ui.chkCat || cats.indexOf(ui.chkCat) < 0) ui.chkCat = cats[0] || '기타';
    var prog = checklistProgress(data);
    var catPct = function (cat) {
      var p = checklistProgress((function () { var o = {}; o[cat] = data[cat]; return o; })());
      return p.pct;
    };
    var chips = S.checklist.map(function (l) {
      return '<button class="lchip' + (String(l.id) === String(cur.id) ? ' on' : '') + '" data-act="chklist" data-id="' + esc(l.id) + '">' +
        (listShared(l) ? '👥 ' : '👤 ') + esc(l.name) + '</button>';
    }).join('');
    var who = listShared(cur) ? listWho(cur) : '';
    var mine = !!meId() && ((cur.ownerId && cur.ownerId === meId()) || (cur.sharedWith || []).indexOf(meId()) >= 0);
    var items = (data[ui.chkCat] || []).map(function (it) {
      return '<div class="ckitem' + (it.checked ? ' done' : '') + (it.excluded ? ' skip' : '') + '">' +
        '<button class="ckbox" data-act="chktoggle" data-cat="' + esc(ui.chkCat) + '" data-id="' + esc(it.id) + '">' + (it.checked ? '✓' : '') + '</button>' +
        '<button class="ckname" data-act="chkrename" data-cat="' + esc(ui.chkCat) + '" data-id="' + esc(it.id) + '">' + esc(it.name) + '</button>' +
        (it.count ? '<span class="ckcount" data-act="chkcount" data-cat="' + esc(ui.chkCat) + '" data-id="' + esc(it.id) + '">' + esc(it.count) + '</span>' : '') +
        '<button class="ckx" data-act="chkexclude" data-cat="' + esc(ui.chkCat) + '" data-id="' + esc(it.id) + '" title="제외">' + (it.excluded ? '↺' : '⊘') + '</button>' +
        '<button class="ckx del" data-act="chkdel" data-cat="' + esc(ui.chkCat) + '" data-id="' + esc(it.id) + '">✕</button>' +
        '</div>';
    }).join('');
    var body = '' +
      '<div class="lchips">' + chips + '</div>' +
      '<div class="listhd">' +
      '  <div class="lhrow"><b>' + esc(cur.name) + '</b>' + listBadge(cur) + (mine ? '<em class="lme">내 목록</em>' : '') + '</div>' +
      (who ? '  <p class="lhwho">👥 함께 작성: ' + esc(who) + '</p>' : '  <p class="lhwho muted">나만 보는 목록입니다. 구성원을 초대하면 함께 고칠 수 있어요.</p>') +
      '  <div class="lhbtns">' +
      '    <button class="btn ghost" data-act="listshare" data-id="' + esc(cur.id) + '">' + (listShared(cur) ? '👥 공동 작성자 관리' : '👥 구성원 초대 / 공동 작성') + '</button>' +
      '    <button class="btn ghost" data-act="chkuserrename">목록 이름 변경</button>' +
      (S.checklist.length > 1 ? '    <button class="btn danger" data-act="chklistdel" data-id="' + esc(cur.id) + '">목록 삭제</button>' : '') +
      '  </div>' +
      '</div>' +
      '<div class="prog"><div class="bar"><i style="width:' + prog.pct + '%"></i></div><span>' + prog.done + ' / ' + prog.total + ' · ' + prog.pct + '%</span></div>' +
      '<div class="cats">' + cats.map(function (cat) {
        return '<button class="catchip' + (cat === ui.chkCat ? ' on' : '') + '" data-act="chkcat" data-cat="' + esc(cat) + '">' + esc(cat) + ' <i>' + catPct(cat) + '%</i></button>';
      }).join('') + '</div>' +
      '<div class="cklist">' + (items || '<p class="muted small">항목이 없습니다.</p>') + '</div>' +
      '<div class="addrow"><input id="cknew" placeholder="준비물 추가 (예: 우산)"><input id="cknewcount" placeholder="수량" class="w10"><button class="btn primary" data-act="chkadd" data-cat="' + esc(ui.chkCat) + '">추가</button></div>' +
      '<div class="addrow"><input id="newlist" placeholder="새 준비물 목록 이름 (예: 아이 가방)"><button class="btn primary" data-act="listadd">＋ 새 목록</button></div>' +
      '<p class="muted small">목록은 <b>👤 개인</b>과 <b>👥 공동</b>으로 나뉩니다. 공동 목록은 초대한 구성원 모두가 함께 보고 항목을 추가·수정·체크할 수 있으며, 변경은 서버에 저장되어 모든 기기에 보입니다.</p>';
    openSheet('🎒 준비물 · ' + cur.name, body, '<button class="btn primary" data-act="close">닫기</button>');
  }

  /* ---- 구성원 초대 → 공동 준비물 목록 ---- */
  function openListInvite(lid) {
    var l = (S.checklist || []).filter(function (x) { return String(x.id) === String(lid); })[0];
    if (!l) return;
    var mems = members();
    if (!mems.length) {
      openSheet('👥 구성원 초대',
        '<p class="muted small">아직 이 방에 구성원이 없습니다. 먼저 이름과 소속 카드를 정한 구성원이 있어야 초대할 수 있어요.</p>' +
        '<p class="muted tiny">오른쪽 위 프로필 배지(👤)를 누르면 이름·소속을 정할 수 있고, 디데이 탭의 카드를 눌러 구성원을 추가할 수도 있습니다.</p>',
        '<button class="btn ghost" data-act="close">닫기</button><button class="btn primary" data-act="me">＋ 이름·소속 정하기</button>');
      return;
    }
    ui.inviteList = l.id;
    var sel = (l.sharedWith || []).slice();
    var rows = mems.map(function (m) {
      var t = ticketById(m.ticketId);
      var isOwner = l.ownerId && m.id === l.ownerId;
      var on = isOwner || sel.indexOf(m.id) >= 0;
      return '<label class="invrow' + (on ? ' on' : '') + '">' +
        '<input type="checkbox" data-inv="' + esc(m.id) + '"' + (on ? ' checked' : '') + (isOwner ? ' disabled' : '') + '>' +
        '<span class="invmain"><b>' + esc(m.name) + '</b><i>' + esc(t ? t.label : '소속 없음') + (m.personalSpaceName ? ' · ' + esc(m.personalSpaceName) : '') + '</i></span>' +
        (isOwner ? '<em>만든 사람</em>' : '') +
        '</label>';
    }).join('');
    var body = '' +
      '<p class="muted small">이 준비물 목록을 함께 작성할 구성원을 골라 주세요. 초대된 구성원은 같은 목록을 함께 보고 항목을 추가·수정·체크·제외할 수 있습니다.</p>' +
      rows +
      '<p class="muted tiny">모두 해제하면 다시 👤 개인 목록이 됩니다. 초대 내용도 서버에 저장되어 방을 함께 보는 모든 사람에게 보입니다.</p>';
    openSheet('👥 구성원 초대 · ' + l.name, body,
      '<button class="btn ghost" data-act="checklist">취소</button>' +
      '<button class="btn primary" data-act="dosaveinvite" data-id="' + esc(l.id) + '">초대 저장</button>');
  }
  function saveListInvite(lid) {
    var l = (S.checklist || []).filter(function (x) { return String(x.id) === String(lid); })[0];
    if (!l) return;
    var picked = $$('[data-inv]').filter(function (x) { return x.checked && !x.disabled; }).map(function (x) { return x.getAttribute('data-inv'); });
    l.sharedWith = picked;
    if (picked.length && !l.ownerId) l.ownerId = meId() || '';
    touch(); openChecklist(); render();
    var n = listParticipants(l).length;
    toast(picked.length ? '👥 공동 목록으로 저장했어요 · ' + n + '명이 함께 작성' : '👤 개인 목록으로 되돌렸어요', true);
  }

  function chkUpdate(mut) {
    var l = currentList();
    if (!l) return;
    l.data = l.data || {};
    mut(l.data);
    touch(); openChecklist(); render();
  }

  /* ---- 자료실 ---- */
  function openArchive() {
    var body = '' +
      '<div class="archtabs">' +
      '  <button class="' + (ui.archTab === 'memo' ? 'on' : '') + '" data-act="archtab" data-tab="memo">📝 메모</button>' +
      '  <button class="' + (ui.archTab === 'photo' ? 'on' : '') + '" data-act="archtab" data-tab="photo">🖼 사진</button>' +
      '  <button class="' + (ui.archTab === 'file' ? 'on' : '') + '" data-act="archtab" data-tab="file">📄 파일</button>' +
      '</div><div id="archbody"><p class="muted small">불러오는 중…</p></div>';
    openSheet('자료실', body, '<button class="btn primary" data-act="close">닫기</button>');
    renderArchive();
  }
  function renderArchive() {
    var box = $('#archbody');
    if (!box) return;
    if (ui.archTab === 'memo') {
      var memos = (S.archive && S.archive.memos) || [];
      box.innerHTML =
        '<div class="memolist">' + (memos.length ? memos.map(function (m) {
          return '<div class="memocard"><div class="mh"><b>' + esc(m.title) + '</b><button class="ckx del" data-act="memodel" data-id="' + esc(m.id) + '">✕</button></div>' +
            '<p>' + esc(m.content) + '</p><span class="muted small">' + esc((m.at || '').slice(0, 10)) + ' · 서버 공유</span></div>';
        }).join('') : '<p class="muted small">저장된 메모가 없습니다.</p>') + '</div>' +
        '<label>제목 <input id="m_title" placeholder="예: 숙소 비밀번호"></label>' +
        '<label>내용 <textarea id="m_body" rows="3" placeholder="자유롭게 적어 두세요"></textarea></label>' +
        '<button class="btn primary wide" data-act="memoadd">메모 저장 (모두에게 공유)</button>';
    } else if (ui.archTab === 'photo') {
      var photos = (S._photos || []);
      box.innerHTML = '<p class="notice">사진은 이 기기(브라우저)에만 저장됩니다. 다른 기기에서는 보이지 않아요.</p>' +
        '<div class="photogrid">' + (photos.length ? photos.map(function (p) {
          return '<figure class="photo"><img src="' + p.dataUrl + '" alt=""><button class="ckx del" data-act="photodel" data-id="' + esc(p.id) + '">✕</button></figure>';
        }).join('') : '<p class="muted small">사진이 없습니다.</p>') + '</div>' +
        '<div class="addrow"><input type="file" id="photofile" accept="image/*" multiple><button class="btn primary" data-act="photoadd">사진 추가</button></div>';
    } else {
      var files = (S._files || []);
      box.innerHTML = '<p class="notice">파일은 이 기기(브라우저)에만 저장됩니다. PDF·엑셀·워드·이미지는 바로 열어 볼 수 있어요.</p>' +
        '<div class="filelist">' + (files.length ? files.map(function (f) {
          return '<div class="filerow"><button class="fname" data-act="fileview" data-id="' + esc(f.id) + '">📄 ' + esc(f.name) + '</button>' +
            '<span class="fsize">' + esc(f.size) + '</span>' +
            '<button class="ckx" data-act="filedl" data-id="' + esc(f.id) + '">⤓</button>' +
            '<button class="ckx del" data-act="filedel" data-id="' + esc(f.id) + '">✕</button></div>';
        }).join('') : '<p class="muted small">올린 파일이 없습니다.</p>') + '</div>' +
        '<div class="addrow"><input type="file" id="fileinput" multiple><button class="btn primary" data-act="fileadd">파일 올리기</button></div>';
    }
  }

  /* ---- IndexedDB (사진·파일, 방별 분리) ---- */
  var idb = {
    db: null,
    open: function () {
      var self = this;
      return new Promise(function (resolve, reject) {
        if (self.db) return resolve(self.db);
        var req = indexedDB.open('tripFiles', 1);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
        };
        req.onsuccess = function (e) { self.db = e.target.result; resolve(self.db); };
        req.onerror = function (e) { reject(e.target.error); };
      });
    },
    get: function (key) {
      return this.open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction('files', 'readonly');
          var r = tx.objectStore('files').get(key);
          r.onsuccess = function () { resolve(r.result || { photos: [], files: [] }); };
          r.onerror = function () { reject(r.error); };
        });
      });
    },
    set: function (key, val) {
      return this.open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction('files', 'readwrite');
          tx.objectStore('files').put(val, key);
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    }
  };
  function loadFiles() {
    return idb.get('trip:' + tripId).then(function (v) {
      S._photos = v.photos || [];
      S._files = v.files || [];
    }).catch(function () { S._photos = []; S._files = []; });
  }
  function saveFiles() {
    return idb.set('trip:' + tripId, { photos: S._photos || [], files: S._files || [] }).catch(function () { });
  }

  /* ---- 방 ---- */
  function openRooms() {
    var rooms = roomList();
    var list = rooms.map(function (r) {
      return '<button class="roomrow' + (r.id === tripId ? ' on' : '') + '" data-act="switchroom" data-id="' + esc(r.id) + '">' +
        '<b>' + (r.locked ? '🔒 ' : '') + esc(r.title || r.id) + '</b><span>' + esc(r.city || '') + ' · ' + esc(r.start || '') + '</span>' +
        (r.id === tripId ? '<i>현재</i>' : '') + '</button>';
    }).join('');
    var link = location.origin + '/?trip=' + encodeURIComponent(tripId);
    var body = '' +
      '<div class="linkrow"><input id="curlink" value="' + esc(link) + '" readonly><button class="btn primary" data-act="copylink">복사</button></div>' +
      '<p class="muted small">이 링크를 아는 사람은 누구나 같은 여행 공간을 보고 함께 고칠 수 있어요.</p>' +
      '<h4 class="sect">이 기기의 여행 방</h4><div class="roomlist">' + (list || '<p class="muted small">아직 없습니다.</p>') + '</div>' +
      '<h4 class="sect">새 여행 방 만들기</h4>' +
      '<label>여행 제목 <input id="nr_title" placeholder="예: 도쿄 가족여행"></label>' +
      '<label>목적지 (도시·국가) <input id="nr_city" placeholder="예: 도쿄 / 다낭 / 세부"></label>' +
      '<div class="form2"><label>출발일 <input id="nr_start" type="date" value="' + esc(TD.addDays(todayStr(), 30)) + '"></label>' +
      '<label>귀국일 <input id="nr_end" type="date" value="' + esc(TD.addDays(todayStr(), 33)) + '"></label></div>' +
      '<label>동반자 <select id="nr_party">' + Object.keys(TD.PARTY).map(function (k) {
        return '<option value="' + k + '">' + esc(TD.PARTY[k].icon + ' ' + TD.PARTY[k].label) + '</option>';
      }).join('') + '</select></label>' +
      '<label>방 ID (링크 주소) <input id="nr_id" placeholder="자동 생성"></label>' +
      '<p class="muted small">방 ID는 영문·숫자·하이픈만 됩니다. 비워 두면 자동으로 만듭니다.</p>' +
      '<h4 class="sect">🔒 잠금</h4>' +
      '<label>초대 코드 <input id="nr_invite" placeholder="새 방을 만들려면 필요합니다" autocomplete="off"></label>' +
      '<label>방 비밀번호 (선택 · 권장) <input id="nr_pass" type="password" placeholder="비워 두면 잠그지 않습니다" autocomplete="new-password"></label>' +
      '<p class="muted small">초대 코드가 맞아야 새 방이 만들어집니다. 비밀번호를 정하면 링크를 아는 사람도 비밀번호를 넣어야 이 방을 열 수 있습니다.</p>' +
      '<button class="btn primary wide" data-act="createroom">＋ 새 방 만들고 이동</button>';
    openSheet('내 여행 · 방 전환', body, '<button class="btn ghost" data-act="close">닫기</button>');
  }

  /* ---- 설정 ---- */
  function openSettings(after) {
    ui.sheet = 'settings';
    var c = cfg();
    var inf = TD.inferSettings(c.city || '');
    var curOpts = Object.keys(TD.CURRENCIES).map(function (k) {
      return '<option value="' + k + '"' + (k === c.currency ? ' selected' : '') + '>' + k + ' · ' + esc(TD.CURRENCIES[k].name) + '</option>';
    }).join('');
    var tzOpts = TZ_LIST.map(function (z) {
      return '<option value="' + z + '"' + (z === c.tz ? ' selected' : '') + '>' + z + '</option>';
    }).join('');
    var partyOpts = Object.keys(TD.PARTY).map(function (k) {
      return '<option value="' + k + '"' + (k === c.party ? ' selected' : '') + '>' + esc(TD.PARTY[k].icon + ' ' + TD.PARTY[k].label) + '</option>';
    }).join('');
    var tickets = (c.tickets || []).map(function (t, i) {
      return '<div class="tkrow" data-tk="' + esc(t.id) + '">' +
        '<input class="tklabel" value="' + esc(t.label) + '" placeholder="라벨 (나 · 가족 4명)">' +
        '<input class="tkpax" value="' + esc(t.pax) + '" placeholder="인원 표시">' +
        '<input class="tkdate" type="date" value="' + esc(t.date || c.start) + '">' +
        '<input class="tkstat" value="' + esc(t.status || '') + '" placeholder="상태 (예정·확정)" maxlength="8">' +
        '<input class="tknote" value="' + esc(t.note || '') + '" placeholder="설명 (출발 창 등)">' +
        '<button class="ckx del" data-act="tkdel" data-id="' + esc(t.id) + '">✕</button>' +
        '<button class="tkpen" data-act="tkedit" data-tk="' + esc(t.id) + '" title="카드 정보 · 출발지·도착지·색상까지 고치기">✏️</button></div>';
    }).join('');
    var body = '' +
      '<label>여행 제목 <input id="s_title" value="' + esc(c.title) + '" placeholder="예: 세부 가족여행"></label>' +
      '<div class="form2">' +
      '  <label>목적지 도시 <input id="s_city" value="' + esc(c.city) + '" placeholder="예: 세부 / 도쿄 / 다낭"></label>' +
      '  <label>국가·지역 <input id="s_country" value="' + esc(c.country) + '" placeholder="예: 필리핀"></label>' +
      '</div>' +
      '<p class="muted tiny" id="hint_city">' + (inf.isKnown ? '✔ 인식된 목적지: ' + esc(inf.label || inf.matched) + ' — 아래 [✨ 초안]을 누르면 이 목적지 데이터로 일정을 만듭니다.' : '등록되지 않은 도시도 기간·인원 규칙으로 초안을 만듭니다.') + '</p>' +
      '<label>히어로 상단 문구 <input id="s_region" value="' + esc(c.region || '') + '" placeholder="예: 필리핀 · 비사야"></label>' +
      '<label>히어로 제목 <input id="s_head" value="' + esc(c.headline || '') + '" placeholder="비우면 ‘세부 가는 날까지 디데이’"></label>' +
      '<div class="form2">' +
      '  <label>출발일 <input id="s_start" type="date" value="' + esc(c.start) + '"></label>' +
      '  <label>귀국일 <input id="s_end" type="date" value="' + esc(c.end) + '"></label>' +
      '</div>' +
      '<p class="muted tiny" id="hint_nights">' + nights() + '박 ' + (nights() + 1) + '일</p>' +
      '<div class="form2">' +
      '  <label>출발 공항 <input id="s_from" value="' + esc(c.fromCode) + '" placeholder="ICN"></label>' +
      '  <label>도착 공항 <input id="s_to" value="' + esc(c.toCode) + '" placeholder="CEB"></label>' +
      '</div>' +
      '<div class="form2">' +
      '  <label>현지 통화 <select id="s_currency">' + curOpts + '</select></label>' +
      '  <label>환율 (1단위 = ? 원) <input id="s_rate" type="number" step="0.01" value="' + esc(c.rate) + '"></label>' +
      '</div>' +
      '<p class="muted tiny">예: 세부 PHP 24 / 도쿄 JPY 9.5 / 다낭 VND는 100동 기준 5.6</p>' +
      '<label>현지 시간대 <select id="s_tz">' + tzOpts + '</select></label>' +
      '<label>동반자 유형 <select id="s_party">' + partyOpts + '</select></label>' +
      '<h4 class="sect">티켓 · 일행</h4>' +
      '<div class="tklist">' + (tickets || '') + '</div>' +
      '<button class="btn ghost wide" data-act="tkadd">＋ 티켓 추가</button>' +
      '<h4 class="sect" id="sect_pass">🔒 방 비밀번호</h4>' +
      (auth.hasPassword
        ? '<p class="muted tiny">이 방은 비밀번호로 잠겨 있습니다. 링크를 아는 사람도 비밀번호를 넣어야 열 수 있어요.</p>' +
          '<label>지금 쓰는 비밀번호 <input id="s_curpass" type="password" autocomplete="current-password" placeholder="확인용"></label>'
        : '<p class="muted tiny">비밀번호를 정하면 링크를 아는 사람도 비밀번호를 넣어야 이 방을 열 수 있어요. (4자 이상)</p>') +
      '<div class="form2">' +
      '  <label>' + (auth.hasPassword ? '새 비밀번호' : '방 비밀번호') + ' <input id="s_newpass" type="password" autocomplete="new-password" placeholder="4자 이상"></label>' +
      '  <label>한 번 더 <input id="s_newpass2" type="password" autocomplete="new-password" placeholder="같게 입력"></label>' +
      '</div>' +
      (auth.hasPassword
        ? '<div class="drow2"><button class="btn ghost" data-act="savepass">비밀번호 변경</button><button class="btn danger" data-act="clearpass">잠금 해제</button></div>'
        : '<button class="btn primary wide" data-act="savepass">🔒 이 방 잠그기</button>') +
      '<h4 class="sect">데이터</h4>' +
      '<div class="drow2"><button class="btn ghost" data-act="exportjson">JSON 내보내기</button>' +
      '<button class="btn ghost" data-act="importjson">JSON 가져오기</button></div>' +
      '<input type="file" id="jsonfile" accept=".json" class="hidden">' +
      '<p class="muted tiny">이 방: <b>' + esc(tripId) + '</b> · 공유 링크 ' + esc(location.origin + '/?trip=' + tripId) + '</p>';
    openSheet('여행 설정', body,
      '<button class="btn ghost" data-act="close">취소</button>' +
      '<button class="btn accent" data-act="draftfromsettings">✨ AI 초안</button>' +
      '<button class="btn primary" data-act="savesettings">저장</button>');
    if (typeof after === 'function') setTimeout(after, 40);
  }

  function readSettingsForm() {
    var c = cfg();
    var v = function (id) { var el = $('#' + id); return el ? el.value.trim() : ''; };
    c.title = v('s_title') || c.title;
    c.city = v('s_city');
    c.country = v('s_country');
    c.region = v('s_region');
    c.headline = v('s_head');
    c.start = v('s_start') || c.start;
    c.end = v('s_end') || c.end;
    c.fromCode = v('s_from').toUpperCase();
    c.toCode = v('s_to').toUpperCase();
    c.currency = v('s_currency') || c.currency;
    c.rate = Number(v('s_rate')) || 1;
    c.tz = v('s_tz') || c.tz;
    c.party = v('s_party') || c.party;
    $$('.tkrow').forEach(function (row) {
      var id = row.getAttribute('data-tk');
      var t = (c.tickets || []).filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      t.label = $('.tklabel', row).value.trim();
      t.pax = $('.tkpax', row).value.trim();
      t.date = $('.tkdate', row).value;
      t.status = ($('.tkstat', row) ? $('.tkstat', row).value.trim() : (t.status || ''));
      t.note = $('.tknote', row).value.trim();
    });
    if (c.end < c.start) c.end = c.start;
    return c;
  }

  /* ---- AI 초안 ---- */
  function openDraft() {
    // 설정 모달에서 눌렀다면 폼 값을 먼저 반영
    if ($('#s_title')) readSettingsForm();
    var c = cfg();
    var inf = TD.inferSettings(c.city || c.title || '');
    var draft = TD.buildDraft(c);
    var chk = TD.buildChecklist(c);
    var chkCount = Object.keys(chk).reduce(function (s, k) { return s + chk[k].length; }, 0);
    var hasData = (S.schedule || []).length > 0;
    var body = '' +
      '<p>목적지·기간·동반자 설정으로 일정과 준비물 초안을 만듭니다.</p>' +
      '<div class="inferbox">' +
      '  <div><span>목적지</span><b>' + esc(c.city || '(미입력)') + (inf.isKnown ? ' · ' + esc(inf.label || inf.matched) + ' 데이터' : ' · 일반 규칙') + '</b></div>' +
      '  <div><span>기간</span><b>' + esc(TD.prettyDate(c.start)) + ' ~ ' + esc(TD.prettyDate(c.end)) + ' (' + nights() + '박 ' + (nights() + 1) + '일)</b></div>' +
      '  <div><span>추론 설정</span><b>' + esc((inf.currency || c.currency) + ' ' + nfd(inf.rate || c.rate) + '원 · ' + (inf.tz || c.tz) + ' · ' + (inf.toCode || c.toCode || '—')) + '</b></div>' +
      '  <div><span>동반자</span><b>' + esc((TD.PARTY[c.party] || {}).label || '') + '</b></div>' +
      '  <div><span>생성</span><b>일정 ' + draft.length + '개 · 준비물 ' + chkCount + '개</b></div>' +
      '</div>' +
      (inf.isKnown ? '' : '<p class="muted small">등록되지 않은 도시예요. 기간·인원 규칙으로 기본 동선을 만들고, 장소는 직접 다듬으시면 됩니다.</p>') +
      (hasData ? '<label class="ck"><input type="checkbox" id="d_over" checked> 기존 일정 ' + (S.schedule || []).length + '개를 지우고 새 초안으로 바꿉니다 (메모·가계부 기록은 유지)</label>' : '') +
      '<p class="muted small">생성 후에도 일정은 언제든 수정·삭제할 수 있어요.</p>';
    openSheet('✨ AI 초안 추천 셋팅', body,
      '<button class="btn ghost" data-act="close">취소</button><button class="btn primary" data-act="dodraft">초안 생성</button>');
  }

  function applyDraft() {
    var c = readDraftConfig();
    var draft = TD.buildDraft(c);
    var chk = TD.buildChecklist(c);
    var over = $('#d_over');
    if (!over || over.checked) S.schedule = draft;
    else S.schedule = (S.schedule || []).concat(draft);
    S.schedule.forEach(function (it) { if (!it.scope) it.scope = 'common'; });
    S.schedule.sort(byDateTime);
    // 준비물: 지금 보고 있는 목록을 초안으로 교체(기존 체크는 유지)
    S.checklist = S.checklist || [];
    if (!S.checklist.length) S.checklist.push({ id: 1, name: '나', ownerId: '', sharedWith: [], data: chk });
    else {
      var u = currentList() || S.checklist[0];
      var merged = {};
      Object.keys(chk).forEach(function (cat) {
        var prev = (u.data && u.data[cat]) || [];
        merged[cat] = chk[cat].map(function (it) {
          var old = prev.filter(function (p) { return p.name === it.name; })[0];
          return old ? { id: old.id, name: old.name, count: old.count || it.count, checked: old.checked, excluded: old.excluded } : it;
        });
        // 기존에만 있던 항목 유지
        prev.forEach(function (p) {
          if (!merged[cat].some(function (x) { return x.name === p.name; })) merged[cat].push(p);
        });
      });
      // 이전 카테고리 중 새 목록에 없는 것 유지
      Object.keys(u.data || {}).forEach(function (cat) {
        if (!merged[cat]) merged[cat] = u.data[cat];
      });
      u.data = merged;
      S.currentUser = u.id;
    }
    // 기록 요약
    S.record = S.record || [];
    if (S.record[0] && !S.record[0].value) S.record[0].value = (TD.PARTY[c.party] || {}).label || '';
    if (S.record[1]) S.record[1].value = TD.prettyDate(c.start) + ' ~ ' + TD.prettyDate(c.end) + ' / ' + nights() + '박 ' + (nights() + 1) + '일';
    c.generated = true;
    ui.tab = 'guide'; ui.active = 0;
    touch();
    closeSheet(); render();
    toast('초안 ' + S.schedule.length + '개 일정 · 준비물 ' + Object.keys(chk).length + '묶음 생성', true);
  }

  // 초안용 설정값 읽기: 설정 모달이 열려 있으면 폼에서, 아니면 현재 cfg + 추론
  function readDraftConfig() {
    if ($('#s_title')) readSettingsForm();
    var c = cfg();
    // 목적지로 추론한 값으로 빈 칸을 채움
    if (!c.city) c.city = (c.title || '').trim();
    var inf = TD.inferSettings(c.city || c.title || '');
    if (!c.toCode) c.toCode = inf.toCode || '';
    if (!c.country) c.country = inf.country || '';
    if ((!c.currency || c.currency === 'KRW') && inf.currency && inf.currency !== 'KRW') {
      c.currency = inf.currency;
      c.rate = inf.rate || c.rate;
      c.tz = inf.tz || c.tz;
    }
    if (!c.title) c.title = (c.city || '여행') + ' 여행';
    if (c.end < c.start) c.end = c.start;
    // 티켓 날짜가 비어 있으면 출발일로
    (c.tickets || []).forEach(function (t) { if (!t.date) t.date = c.start; });
    return c;
  }

  /* ---- 내보내기/가져오기 ---- */
  function download(name, text, mime) {
    var blob = new Blob([text], { type: (mime || 'application/json') + ';charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function exportJSON() {
    var copy = JSON.parse(JSON.stringify(S));
    delete copy._photos; delete copy._files;
    download('여행백업_' + tripId + '_' + todayStr() + '.json', JSON.stringify(copy, null, 2));
    toast('JSON 파일을 내려받았어요 (사진·파일 제외)', true);
  }
  function importJSON(file) {
    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var doc = JSON.parse(e.target.result);
        if (!doc || !doc.cfg) throw new Error('형식이 다릅니다');
        if (!confirm('이 파일로 현재 방의 데이터를 덮어쓸까요?\n(일정·준비물·메모가 바뀝니다)')) return;
        S = normalizeDoc(doc, tripId);
        S.updatedAt = nowISO();
        save(true); closeSheet(); render(); toast('가져오기 완료', true);
      } catch (err) {
        toast('JSON을 읽을 수 없습니다', false);
      }
    };
    reader.readAsText(file);
  }

  /* ---------------- 클릭 처리 ---------------- */
  document.addEventListener('click', function (ev) {
    // 폼 요소(티켓 카드의 날짜 입력 등)를 누를 때는 카드 열기·탭 전환으로 이어지지 않는다
    if (ev.target && ev.target.closest && ev.target.closest('input,select,textarea')) return;
    var t = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!t) return;
    // 시트 내부를 눌렀는데 가장 가까운 동작이 시트 바깥(배경 닫기)이면 무시
    var inside = ev.target.closest ? ev.target.closest('.sheet') : null;
    if (inside && !inside.contains(t)) return;
    var act = t.getAttribute('data-act');
    var id = t.getAttribute('data-id');
    var cat = t.getAttribute('data-cat');

    // 편집 중 카드 내부 버튼이 카드 클릭을 유발하지 않도록
    if (act !== 'openitem') ev.stopPropagation();

    switch (act) {
      case 'close': { ui.back = null; closeSheet(); break; }
      case 'unlock': doUnlock(); break;
      case 'locknow': {
        setToken('');
        showLock(cfg().title, '다시 열려면 방 비밀번호를 입력하세요.');
        break;
      }
      case 'passhint': openSettings(function () { var s = $('#sect_pass'); if (s && s.scrollIntoView) s.scrollIntoView({ block: 'center' }); }); break;
      case 'savepass': {
        var np = $('#s_newpass') ? $('#s_newpass').value : '';
        var np2 = $('#s_newpass2') ? $('#s_newpass2').value : '';
        var cp = $('#s_curpass') ? $('#s_curpass').value : '';
        if (!np || np.length < 4) { toast('비밀번호는 4자 이상으로 정해 주세요', false); break; }
        if (np !== np2) { toast('두 번 입력한 비밀번호가 다릅니다', false); break; }
        if (auth.hasPassword && !cp && !getToken()) { toast('지금 쓰는 비밀번호를 입력하세요', false); break; }
        setRoomPass(cp, np);
        break;
      }
      case 'clearpass': {
        if (!confirm('이 방의 비밀번호 잠금을 풀까요?\n링크를 아는 사람은 누구나 열 수 있게 됩니다.')) break;
        setRoomPass($('#s_curpass') ? $('#s_curpass').value : '', '');
        break;
      }
      case 'gatecreate': {
        var gv = $('#cg_invite') ? $('#cg_invite').value.trim() : '';
        var gp = $('#cg_pass') ? $('#cg_pass').value : '';
        if (!gv) { toast('초대 코드를 입력하세요', false); break; }
        createHere(gv, gp);
        break;
      }
      case 'tab': ui.tab = t.getAttribute('data-tab'); render(); break;
      case 'rooms': openRooms(); break;
      case 'settings': openSettings(); break;
      case 'editmode': ui.edit = !ui.edit; render(); break;

      /* ---- 지금의 기록: 항목 편집 ---- */
      case 'recordedit': {
        ui.recordEdit = !ui.recordEdit;
        render();
        if (!ui.recordEdit) toast('지금의 기록을 저장했어요', true);
        break;
      }
      case 'recadd': {
        S.record = S.record || [];
        S.record.push({ k: 'r' + Date.now().toString(36), label: '새 항목', value: '' });
        ui.recordEdit = true;
        touch(); render();
        var keys = $$('.reckeyin');
        if (keys.length) { var lastKey = keys[keys.length - 1]; try { lastKey.focus(); lastKey.select(); } catch (e) { } }
        break;
      }
      case 'recdel': {
        var rk = t.getAttribute('data-k');
        var row = (S.record || []).filter(function (x) { return x.k === rk; })[0];
        if (!row) break;
        if (!confirm('‘' + (row.label || '항목') + '’ 항목을 지울까요?')) break;
        S.record = (S.record || []).filter(function (x) { return x.k !== rk; });
        touch(); render();
        break;
      }
      case 'jumpnow': jumpToNow(); break;
      case 'openitem': {
        if (ui.edit) break;
        if (!t.getAttribute('data-src')) ui.back = null;
        openItem(id);
        break;
      }
      case 'edititem': openItemEdit(id); break;
      case 'cancelitem': backTo(); break;
      case 'delitem': deleteItem(id); break;
      case 'additem': ui.back = null; openItemEdit(null, { date: cfg().start }); break;
      case 'additemday': ui.back = { type: 'day', date: t.getAttribute('data-date') }; openItemEdit(null, { date: t.getAttribute('data-date'), scope: ui.filter === 'common' ? 'common' : ui.filter === 'ticket' ? 'ticket' : ui.filter === 'member' ? 'member' : 'common', ticketId: ui.filterTicket, memberId: ui.filterMember }); break;
      case 'saveitem': saveItemForm(id, t.getAttribute('data-new') === '1'); break;
      case 'yt': openYt(id); break;
      case 'expense': openExpense(id); break;
      case 'addexpense': addExpense(id); break;
      case 'delexpense': delExpense(id, t.getAttribute('data-exp')); break;
      case 'budget': openBudget(); break;

      /* ---- 달력 · 보기 모드 · 필터 ---- */
      case 'viewmode': ui.viewMode = t.getAttribute('data-mode') === 'tl' ? 'tl' : 'cal'; saveView(); render(); break;
      case 'filter':
        ui.filter = t.getAttribute('data-filter') || 'all';
        ensureFilterTarget(); saveView(); render();
        break;
      case 'pickticket': ui.filter = 'ticket'; ui.filterTicket = id; saveView(); render(); break;
      case 'pickmember': ui.filter = 'member'; ui.filterMember = id; saveView(); render(); break;
      case 'calnav': {
        var bnd = calBounds();
        ui.calMonth = monthShift(ui.calMonth || monthKey(cfg().start), Number(t.getAttribute('data-dir')) || 0);
        if (ui.calMonth < bnd.min) ui.calMonth = bnd.min;
        if (ui.calMonth > bnd.max) ui.calMonth = bnd.max;
        saveView(); render();
        break;
      }
      case 'calstart': ui.calMonth = monthKey(cfg().start); saveView(); render(); break;
      case 'calday': openDay(t.getAttribute('data-date')); break;

      /* ---- 카드 · 개인 일정 ---- */
      case 'ticketdraw': openTicket(t.getAttribute('data-tk')); break;
      case 'tkedit': openTicketEdit(t.getAttribute('data-tk')); break;
      case 'tknew': ui.tkBack = ''; openTicketEdit(''); break;
      case 'saveticket': saveTicketForm(t.getAttribute('data-tk'), t.getAttribute('data-new') === '1'); break;
      case 'tkdelcard': deleteTicket(t.getAttribute('data-tk')); break;
      case 'drawerfilter': {
        ui.filter = 'ticket'; ui.filterTicket = id; ui.viewMode = 'cal'; ui.tab = 'guide';
        ui.back = null; saveView(); closeSheet(); render();
        break;
      }
      case 'addticketitem': {
        var tk0 = ticketById(id) || {};
        ui.back = { type: 'ticket', id: id };
        openItemEdit(null, { date: tk0.date || cfg().start, scope: 'ticket', ticketId: id });
        break;
      }
      case 'addmemberitem': {
        var mm0 = memberById(id) || {};
        var tk1 = ticketById(mm0.ticketId) || {};
        ui.back = mm0.ticketId ? { type: 'ticket', id: mm0.ticketId } : null;
        openItemEdit(null, { date: tk1.date || cfg().start, scope: 'member', memberId: id });
        break;
      }
      case 'addmember': {
        var nm0 = ($('#newmem') ? $('#newmem').value : '').replace(/[<>]/g, '').trim().slice(0, 20);
        if (!nm0) { toast('구성원 이름을 입력하세요', false); break; }
        S.members = S.members || [];
        if (S.members.some(function (x) { return x.name === nm0 && x.ticketId === id; })) { toast('이미 이 카드에 있는 이름입니다', false); break; }
        S.members.push({ id: TD.id('u'), name: nm0, ticketId: id, personalSpaceName: '' });
        touch(); openTicket(id); render();
        toast('구성원 추가 · ' + nm0, true);
        break;
      }
      case 'delmember': {
        var mm1 = memberById(id);
        if (!mm1) break;
        if (!confirm(mm1.name + ' 님을 구성원에서 뺄까요?\n이 구성원의 개인 일정도 함께 지워집니다.')) break;
        var tkm = mm1.ticketId;
        S.members = (S.members || []).filter(function (x) { return x.id !== id; });
        S.schedule = (S.schedule || []).filter(function (it) { return !(it.scope === 'member' && it.memberId === id); });
        (S.checklist || []).forEach(function (l) {
          if (l.ownerId === id) l.ownerId = '';
          l.sharedWith = (l.sharedWith || []).filter(function (x) { return x !== id; });
        });
        if (meId() === id) setMeId('');
        touch();
        if (tkm) openTicket(tkm); else closeSheet();
        render();
        break;
      }

      /* ---- 내 프로필 ---- */
      case 'me': openMe(false); break;
      case 'mepick': {
        $$('.tkpickc').forEach(function (x) { x.classList.remove('on'); });
        t.classList.add('on');
        var hid = $('#me_ticket');
        if (hid) hid.value = id;
        ui.meTicket = id;
        break;
      }
      case 'pickme': {
        setMeId(id);
        var mm2 = memberById(id);
        if (mm2) {
          ui.meTicket = mm2.ticketId;
          var lst = ensureMemberList(mm2);
          if (lst) S.currentUser = lst.id;
        }
        touch(); openMe(false); render();
        break;
      }
      case 'saveme': saveMe(); break;
      case 'meskip': { try { localStorage.setItem('cebu_me_skip_' + tripId, '1'); } catch (e) { } closeSheet(); break; }

      /* ---- 준비물 목록(개인 · 공동) ---- */
      case 'chklist': S.currentUser = isNaN(Number(id)) ? id : Number(id); ui.chkCat = null; openChecklist(); break;
      case 'listadd': {
        var lname = ($('#newlist') ? $('#newlist').value : '').replace(/[<>]/g, '').trim().slice(0, 24);
        if (!lname) { toast('새 목록 이름을 입력하세요', false); break; }
        var nl = { id: Date.now() + Math.floor(Math.random() * 1000), name: lname, ownerId: meId() || '', sharedWith: [], data: TD.buildChecklist(cfg()) };
        S.checklist.push(nl);
        S.currentUser = nl.id; ui.chkCat = null;
        touch(); openChecklist(); render();
        toast('새 준비물 목록 · ' + lname, true);
        break;
      }
      case 'chklistdel': {
        if ((S.checklist || []).length <= 1) { toast('최소 1개 목록은 필요합니다', false); break; }
        var dl = (S.checklist || []).filter(function (x) { return String(x.id) === String(id); })[0];
        if (!confirm('‘' + ((dl && dl.name) || '목록') + '’ 준비물 목록을 삭제할까요?')) break;
        S.checklist = S.checklist.filter(function (x) { return String(x.id) !== String(id); });
        S.currentUser = S.checklist[0].id; ui.chkCat = null;
        touch(); openChecklist(); render();
        break;
      }
      case 'listshare': openListInvite(id); break;
      case 'dosaveinvite': saveListInvite(id); break;
      case 'csv': exportCSV(); break;
      case 'checklist': openChecklist(); break;
      case 'archive': openArchive(); openArchiveFiles(); break;
      case 'archtab': ui.archTab = t.getAttribute('data-tab'); openArchive(); openArchiveFiles(); break;
      case 'calcdir': ui.calcDir = ui.calcDir === 'toKRW' ? 'fromKRW' : 'toKRW'; render(); break;
      case 'draft': openDraft(); break;
      case 'draftfromsettings': openDraft(); break;
      case 'dodraft': applyDraft(); break;

      case 'chkuser': S.currentUser = isNaN(Number(id)) ? id : Number(id); ui.chkCat = null; touch(); openChecklist(); render(); break;
      case 'chkcat': ui.chkCat = cat; openChecklist(); break;
      case 'chktoggle':
        chkUpdate(function (d) { (d[cat] || []).forEach(function (it) { if (String(it.id) === String(id)) { it.checked = !it.checked; it.excluded = false; } }); });
        break;
      case 'chkexclude':
        chkUpdate(function (d) { (d[cat] || []).forEach(function (it) { if (String(it.id) === String(id)) { it.excluded = !it.excluded; it.checked = false; } }); });
        break;
      case 'chkcount': {
        var nm = prompt('수량을 입력하세요 (예: 3벌)', t.textContent || '');
        if (nm === null) break;
        chkUpdate(function (d) { (d[cat] || []).forEach(function (it) { if (String(it.id) === String(id)) it.count = nm; }); });
        break;
      }
      case 'chkrename': {
        var nn = prompt('준비물 이름', t.textContent || '');
        if (nn === null) break;
        chkUpdate(function (d) { (d[cat] || []).forEach(function (it) { if (String(it.id) === String(id)) it.name = nn; }); });
        break;
      }
      case 'chkdel':
        chkUpdate(function (d) { d[cat] = (d[cat] || []).filter(function (it) { return String(it.id) !== String(id); }); });
        break;
      case 'chkadd': {
        var nmEl = $('#cknew'), ctEl = $('#cknewcount');
        if (!nmEl || !nmEl.value.trim()) { toast('준비물 이름을 입력하세요', false); break; }
        var name = nmEl.value.trim(), cnt = ctEl ? ctEl.value.trim() : '';
        chkUpdate(function (d) {
          d[cat] = d[cat] || [];
          d[cat].push({ id: TD.id('c'), name: name, count: cnt, checked: false, excluded: false });
        });
        break;
      }
      case 'chkuserrename': {
        var cl = currentList();
        if (!cl) break;
        var rn = prompt('목록 이름 변경', cl.name);
        if (!rn) break;
        cl.name = rn.replace(/[<>]/g, '').slice(0, 24);
        touch(); openChecklist(); render();
        break;
      }
      case 'chkuserdel': {
        if ((S.checklist || []).length <= 1) { toast('최소 1개 목록은 필요합니다', false); break; }
        if (!confirm('이 준비물 목록을 삭제할까요?')) break;
        S.checklist = S.checklist.filter(function (x) { return String(x.id) !== String(S.currentUser); });
        S.currentUser = S.checklist[0].id; touch(); openChecklist(); render();
        break;
      }
      case 'memoadd': {
        var mt = $('#m_title'), mb = $('#m_body');
        if (!mt || !mt.value.trim()) { toast('제목을 입력하세요', false); break; }
        S.archive = S.archive || { memos: [] };
        S.archive.memos = S.archive.memos || [];
        S.archive.memos.unshift({ id: TD.id('m'), title: mt.value.trim(), content: mb.value.trim(), at: nowISO() });
        touch(); renderArchive();
        break;
      }
      case 'memodel':
        if (!confirm('메모를 삭제할까요?')) break;
        S.archive.memos = (S.archive.memos || []).filter(function (m) { return m.id !== id; });
        touch(); renderArchive();
        break;
      case 'photoadd': addPhotos(); break;
      case 'photodel':
        if (!confirm('사진을 삭제할까요?')) break;
        S._photos = (S._photos || []).filter(function (p) { return p.id !== id; });
        saveFiles(); renderArchive();
        break;
      case 'fileadd': addFiles(); break;
      case 'filedel':
        if (!confirm('파일을 삭제할까요?')) break;
        S._files = (S._files || []).filter(function (f) { return f.id !== id; });
        saveFiles(); renderArchive();
        break;
      case 'filedl': {
        var f = (S._files || []).filter(function (x) { return x.id === id; })[0];
        if (f) download(f.name, dataUrlToBlob(f.data), f.type || 'application/octet-stream');
        break;
      }
      case 'fileview': viewFile(id); break;
      case 'copylink': {
        var inp = $('#curlink');
        if (inp) { inp.select(); document.execCommand && document.execCommand('copy'); if (navigator.clipboard) navigator.clipboard.writeText(inp.value).catch(function () { }); }
        toast('링크를 복사했어요', true);
        break;
      }
      case 'switchroom': {
        var rid = t.getAttribute('data-id');
        location.href = location.origin + '/?trip=' + encodeURIComponent(rid);
        break;
      }
      case 'createroom': createRoom(); break;
      case 'savesettings': {
        readSettingsForm();
        // 목적지 입력으로 비어 있는 설정 자동 보완
        var inf = TD.inferSettings(cfg().city || '');
        var c = cfg();
        if (inf.isKnown) {
          if (!c.country) c.country = inf.country;
          if (!c.toCode) c.toCode = inf.toCode;
          if (!c.city) c.city = inf.city;
        }
        var localRooms = roomList();
        var exists = localRooms.some(function (r) { return r.id === tripId; });
        if (!exists && localRooms.length >= 30) localRooms.pop();
        touch(); closeSheet(); render(); toast('설정을 저장했어요', true);
        break;
      }
      case 'tkadd': {
        if ($('#s_title')) readSettingsForm();
        var c2 = cfg();
        c2.tickets = c2.tickets || [];
        c2.tickets.push({ id: TD.id('t'), label: '일행 ' + (c2.tickets.length + 1), pax: '', accent: c2.tickets.length % 2 ? 'teal' : 'coral', date: c2.start, note: '' });
        touch(); openSettings(); break;
      }
      case 'tkdel': {
        if ($('#s_title')) readSettingsForm();
        var c3 = cfg();
        c3.tickets = (c3.tickets || []).filter(function (x) { return x.id !== id; });
        if (!c3.tickets.length) c3.tickets.push({ id: TD.id('t'), label: '나', pax: '', accent: 'coral', date: c3.start, note: '' });
        touch(); openSettings(); break;
      }
      case 'exportjson': exportJSON(); break;
      case 'importjson': {
        var fi = $('#jsonfile');
        if (fi) fi.click();
        break;
      }
    }
  });

  /* ---- 입력 처리 ---- */
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return;
    var t = ev.target;
    if (!t) return;
    if (t.id === 'lp') { ev.preventDefault(); doUnlock(); return; }
    if (t.id === 'me_name') { ev.preventDefault(); saveMe(); return; }
    if (t.id === 'newlist' || t.id === 'cknew' || t.id === 'cknewcount' || t.id === 'newmem') {
      var actBtn = t.id === 'newlist' ? $('[data-act="listadd"]') : t.id === 'newmem' ? $('[data-act="addmember"]') : $('[data-act="chkadd"]');
      if (actBtn) { ev.preventDefault(); actBtn.click(); return; }
    }
    if (t.id === 'cg_invite' || t.id === 'cg_pass') {
      var g = $('#cg_invite');
      if (g && g.value.trim()) { ev.preventDefault(); createHere(g.value.trim(), $('#cg_pass') ? $('#cg_pass').value : ''); }
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.matches('[data-ticketdate]')) {
      var tid = t.getAttribute('data-ticketdate');
      var tk = (cfg().tickets || []).filter(function (x) { return x.id === tid; })[0];
      if (tk) { tk.date = t.value; touch(); render(); }
    }
    if (t.id === 'jsonfile' && t.files && t.files[0]) importJSON(t.files[0]);
    if (t.id === 's_city') { /* live hint */ }
    if (t.matches('[data-msp]')) {
      var mid = t.getAttribute('data-msp');
      var mm = memberById(mid);
      if (mm) {
        mm.personalSpaceName = t.value.replace(/[<>]/g, '').trim().slice(0, 20);
        touch(); render();
      }
    }
    if (t.id === 'me_name' || t.id === 'me_space') { /* 저장 버튼으로 저장 */ }
  });

  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.matches('[data-calc]')) {
      ui.calcAmount = t.value;
      var out = $('.calcout');
      if (out) out.textContent = calcOut();
    }
    if (t.id === 's_city') {
      var inf = TD.inferSettings(t.value);
      var h = $('#hint_city');
      if (h) h.textContent = inf.isKnown ? '✔ 인식된 목적지: ' + (inf.label || inf.matched) + ' (' + inf.currency + ' · ' + inf.tz + ' · ' + (inf.toCode || '공항 미확인') + ')' : '등록되지 않은 도시도 기간·인원 규칙으로 초안을 만듭니다.';
      var cur = $('#s_currency'), rate = $('#s_rate'), tz = $('#s_tz'), to = $('#s_to');
      if (inf.isKnown) {
        if (cur) cur.value = inf.currency;
        if (rate) rate.value = inf.rate;
        if (tz) tz.value = inf.tz;
        if (to && !to.value) to.value = inf.toCode;
      }
    }
    if (t.id === 's_start' || t.id === 's_end') {
      var s = $('#s_start').value, e = $('#s_end').value;
      var h2 = $('#hint_nights');
      if (h2 && s && e) {
        var n = Math.max(0, TD.daysBetween(s, e));
        h2.textContent = n + '박 ' + (n + 1) + '일';
      }
    }
    if (t.matches('[data-recval]') || t.matches('[data-reclabel]')) {
      var isField = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA';
      var raw = isField ? t.value : t.innerText;
      if (t.matches('[data-recval]')) {
        var k = t.getAttribute('data-recval');
        var r = (S.record || []).filter(function (x) { return x.k === k; })[0];
        if (r) { r.value = trimTxt(raw).replace(/^\s+/, ''); touch(); }
      } else {
        var k2 = t.getAttribute('data-reclabel');
        var r2 = (S.record || []).filter(function (x) { return x.k === k2; })[0];
        if (r2) { r2.label = String(raw || '').trim(); touch(); }
      }
    }
    if (t.matches('[data-memo]')) { S.memo = trimTxt(t.innerText); touch(); }
  });

  /* ---- 사진/파일 ---- */
  function resizeImage(file, maxW) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var scale = Math.min(1, (maxW || 900) / img.width);
          var cv = document.createElement('canvas');
          cv.width = Math.round(img.width * scale);
          cv.height = Math.round(img.height * scale);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', 0.72));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  function addPhotos() {
    var inp = $('#photofile');
    if (!inp || !inp.files || !inp.files.length) { toast('사진을 선택하세요', false); return; }
    var files = Array.prototype.slice.call(inp.files);
    Promise.all(files.map(function (f) {
      return resizeImage(f).then(function (du) { return { id: TD.id('p'), name: f.name, dataUrl: du }; }).catch(function () { return null; });
    })).then(function (arr) {
      S._photos = (S._photos || []).concat(arr.filter(Boolean));
      saveFiles(); renderArchive(); toast('사진을 저장했어요 (이 기기)', true);
    });
  }
  function addFiles() {
    var inp = $('#fileinput');
    if (!inp || !inp.files || !inp.files.length) { toast('파일을 선택하세요', false); return; }
    var files = Array.prototype.slice.call(inp.files);
    Promise.all(files.map(function (f) {
      return new Promise(function (resolve) {
        var rd = new FileReader();
        rd.onload = function (e) {
          var sz = f.size < 1024 ? (f.size + 'B') : (f.size < 1024 * 1024 ? (f.size / 1024).toFixed(0) + 'KB' : (f.size / 1048576).toFixed(1) + 'MB');
          resolve({ id: TD.id('f'), name: f.name, type: f.type, size: sz, data: e.target.result });
        };
        rd.onerror = function () { resolve(null); };
        rd.readAsDataURL(f);
      });
    })).then(function (arr) {
      S._files = (S._files || []).concat(arr.filter(Boolean));
      saveFiles(); renderArchive(); toast('파일을 저장했어요 (이 기기)', true);
    });
  }
  function dataUrlToBlob(du) {
    try {
      var parts = du.split(',');
      var mime = /:(.*?);/.exec(parts[0])[1];
      var bin = atob(parts[1]);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    } catch (e) { return du; }
  }
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[data-src="' + src + '"]')) return resolve();
      var s = document.createElement('script');
      s.src = src; s.setAttribute('data-src', src);
      s.onload = resolve; s.onerror = function () { reject(new Error('load fail')); };
      document.head.appendChild(s);
    });
  }
  function viewFile(id) {
    var f = (S._files || []).filter(function (x) { return x.id === id; })[0];
    if (!f) return;
    var ext = (f.name.split('.').pop() || '').toLowerCase();
    var head = '<div class="viewer"><div class="vhead"><b>' + esc(f.name) + '</b><button class="x" data-act="close">✕</button></div><div class="vbody" id="vbody"><p class="muted small">여는 중…</p></div></div>';
    var root = $('#modal');
    root.innerHTML = '<div class="sheetwrap" data-act="close"><div class="sheet tall" data-stop="1">' + head + '</div></div>';
    root.classList.add('open');
    var box = $('#vbody');
    try {
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].indexOf(ext) >= 0) {
        box.innerHTML = '<img src="' + f.data + '" alt="">';
      } else if (ext === 'pdf') {
        loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js').then(function () {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          var blob = dataUrlToBlob(f.data);
          var url = URL.createObjectURL(blob);
          return window.pdfjsLib.getDocument(url).promise;
        }).then(function (pdf) {
          box.innerHTML = '<div class="pdfpages" id="pdfpages"></div><div class="pdfnav"><button id="pdfprev">‹</button><span id="pdfnum">1</span>/<span id="pdfall">' + pdf.numPages + '</span><button id="pdfnext">›</button></div>';
          var page = 1;
          var paint = function () {
            pdf.getPage(page).then(function (p) {
              var vp = p.getViewport({ scale: 1.4 });
              var cv = document.createElement('canvas');
              cv.width = vp.width; cv.height = vp.height;
              cv.className = 'pdfpage';
              p.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () {
                var host = $('#pdfpages');
                host.innerHTML = '';
                host.appendChild(cv);
                $('#pdfnum').textContent = page;
              });
            });
          };
          paint();
          $('#pdfprev').onclick = function () { if (page > 1) { page--; paint(); } };
          $('#pdfnext').onclick = function () { if (page < pdf.numPages) { page++; paint(); } };
        }).catch(function () { box.innerHTML = '<p class="muted">PDF를 열 수 없어요. 다운로드해서 보세요.</p>'; });
      } else if (ext === 'xlsx' || ext === 'xls') {
        loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js').then(function () {
          var bytes = new Uint8Array(atob(f.data.split(',')[1]).split('').map(function (c) { return c.charCodeAt(0); }));
          var wb = XLSX.read(bytes, { type: 'array' });
          var sheet = wb.Sheets[wb.SheetNames[0]];
          box.innerHTML = '<div class="tablewrap">' + XLSX.utils.sheet_to_html(sheet) + '</div>';
        }).catch(function () { box.innerHTML = '<p class="muted">엑셀 뷰어를 불러오지 못했어요.</p>'; });
      } else if (ext === 'docx') {
        loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js').then(function () {
          var bytes = new Uint8Array(atob(f.data.split(',')[1]).split('').map(function (c) { return c.charCodeAt(0); }));
          return window.mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
        }).then(function (r) { box.innerHTML = '<div class="docx">' + r.value + '</div>'; })
          .catch(function () { box.innerHTML = '<p class="muted">워드 문서를 열지 못했어요.</p>'; });
      } else if (ext === 'txt' || ext === 'md' || ext === 'csv') {
        box.innerHTML = '<pre class="textview">' + esc(decodeURIComponent(escape(atob(f.data.split(',')[1])))) + '</pre>';
      } else {
        box.innerHTML = '<p class="muted">브라우저에서 바로 볼 수 없는 형식이에요. 아래에서 다운로드하세요.</p>';
      }
    } catch (e) {
      box.innerHTML = '<p class="muted">파일을 열 수 없어요.</p>';
    }
  }
  function openArchiveFiles() {
    loadFiles().then(function () { renderArchive(); });
  }

  /* ---- 방 만들기 ---- */
  function createRoom() {
    var title = ($('#nr_title') ? $('#nr_title').value : '').trim();
    var city = ($('#nr_city') ? $('#nr_city').value : '').trim();
    var start = ($('#nr_start') ? $('#nr_start').value : '') || TD.addDays(todayStr(), 30);
    var end = ($('#nr_end') ? $('#nr_end').value : '') || TD.addDays(start, 3);
    var party = ($('#nr_party') ? $('#nr_party').value : 'family');
    var rid = ($('#nr_id') ? $('#nr_id').value : '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    if (!rid) {
      var inf = TD.inferSettings(city || title);
      var base = (inf.matched || city || 'trip').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!/^[a-z0-9]{2,}/.test(base)) base = 'trip';
      rid = base.slice(0, 16) + '-' + (start.slice(0, 4) || '2027');
      var n = 2, orig = rid;
      while (roomList().some(function (r) { return r.id === rid; })) { rid = orig + '-' + n; n++; }
    }
    var inf2 = TD.inferSettings(city || title);
    var c = baseCfg(rid);
    c.title = title || ((inf2.city || city || '새') + ' 여행');
    c.city = city || inf2.city || '';
    c.country = inf2.country || '';
    c.start = start; c.end = end; c.party = party;
    if (inf2.isKnown) {
      c.currency = inf2.currency; c.rate = inf2.rate; c.tz = inf2.tz;
      c.toCode = inf2.toCode || ''; c.fromCode = inf2.fromCode || 'ICN';
    }
    c.tickets = [{ id: TD.id('t'), label: (TD.PARTY[party] || {}).label || '나', pax: (TD.PARTY[party] || {}).pax || '', accent: 'coral', date: start, note: '' }];
    var doc = newDoc(rid, c);
    // 새 방: 초대 코드(필수) + 방 비밀번호(선택)와 함께 서버에 초기 저장 후 이동
    var invite = ($('#nr_invite') ? $('#nr_invite').value : '').trim();
    var np = ($('#nr_pass') ? $('#nr_pass').value : '');
    if (!invite) { toast('초대 코드를 입력하세요', false); return; }
    if (np && np.length < 4) { toast('방 비밀번호는 4자 이상으로 정해 주세요', false); return; }
    if (inf2.isKnown) {
      doc.schedule = TD.buildDraft(c);
      doc.checklist = [{ id: 1, name: '나', data: TD.buildChecklist(c) }];
      doc.record[0].value = (TD.PARTY[party] || {}).label || '';
      doc.record[1].value = TD.prettyDate(start) + ' ~ ' + TD.prettyDate(end) + ' / ' + Math.max(0, TD.daysBetween(start, end)) + '박 ' + (Math.max(0, TD.daysBetween(start, end)) + 1) + '일';
      doc.cfg.generated = true;
    }
    try { localStorage.setItem('trip.doc.' + rid, JSON.stringify(doc)); } catch (e) { }
    fetch(API + '?trip=' + encodeURIComponent(rid), {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-invite-code': invite, 'x-new-room-pass': np || '' },
      body: JSON.stringify(doc), cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { return { s: r.status, b: b }; });
    }).then(function (o) {
      if (o.s === 403) { toast('초대 코드가 맞지 않습니다', false); return; }
      if (o.s === 400) { toast((o.b && o.b.message) || '방 비밀번호를 확인해 주세요', false); return; }
      if (o.s !== 200) { toast('방을 만들지 못했습니다', false); return; }
      if (o.b && o.b.token) {
        try {
          localStorage.setItem('cebu_pass_' + rid, o.b.token);
          localStorage.setItem('cebu_lock_' + rid, '1');
        } catch (e) { }
      }
      location.href = location.origin + '/?trip=' + encodeURIComponent(rid);
    }).catch(function () {
      location.href = location.origin + '/?trip=' + encodeURIComponent(rid);
    });
  }

  /* ---- 시계 갱신 ---- */
  setInterval(function () {
    var h = $('[data-clock="home"]'), l = $('[data-clock="local"]');
    if (h) h.textContent = timeIn(cfg().homeTz || 'Asia/Seoul');
    if (l) l.textContent = timeIn(cfg().tz || 'Asia/Seoul');
  }, 1000);

  /* ---- 시작 ---- */
  S = { cfg: baseCfg(tripId), record: [], schedule: [], checklist: [], archive: { memos: [] } };
  document.body.classList.add('booting');
  var boot = document.createElement('div');
  boot.className = 'boot';
  boot.innerHTML = '<div class="spin"></div><p>여행 공간을 불러오는 중…</p>';
  document.body.appendChild(boot);
  load();
  setTimeout(function () { document.body.classList.remove('booting'); if (boot.parentNode) boot.remove(); }, 1200);
  setTimeout(maybeAskMe, 1500);
  window.addEventListener('load', function () { if (boot.parentNode) boot.remove(); });
})();
