# 포스테디 (Posteady MVP)

마케터·대행사를 위한 SNS 콘텐츠 스튜디오이자 멀티채널 예약 발행 MVP입니다. 소재를 모으고, 페르소나에 맞춰 초안을 만들고, Threads·X·LinkedIn·Instagram·TikTok·YouTube·Facebook에 채널별로 나눠 예약합니다.

현재 코드는 **로컬 데모/모의 연동**으로 외부 키 없이 전체 흐름을 시험할 수 있습니다. 실서비스용 외부 연동은 일부만 연결되어 있습니다.

| 영역 | 키가 없을 때 | 키가 있을 때 |
| --- | --- | --- |
| 로그인 | 로컬 데모 세션 | Supabase 이메일·Google·Apple |
| SNS 계정 연결 | `/oauth/mock/[platform]` 모의 동의 화면 | 해당 플랫폼 공식 OAuth |
| 초안·분석 요약 | 내장 모의 작성기 | OpenRouter 또는 OpenAI |
| 발행 | 모의 발행 어댑터 (`src/server/publish/adapters.ts`) | 동일. 실제 SNS 게시 API 호출은 아직 없습니다 |
| 아이디어 피드 수집 | 내장 데모 RSS | 요청에 XML을 넘기면 그 피드를 파싱합니다. 원격 URL을 직접 가져오지는 않습니다 |
| 결제 | 모의 체크아웃 | `STRIPE_SECRET_KEY` 또는 `DOMESTIC_PG_KEY`가 있으면 sandbox 모드. 실제 결제망 호출(`liveNetwork`)은 항상 `false`입니다 |
| 네이버 순위·경쟁 계정 | 해시/샘플 기반 모의 결과 | 외부 수집기 연동 없음 |

가입 시 조직 1개, 워크스페이스 1개, 7일 체험, 체험 크레딧 1,500이 만들어집니다. 한 사용자는 조직 하나에만 속합니다.

## 주요 기능

화면 경로는 `src/app/(app)/`와 사이드바(`src/components/app-shell.tsx`) 기준입니다. 기능 게이트와 한도는 `src/lib/phase3/plans.ts`에 있습니다.

### Phase 1 — 워크스페이스, 작성, 예약

- **인증·온보딩** (`/login`, `/onboarding`): 이메일 가입은 비밀번호 8자 이상. 데모의 Google·Apple은 입력한 이메일을 해당 로그인 방식으로 연결합니다. 온보딩에서 조직 이름과 사용 목적(만들고 게시까지 / 예약·게시만 / 만들기만)을 고릅니다.
- **대시보드** (`/dashboard`): 재연결이 필요한 계정, 다가오는 예약, 실패한 게시물을 보여 줍니다.
- **계정 연결** (`/accounts`): 플랫폼별 OAuth. Instagram은 비즈니스·크리에이터, Facebook은 페이지, YouTube는 채널이 있는 계정, LinkedIn은 개인 또는 회사만 연결됩니다. 토큰은 AES-256-GCM으로 저장합니다.
- **미디어** (`/media`): 폴더·태그. JPEG/PNG/WebP/GIF/MP4/MOV/WebM. 서버가 MIME, 매직 바이트, 크기, 영상 길이(최대 30분)를 검사합니다.
- **작성기·캘린더** (`/composer`, `/calendar`): 채널별 글자·미디어 한도 검사 후 워크스페이스 시간대로 예약하고 UTC로 저장합니다. 한 채널의 실패가 다른 채널을 막지 않습니다.
- **페르소나·초안·크레딧** (`/personas`, `/drafts`, `/credits`): 링크/텍스트/파일에서 초안을 만들고, 월 크레딧을 먼저 씁니다. 잔액은 0 아래로 내려가지 않습니다.
- **설정** (`/settings`): 워크스페이스 이름, 언어, 시간대, 기본 계정, 계정 그룹.

### Phase 2 — 스튜디오, 피드, 카드뉴스, 영상

