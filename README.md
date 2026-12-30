# 포스테디 Phase 1 · Phase 2

Phase 2는 콘텐츠 스튜디오, 아이디어 피드, 확장 AI 글쓰기, 브랜드 규칙, 타래·첫 댓글, 발행 시간표, 반복 예약, 카드뉴스, 릴스/롱폼, 결과 불명 알림, PWA 공유를 데모 모드로 더합니다. 외부 키 없이도 동작하고, 스키마는 `supabase/migrations/0004_phase2.sql`에 있습니다.

# 포스테디 Phase 1

SNS 마케팅 자동화 앱의 MVP입니다. 조직·워크스페이스, 데모/Supabase 인증, SNS 계정 연결(실 OAuth 또는 로컬 모의 연결), 미디어, 작성기, 예약 발행, 캘린더, 페르소나, AI 초안, 크레딧 원장을 포함합니다.

## 로컬 실행

```bash
cp .env.example .env.local
npm install
npm run dev
```

`NEXT_PUBLIC_SUPABASE_URL`과 SNS 클라이언트 비밀이 비어 있으면 데모 모드로 동작합니다.

- `npm run dev` 로컬 데모의 이메일, Google, Apple 가입은 로컬 세션으로 처리되고 조직 1개와 워크스페이스 1개가 만들어집니다. `npm start`, 배포 환경, production, Supabase 인증에서는 새 계정이 `ALLOWED_SIGNUP_EMAILS`, `SIGNUP_INVITE_CODE`, 또는 워크스페이스 초대 토큰 중 하나와 맞을 때만 만들어집니다. 그 외 가입은 403입니다. 이미 있는 계정의 로그인은 비밀번호로 그대로 됩니다. `SIGNUP_OPEN=0`이면 로컬 데모 가입도 닫힙니다.
- SNS 연결은 `/oauth/mock/[platform]` 동의 화면을 사용합니다. 토큰은 AES-256-GCM으로만 저장됩니다. 키는 `TOKEN_ENCRYPTION_KEY`에서 읽고, 그 값이 없으면 프로세스 메모리의 임시 키를 씁니다. 키는 데이터베이스에 저장하지 않습니다. 임시 키로 암호화한 토큰은 프로세스가 다시 시작되면 복호화되지 않으며, 계정을 다시 연결해야 합니다.
- 초안 생성은 언어 모델 키가 없으면 내장 모의 작성기를 사용합니다.
- 업로드 파일은 데이터베이스 blob 저장소에 둡니다. 이미지와 영상은 MIME과 매직 바이트, 크기, 영상 길이를 서버에서 확인하고 저장 경로는 워크스페이스 밖으로 나갈 수 없습니다.
- 워크스페이스 소유자 역할은 그 워크스페이스의 소유자만 부여하거나 바꿀 수 있습니다. 관리자는 소유자를 바꾸거나 소유자로 올릴 수 없습니다.

## 확인

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

스키마와 RLS는 `supabase/migrations`에 있습니다. 테스트는 PGlite로 테넌트 격리를 확인하고, 앱 동작은 메모리 저장소로 확인합니다.

배포나 외부 발행은 이 단계에서 하지 않습니다.
