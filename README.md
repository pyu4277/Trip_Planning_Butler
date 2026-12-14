# Trip_Planning_Butler

여행 **디데이 + 가이드**를 한 화면에 모은 웹앱입니다.
방(여행지)마다 따로 쓰는 여행 공간으로, 디데이 카운트다운 · 일정 · 준비물 · 가계부 · 자료실을 한곳에서 관리합니다.
정적 HTML 한 장(단일 파일)과 Cloudflare Workers + KV API로 동작하며, 별도 프레임워크 없이 순수 HTML/CSS/JS로 만들었습니다.

- 데모/배포 형태: Cloudflare Workers (정적 자산 워커 + API 워커), 데이터는 Workers KV
- 사진·첨부 파일은 서버로 올리지 않고 브라우저(IndexedDB)에만 저장
- 빌드 도구: Python 3 표준 라이브러리만 사용 (`build.py`)

## 주요 기능

**디데이 탭**
- 여행까지 남은 날짜/시간 카운트다운, 출발·귀국일과 체류 일수
- 함께 가는 사람(나·가족 등)별 출발일 표시
- 오늘 할 일(준비물 체크), 예산 요약, 날씨·환율·시간대 참고 정보

**가이드 탭**
- 여행지별 추천 동선(하루 단위 테마 · 시간별 일정 · 팁 · 관람 포인트)
- 목적지 데이터 18곳 내장: 세부, 보홀, 코타키나발루, 다낭, 나트랑, 푸꾸옥, 방콕, 발리, 도쿄, 오사카, 후쿠오카, 삿포로, 오키나와, 타이베이, 싱가포르, 괌, 하와이, 제주
- 통화·환율·시간대·공항 코드 자동 추론, 기간/동반자 유형에 맞춘 일정·준비물 초안 생성
- 장소별 지도/유튜브/후기 검색 링크

**일정 허브 — 달력 · 타임라인**
- 기본 보기는 📅 달력: 여행 전체 기간(모든 티켓·일정의 가장 이른 날짜 ~ 가장 늦은 날짜)의 앞뒤 1개월만 보여 주고, 월 이동(‹ ›)과 ‘여행 시작 월’ 바로가기
- 날짜 칸마다 그날 일정 개수와 색 점(🔴 공통 · 🟢 카드별 · 🟡 개인별), 오늘은 테두리로 표시
- 날짜를 누르면 그날 세부 일정이 시간순으로 열리고 상세 · 수정 · 추가 · 유튜브 · 지출로 바로 이어짐(그날 일정 바로 추가 가능)
- 📅 달력 / ✈️ 타임라인 전환 + 범위 필터(전체 · 공통만 · 카드별(티켓 선택) · 개인별(구성원 선택)); 보기 모드와 필터는 기기에 기억됩니다

**가족 카드 · 개인 일정**
- 디데이 탭의 티켓 카드(`PYU`, `PYU Family`, `PSY Family` …)를 누르면 그 카드 전용 서랍이 열립니다(카드 안의 날짜 입력을 누를 때는 기존처럼 날짜 변경만)
- 카드 일정(`scope: 'ticket'`, `ticketId`)과 구성원 한 사람 한 사람의 개인 일정(`scope: 'member'`, `memberId`)을 추가·수정·삭제하고, 개인 공간 이름도 자유롭게 지정
- 여기서 만든 일정은 가이드 탭 달력·타임라인에 그대로 나타나 필터로 구분해 볼 수 있음

**대시보드 직접 편집 (카드 · 지금의 기록)**
- 카드(티켓) 헤더 우상단 ✏️ → 카드 이름 · 인원 태그 · 출발/도착지(코드·표시) · 확정 출발일 · 상태 배지(예정/확정 등) · 하단 설명 · 포인트 색을 고칩니다. 카드 서랍 위의 `✏️ 카드 정보 수정` · `🗑 카드 삭제`도 같은 폼입니다
- 카드 그리드 아래 `＋ 카드(일행) 추가` → 설정 모달을 거치지 않고 바로 새 카드 폼. 설정 모달의 티켓 줄과 같은 데이터(`cfg.tickets`)를 고칩니다
- 카드 삭제는 확인창에 연결된 카드 일정·구성원·개인 일정 개수를 안내하고 함께 정리합니다
- `지금의 기록`은 기본이 읽기 뷰이고, 우상단 `✏️ 편집`을 누르면 항목 이름·내용을 행마다 고치고 `＋ 항목 추가` · 행 `✕` 삭제 · `✓ 편집 완료`로 마무리합니다
- 히어로 문구(지역 · 제목)와 4개 요약 칩(기간/공항/환율/시차)은 누르면 설정으로 이어져 모두 고칠 수 있습니다