- **스튜디오** (`/studio`): 소재 → 초안 → 예약 → 게시 보드. 한 단계씩만 이동합니다.
- **아이디어** (`/ideas`): RSS, Atom, YouTube, Instagram, X, Threads, TikTok, Facebook 페이지, LinkedIn 회사, Reddit, Telegram, GitHub, Google 키워드 소스. OPML 가져오기/보내기.
- **브랜드 규칙** (`/brand`): 금지어, 고유명사, 필수 문구, 과장 표현. 맞춤법·주장 검사 API가 있습니다.
- **타래·첫 댓글**: Threads·X 타래(작성기 15개, API 25개). LinkedIn·Instagram·YouTube·TikTok·Facebook 첫 댓글.
- **시간표·반복 예약** (`/queue`): 계정별 게시 슬롯, CSV 대량 예약(한 번에 200줄), 반복·이벤트 리마인더.
- **카드뉴스** (`/carousels`): 비율 1:1, 3:4, 4:5, 9:16, 16:9. 슬라이드 편집 후 게시물로 연결.
- **영상** (`/videos`): 릴스 대본·장면, 롱폼 후보 클립. 렌더는 `ffmpeg`가 있으면 짧은 MP4를 만들고, 없으면 저장소의 샘플 영상을 씁니다.
- **결과 불명·PWA**: 발행 결과가 불명이면 `unknown`으로 남기고 확인 API로 마감합니다. `public/manifest.webmanifest`의 Web Share Target이 `/api/share`로 들어옵니다.

### Phase 3 — 팀, 인박스, 분석, 결제, 자동화

- **멤버·승인** (`/members`, `/approvals`): 역할은 소유자, 관리자, 멤버, 클라이언트. 클라이언트 검토 링크(`/api/review/[token]`)는 7일간 유효합니다. 내용이 바뀌면 재승인이 필요하고, 승인 전에는 발행이 막힙니다.
- **파이프라인** (`/pipelines`): 수집 → 선별 → 제작 → 예약 → 평가. 단계마다 자동 또는 승인 대기.
- **인박스** (`/inbox`): 댓글, 멘션, DM. Instagram·Facebook DM은 24시간 안에만 답장. 저장 답장, 번역, 댓글/DM 키워드 자동화.
- **분석** (`/analytics`): 직전 동일 기간 비교, 수집 API, AI 리포트·채팅. LLM 키가 없으면 모의 작성기를 씁니다.
- **링크 페이지** (`/links`): 공개 페이지(`/api/l/[slug]`). 방문·클릭만 집계하고 IP 원문은 저장하지 않습니다.
- **결제** (`/billing`): 스케줄러, 크리에이터, 프로, 팩토리, 네이버 순위 플랜. 해지는 기간 끝까지 유지되고, 다운그레이드는 다음 갱신일부터입니다.
- **운영** (`/ops`): 발행 실패율, 큐 지연, 최근 로그.
- **API·MCP**: 워크스페이스 API 키, `/api/v1/jobs` 멱등 작업, `/api/mcp`의 `create_pipeline`·`analytics_overview`.
- **기타 API**: 경쟁 계정, 클라이언트 리포트, 네이버 순위 대상, 상품, 현지화, UGC 권한, 알림 설정(이메일·웹 푸시·카카오).

플랜 가격과 포함 기능은 코드의 체험/쿼터 로직용 값입니다. 실제 청구는 결제 웹훅이 구독 상태를 바꿀 때 반영됩니다.

## 기술 스택

`package.json` 기준입니다.

- **앱**: Next.js 15, React 19, TypeScript, Tailwind CSS, Zod
- **데이터**: `pg`(Postgres), 로컬은 `@electric-sql/pglite`
- **인증(선택)**: `@supabase/ssr`, `@supabase/supabase-js`
- **테스트**: Vitest
- **기타**: lucide-react, clsx

### 디렉터리

```
src/app/            페이지와 Route Handler
src/app/(app)/      로그인 이후 작업 화면
src/app/api/        인증, v1 API, OAuth, 웹훅, 크론, MCP
src/components/     화면 컴포넌트
src/lib/            환경 변수, 플랫폼 규칙, 미디어 검사, 플랜
src/server/         도메인 로직, 저장소, OAuth, 발행 워커, 암호화
migrations/         앱 런타임 저장소 SQL (문서·blob)
supabase/migrations Phase 1~3 스키마, RLS, 크레딧 함수
scripts/migrate.mjs DATABASE_URL이 있을 때 migrations/ 적용
tests/              Vitest
public/             PWA 매니페스트, 서비스 워커
```

앱이 실제로 읽고 쓰는 저장소는 `migrations/`의 문서 저장소입니다. `supabase/migrations/`는 관계형 스키마와 RLS이며, `tests/rls.test.ts`가 PGlite에 적용해 테넌트 격리를 확인합니다.

## 로컬 실행

### 준비물

- Node.js 18.18 이상 (Next.js 15 요구 사항). `package.json`에 `engines` 필드는 없습니다.
- npm
- Postgres는 선택입니다. `DATABASE_URL`이 없으면 내장 PGlite를 씁니다.
- 릴스 렌더에 `ffmpeg`가 있으면 짧은 MP4를 만들고, 없으면 샘플 영상을 씁니다.

