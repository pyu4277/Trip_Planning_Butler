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

**방 · 설정**
- 여행지·기간·동반자·예산을 바꾸면 일정과 준비물 초안을 다시 만들어 줌
- 방(trip)마다 URL 파라미터 `?trip=<id>`로 분리 저장
- 새 방은 초대 코드로만 만들 수 있고, 방마다 비밀번호를 걸어 링크를 아는 사람도 비밀번호를 넣어야 열리게 할 수 있음(서버 검증)

**가계부 · 준비물 · 자료실**
- 지출 기록과 예산 대비 요약(통화별 환산)
- 사람별 준비물 체크리스트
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

- **서버(Workers KV)**: 설정 · 일정 · 준비물(사람별) · 가계부 · 자료실 메모 · 기록/메모 — 방(trip)마다 `trip:<id>` 키
- **브라우저(IndexedDB, 그 기기만)**: 사진 · 첨부 파일 (방별 분리)
- 전체 상태 백업/복원은 앱의 JSON 내려받기 · 불러오기 사용

## 참고

- 외부 CDN(PDF.js, SheetJS, Mammoth)은 해당 미리보기를 처음 열 때만 불러옵니다.
- 저장소에는 API 토큰·계정 ID·네임스페이스 ID 같은 비밀값이 포함되어 있지 않습니다.