**내 이름 · 소속 카드**
- 처음 들어오면 “이름과 소속을 선택해 주세요” 안내(건너뛰기 가능), 헤더의 `👤 이름 · 카드` 배지로 언제든 변경
- 구성원은 서버 KV(`trip:<id>`의 `members`)에 함께 저장되어 방의 모든 사람에게 공유되고, 내 선택은 브라우저 `localStorage`(`cebu_me_<tripId>`)에 기억됩니다

**방 · 설정**
- 여행지·기간·동반자·예산을 바꾸면 일정과 준비물 초안을 다시 만들어 줌
- 방(trip)마다 URL 파라미터 `?trip=<id>`로 분리 저장
- 새 방은 초대 코드로만 만들 수 있고, 방마다 비밀번호를 걸어 링크를 아는 사람도 비밀번호를 넣어야 열리게 할 수 있음(서버 검증)

**가계부 · 준비물 · 자료실**
- 지출 기록과 예산 대비 요약(통화별 환산)
- 준비물 목록을 여러 개로 나누어 관리: 구성원별 👤 개인 목록과, '👥 구성원 초대 / 공동 작성'으로 구성원을 골라 묶은 👥 공동 목록
  - 공동 목록은 초대된 구성원 모두가 함께 항목 추가·수정·체크·제외할 수 있고 변경은 서버 KV에 저장되어 공유됨(`sharedWith: [memberId, …]`)
  - 목록 상단 배지로 `👤 개인` / `👥 공동 · OO 외 N명`을 구분
- PDF·엑셀·워드 문서 미리보기(PDF.js, SheetJS, Mammoth를 CDN에서 지연 로드), 링크·메모 보관

**백업**
- 전체 상태를 JSON으로 내려받기 / 불러오기

## 구조

```
src/data.js               목적지 데이터(18곳) · 통화/시간대 추론 · 일정/준비물 초안 엔진
src/app.js                화면 전체(디데이 · 가이드 · 설정/방/가계부/준비물/자료실 · JSON 백업)
src/style.css             스타일
src/index.html            셸(스크립트 3개를 인라인으로 합침)
build.py                  src/* → dist/index.html(단일 파일) + deploy/index.txt(정적 워커용 텍스트 모듈)
deploy/worker-api.mjs     API 워커 — 정적 자산 프록시 + /api/state (GET/PUT)
deploy/static-worker.mjs  정적 워커 — index.txt를 그대로 응답
deploy.sh                 Cloudflare API로 워커 업로드 (static | api)
```

`dist/`, `deploy/index.txt`는 `build.py`가 만드는 산출물이라 저장소에 넣지 않습니다.

## 빌드

```bash
python3 build.py
```

`src/index.html`의 `/*__CSS__*/`, `/*__DATA__*/`, `/*__APP__*/` 자리에 각 파일이 인라인으로 들어가
`dist/index.html`과 `deploy/index.txt`가 만들어집니다.

## 배포

Cloudflare 계정 정보는 저장소에 넣지 않고 환경변수로 넘깁니다.

| 환경변수 | 설명 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workers Scripts 편집 권한이 있는 API 토큰 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 계정 ID |
| `CLOUDFLARE_KV_NAMESPACE_ID` | KV 네임스페이스 ID (`api` 업로드 시 바인딩에 사용) |
| `STATIC_WORKER` / `API_WORKER` / `COMPAT_DATE` | (선택) 워커 이름과 compatibility date |

```bash
python3 build.py
./deploy.sh static     # 정적 HTML 업로드
./deploy.sh api        # API 워커 업로드 (바인딩 포함)
```

- API 워커는 `PUT /workers/scripts` 업로드 시 metadata에 바인딩을 함께 넣지 않으면 바인딩이 사라지므로, `deploy.sh`가 KV와 ASSETS(서비스 바인딩)를 metadata에 넣어 올립니다.
- API 워커는 정적 워커를 `ASSETS` 서비스 바인딩으로 프록시하고, `/api/*` 이외의 경로는 그대로 넘깁니다.

## API

```
GET  /api/state?trip=<id>        KV의 trip:<id> 값을 JSON으로 반환 (잠긴 방이면 401 { locked:true, title })
PUT  /api/state?trip=<id>        trip:<id> 에 저장 (256KB 이하) — 없는 방이면 초대 코드 필요, 잠긴 방이면 비밀번호/토큰 필요
POST /api/unlock?trip=<id>       { password } 검증 → 세션 토큰 발급
POST /api/room-password?trip=<id> { current, next } 방 비밀번호 설정·변경·해제 (next가 빈 값이면 잠금 해제)
GET  /api/room-info?trip=<id>    { exists, hasPassword, title } — 잠금 화면 안내용
```