### 설치와 개발 서버

```bash
cp .env.example .env.local
npm install
npm run dev
```

브라우저에서 [http://localhost:3000](http://localhost:3000)을 엽니다. `.env.example`의 비밀 값을 비워 두면 데모 모드입니다.

로컬 데모(`npm run dev`, Supabase 없음, production 아님)에서는 이메일·Google·Apple로 새 계정을 만들 수 있습니다. `SIGNUP_OPEN=0`이면 로컬 데모 가입도 닫힙니다.

### 데이터베이스 마이그레이션

**로컬 기본값 (`DATABASE_URL` 없음)**  
개발 서버가 `.pglite`에 `migrations/001_demo_store.sql`, `migrations/002_drop_demo_token_key.sql`을 자동 적용합니다. 별도 명령은 없습니다. production 빌드·서버에서 `DATABASE_URL`이 없으면 메모리 PGlite를 씁니다.

**Postgres를 쓸 때**

```bash
# .env.local 또는 환경에 DATABASE_URL을 넣습니다.
# 풀러를 쓰면 잠금용으로 DATABASE_URL_UNPOOLED를 따로 둘 수 있습니다.
node scripts/migrate.mjs
```

`npm run build`는 `next build` 다음에 `node scripts/migrate.mjs`를 실행합니다. `DATABASE_URL`이 비어 있으면 마이그레이션은 건너뜁니다.

**Supabase 스키마·RLS**  
`supabase/migrations/`의 `0001_phase1_schema.sql` → `0002_rls.sql` → `0003_credit_functions.sql` → `0004_phase2.sql` → `0005_phase3.sql` 순서로 적용합니다. 앱 저장소 마이그레이션과는 별개입니다.

### 프로덕션 빌드

```bash
npm run build
npm start
```

`npm start`와 production에서는 새 가입이 기본적으로 닫혀 있습니다.

## 환경 변수

`.env.example`을 복사한 뒤 값을 채웁니다. 실제 비밀 값은 커밋하지 않습니다.

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | 선택 | OAuth 리다이렉트에 쓰는 공개 origin. 비우면 `http://localhost:3000` |
| `NEXT_PUBLIC_SUPABASE_URL` | 선택 | Supabase 프로젝트 URL. 비우면 데모 인증 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 선택 | Supabase anon 키. URL과 함께 있어야 데모 인증이 꺼집니다 |
| `SUPABASE_SERVICE_ROLE_KEY` | 선택 | `.env.example`과 서버 env 스키마에 있습니다. 현재 앱 코드는 이 값으로 별도 클라이언트를 만들지 않습니다 |
| `TOKEN_ENCRYPTION_KEY` | 운영 시 필요 | 32바이트를 base64로 인코딩한 AES-256-GCM 키. 로컬에서 비우면 프로세스 메모리의 임시 키를 쓰고 DB에는 저장하지 않습니다. 재시작 후 기존 암호문은 복호화되지 않아 계정을 다시 연결해야 합니다 |
| `ALLOWED_SIGNUP_EMAILS` | 선택 | 쉼표로 구분한 가입 허용 이메일 |
| `SIGNUP_INVITE_CODE` | 선택 | 공유 가입 코드 |
| `CRON_SECRET` | 데모 밖에서는 필수 | `POST /api/internal/cron/publish`의 `x-cron-secret`. 데모가 아니고 값이 없으면 401 |
| `BILLING_WEBHOOK_SECRET` | 웹훅 사용 시 필수 | 비어 있으면 `POST /api/webhooks/billing`이 모든 서명을 거절합니다 |
| `SNS_WEBHOOK_SECRET` | 웹훅 사용 시 필수 | 비어 있으면 `POST /api/webhooks/sns`가 모든 서명을 거절합니다 |
| `OPENAI_API_KEY` | 선택 | 초안 생성용. OpenRouter 키가 있으면 OpenRouter를 먼저 씁니다 |
| `OPENROUTER_API_KEY` | 선택 | 초안 생성용. 둘 다 비우면 모의 작성기 |
| `OPENROUTER_MODEL` | 선택 | 기본값 `openai/gpt-4o-mini` |
| `THREADS_CLIENT_ID` / `THREADS_CLIENT_SECRET` | 선택 | 둘 다 있으면 Threads 실 OAuth, 아니면 모의 동의 화면 |
| `X_CLIENT_ID` / `X_CLIENT_SECRET` | 선택 | X 실 OAuth 또는 모의 연결 |
| `LINKEDIN_CLIENT_ID` / `LINKEDIN_CLIENT_SECRET` | 선택 | LinkedIn 실 OAuth 또는 모의 연결 |
| `META_CLIENT_ID` / `META_CLIENT_SECRET` | 선택 | Instagram·Facebook 실 OAuth 또는 모의 연결 |
| `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` | 선택 | TikTok 실 OAuth 또는 모의 연결 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 선택 | YouTube 실 OAuth 또는 모의 연결 |

`.env.example`에 없지만 코드가 읽는 값:

| 변수 | 설명 |
| --- | --- |
| `DATABASE_URL` | 있으면 Postgres. 없으면 PGlite. 호스팅(`CURSOR_APP_ID`가 설정된 환경)에서는 필수 |
| `DATABASE_URL_UNPOOLED` | `scripts/migrate.mjs`의 세션 잠금용 직접 연결. 없으면 `DATABASE_URL` 사용 |
| `SIGNUP_OPEN` | `0` 또는 `false`이면 로컬 데모 가입도 닫힘. 호스팅 가입을 다시 열지는 않음 |
| `STRIPE_SECRET_KEY` | 있으면 해외 결제 어댑터가 sandbox. 실제 결제망은 호출하지 않음 |
| `DOMESTIC_PG_KEY` | 있으면 국내 결제 어댑터가 sandbox. 실제 결제망은 호출하지 않음 |
| `KAKAO_ALIMTALK_KEY` | 있으면 카카오 알림 delivery를 `live`로 표시. 실제 발송 연동은 이 플래그 수준입니다 |

호스팅·production·Supabase 인증에서는 새 계정이 `ALLOWED_SIGNUP_EMAILS`, `SIGNUP_INVITE_CODE`, 또는 해당 이메일의 워크스페이스 초대 토큰과 맞을 때만 만들어집니다. 그 외 가입은 403입니다. 기존 계정 로그인은 비밀번호로 됩니다.

## 보안 및 실서비스 전환 전 체크리스트

코드에 들어 있는 보호 장치:

- 워크스페이스 멤버십을 서버에서 확인하고, 다른 워크스페이스 발행 트리거를 거절합니다.
- 소유자 역할은 그 워크스페이스 소유자만 부여하거나 바꿀 수 있습니다. 관리자는 소유자를 바꾸거나 소유자로 올릴 수 없습니다.
- 호스팅·production·Supabase 가입은 허용 이메일, 가입 코드, 초대 토큰으로 제한됩니다.
- 결제·SNS 웹훅은 비밀 값이 없거나 서명이 맞지 않으면 401입니다.
- SNS 토큰 암호화 키는 `TOKEN_ENCRYPTION_KEY` 또는 프로세스 메모리에만 두고, 데이터베이스에 저장하지 않습니다.
- 업로드는 MIME, 매직 바이트, 크기, 영상 길이를 검사하고, 저장 키가 워크스페이스 경로를 벗어나지 못하게 합니다.
- 데모 로그인도 비밀번호를 요구하고, 해시는 scrypt로 저장합니다.

실서비스 전에 필요한 것:

- 운영 Postgres와 `DATABASE_URL` (풀러를 쓰면 `DATABASE_URL_UNPOOLED`)
- 고정된 `TOKEN_ENCRYPTION_KEY`
- 실제 LLM 키 (`OPENROUTER_API_KEY` 또는 `OPENAI_API_KEY`)
- 플랫폼별 SNS OAuth 앱 키와 `NEXT_PUBLIC_APP_URL`
- Supabase를 쓸 경우 URL·anon 키, 그리고 `supabase/migrations` 적용
- `CRON_SECRET`, `BILLING_WEBHOOK_SECRET`, `SNS_WEBHOOK_SECRET`
- 가입 허용 목록 또는 초대 코드
- 결제 키를 넣더라도 현재 어댑터는 sandbox/mock이며 실제 결제망을 호출하지 않습니다. 실결제는 별도 연동이 필요합니다
- 발행 어댑터는 현재 모의 결과만 반환합니다. 실제 SNS 게시는 별도 연동이 필요합니다

## 테스트와 검증

`package.json` 스크립트입니다.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

`npm test`는 Vitest로 `tests/**/*.test.ts`를 실행합니다. API·테넌트 규칙, 크레딧, 발행 워커, 워크스페이스 발행 권한, 토큰, RLS, Phase 2·3, 보안 회귀, 데모 DB 저장소를 확인합니다. 앱 동작 테스트는 메모리 저장소를 쓰고, RLS 테스트는 PGlite에 `supabase/migrations`를 적용합니다.
