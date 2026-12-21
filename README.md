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

- 이메일, Google, Apple 가입은 로컬 세션으로 처리되고 조직 1개와 워크스페이스 1개가 만들어집니다.
- SNS 연결은 `/oauth/mock/[platform]` 동의 화면을 사용합니다. 토큰은 AES-256-GCM으로만 저장됩니다.
- 초안 생성은 언어 모델 키가 없으면 내장 모의 작성기를 사용합니다.
- 업로드 파일과 저장소는 `.data/`에 있으며 Git에 올리지 않습니다.

## 확인

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

스키마와 RLS는 `supabase/migrations`에 있습니다. 테스트는 PGlite로 테넌트 격리를 확인하고, 앱 동작은 메모리 저장소로 확인합니다.

배포나 외부 발행은 이 단계에서 하지 않습니다.