- `trip`은 `^[a-z0-9_-]{1,40}$`만 허용하고, 없으면 `cebu-2027`을 사용합니다.
- 예전 단일 키 `state`가 남아 있고 `trip:<id>`가 비어 있으면 한 번 이전합니다.

## 초대 코드 · 방 잠금

**초대 코드 (새 방 생성 제한)**
- 아직 KV에 없는 방(`trip:<id>` 없음)을 `PUT /api/state`로 처음 만들 때는 요청 헤더 `x-invite-code`가 필요합니다. 없거나 틀리면 `403 { error: 'bad_invite_code' }`.
- 코드는 Worker 환경변수 `INVITE_CODE` 또는 KV 키 `_sys:invite_code`에서 읽습니다(환경변수가 있으면 우선, 대소문자 구분 없음). 값을 저장소에 넣지 않습니다.
- 예: `npx wrangler kv key put --namespace-id <KV ID> '_sys:invite_code' '원하는코드'` 또는 대시보드 Workers KV 화면에서 `_sys:invite_code` 값을 수정.

**방 비밀번호 (방별 잠금)**
- 비밀번호는 `meta:<id>`에 `{ alg:'pbkdf2-sha256', iter, salt, hash, ver }`로만 저장합니다(PBKDF2-HMAC-SHA256, 16바이트 salt). 해시는 API 응답에 절대 내려가지 않고 `hasPassword`/`x-room-locked` 헤더로만 알립니다.
- 비밀번호가 걸린 방은 `GET`·`PUT /api/state`에 `x-room-token`(세션 토큰) 또는 `x-room-pass`(비밀번호)가 있어야 하며, 없으면 `401 { locked:true, title }`만 응답합니다.
- `POST /api/unlock`이 발급하는 토큰은 `sess:<token>`에 TTL 30일로 저장되고, 비밀번호를 바꾸면(`ver` 증가) 이전 토큰은 즉시 무효가 됩니다.
- 잠금 해제 실패는 `rl:<id>:<ip>`에 10분간 집계해 12회를 넘으면 `429`로 잠시 막습니다.
- 새 방을 만들 때 비밀번호를 함께 정하려면 `PUT /api/state`에 `x-new-room-pass` 헤더를 붙입니다(응답에 바로 쓸 수 있는 `token` 포함).

## KV 키

| 키 | 내용 |
| --- | --- |
| `trip:<id>` | 여행 문서(JSON) |
| `meta:<id>` | 방 비밀번호 해시(서버 전용) |
| `sess:<token>` | 잠금 해제 세션(TTL 30일) |
| `rl:<id>:<ip>` | 잠금 해제 실패 횟수(TTL 10분) |
| `_sys:invite_code` | 초대 코드 |
| `state` | 예전 단일 저장 키(백업 보존) |

## 저장 규칙

- **서버(Workers KV)**: 설정 · 일정(공통/카드별/개인별) · 구성원(`members`) · 준비물 목록(개인/공동) · 가계부 · 자료실 메모 · 기록/메모 — 방(trip)마다 `trip:<id>` 키
- **브라우저(IndexedDB, 그 기기만)**: 사진 · 첨부 파일 (방별 분리)
- **브라우저(localStorage, 그 기기만)**: 내 프로필 선택 `cebu_me_<tripId>` · 방 잠금 토큰 `cebu_pass_<tripId>` · 보기 모드/필터 `cebu_view_<tripId>`
- 전체 상태 백업/복원은 앱의 JSON 내려받기 · 불러오기 사용

## 데이터 스키마 (여행 문서 `trip:<id>`)

```jsonc
{
  "v": 2,
  "cfg": { "tickets": [ { "id", "label", "pax", "date", … } ], … },
  "members": [ { "id", "name", "ticketId", "personalSpaceName" } ],
  "schedule": [
    { "id", "date", "time", "title", "scope": "common" | "ticket" | "member", "ticketId"?, "memberId"?, … }
  ],
  "checklist": [
    { "id", "name", "ownerId": "<memberId|''>", "sharedWith": ["<memberId>"], "data": { "카테고리": [items] } }
  ]
}
```

- 예전 문서에는 `members`·`scope`·`ownerId`·`sharedWith`가 없으므로, 불러올 때 `scope`가 없는 일정은 `common`, `ownerId`가 없는 목록은 개인 목록으로 자동 보정합니다(기존 데이터 손실 없음).

## 참고

- 외부 CDN(PDF.js, SheetJS, Mammoth)은 해당 미리보기를 처음 열 때만 불러옵니다.
- 저장소에는 API 토큰·계정 ID·네임스페이스 ID 같은 비밀값이 포함되어 있지 않습니다.
