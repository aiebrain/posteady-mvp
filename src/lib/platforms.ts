export const PLATFORMS = [
  "threads",
  "x",
  "linkedin",
  "instagram",
  "tiktok",
  "youtube",
  "facebook",
] as const;

export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_META: Record<
  Platform,
  { label: string; sync: boolean; hint: string }
> = {
  threads: { label: "Threads", sync: true, hint: "개인 계정 · 텍스트는 즉시 발행" },
  x: { label: "X", sync: true, hint: "개인 계정 · 발행 시 크레딧 사용" },
  linkedin: { label: "LinkedIn", sync: true, hint: "개인 프로필 또는 회사 페이지" },
  instagram: { label: "Instagram", sync: false, hint: "비즈니스 · 크리에이터 계정만" },
  tiktok: { label: "TikTok", sync: false, hint: "비동기 발행 · 인박스 마무리 가능" },
  youtube: { label: "YouTube", sync: false, hint: "채널이 있는 계정만" },
  facebook: { label: "Facebook", sync: false, hint: "페이지 계정만" },
};

export function isPlatform(value: string): value is Platform {
  return (PLATFORMS as readonly string[]).includes(value);
}

export const ASYNC_PLATFORMS = new Set<Platform>(["instagram", "tiktok", "youtube", "facebook"]);
