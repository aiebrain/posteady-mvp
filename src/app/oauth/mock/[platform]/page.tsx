import { notFound } from "next/navigation";
import { isPlatform, PLATFORM_META, type Platform } from "@/lib/platforms";
import { Button, TextInput } from "@/components/ui";

export default async function MockOAuthPage({
  params,
  searchParams,
}: {
  params: Promise<{ platform: string }>;
  searchParams: Promise<{ state?: string }>;
}) {
  const { platform: raw } = await params;
  const { state } = await searchParams;
  if (!isPlatform(raw) || !state) notFound();
  const platform: Platform = raw;
  const meta = PLATFORM_META[platform];

  return (
    <main className="mx-auto max-w-lg px-5 py-16">
      <p className="text-sm font-semibold text-moss-700">모의 {meta.label} 로그인</p>
      <h1 className="mt-2 font-display text-4xl">{meta.label} 계정 연결</h1>
      <p className="mt-3 text-sm leading-relaxed text-[#5c564c]">
        플랫폼 앱 자격 증명이 없어 샌드박스 동의 화면을 사용합니다. 비밀번호는 받지 않으며, 토큰은 AES-256-GCM으로 저장됩니다.
        {meta.hint}
      </p>
      <form className="panel mt-6 space-y-3 p-5" action={`/api/oauth/mock/${platform}`} method="post">
        <input type="hidden" name="state" value={state} />
        <label className="block text-sm">사용자 이름
          <TextInput className="mt-1" name="username" required defaultValue={`${platform}_demo`} />
        </label>
        <label className="block text-sm">표시 이름
          <TextInput className="mt-1" name="displayName" defaultValue={`${meta.label} 데모`} />
        </label>
        <label className="block text-sm">플랫폼 계정 ID
          <TextInput className="mt-1" name="platformAccountId" required defaultValue={`${platform}-demo-account`} />
        </label>
        <label className="block text-sm">분석용 샘플 게시물 수
          <TextInput className="mt-1" name="samplePostCount" type="number" min={0} defaultValue={12} />
        </label>
        {platform === "instagram" ? (
          <label className="block text-sm">계정 유형
            <select className="field mt-1" name="accountType" defaultValue="business">
              <option value="personal">개인 (거부)</option>
              <option value="business">비즈니스</option>
              <option value="creator">크리에이터</option>
            </select>
          </label>
        ) : null}
        {platform === "facebook" ? (
          <label className="block text-sm">계정 유형
            <select className="field mt-1" name="accountType" defaultValue="page">
              <option value="profile">개인 프로필 (거부)</option>
              <option value="page">페이지</option>
            </select>
          </label>
        ) : null}
        {platform === "linkedin" ? (
          <label className="block text-sm">계정 유형
            <select className="field mt-1" name="accountType" defaultValue="person">
              <option value="person">개인</option>
              <option value="company">회사 페이지</option>
              <option value="unknown">알 수 없음 (거부)</option>
            </select>
          </label>
        ) : null}
        {platform === "youtube" ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="hasChannel" defaultChecked /> 채널이 있는 Google 계정
          </label>
        ) : null}
        <Button type="submit">연결 허용</Button>
      </form>
    </main>
  );
}
