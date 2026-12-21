import type { Platform } from "@/lib/platforms";

export interface ConnectProfile {
  platformAccountId: string;
  accountType: string | null;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  channelId?: string | null;
  samplePostCount?: number;
}

export function accountRejectionReason(platform: Platform, profile: ConnectProfile): string | null {
  if (!profile.platformAccountId.trim()) {
    return "플랫폼 계정 식별자가 없습니다.";
  }
  if (platform === "instagram") {
    if (profile.accountType !== "business" && profile.accountType !== "creator") {
      return "Instagram은 비즈니스 또는 크리에이터 계정만 연결할 수 있습니다. 개인 계정은 지원하지 않습니다.";
    }
  }
  if (platform === "facebook") {
    if (profile.accountType !== "page") {
      return "Facebook은 페이지 계정만 연결할 수 있습니다. 개인 프로필은 연결할 수 없습니다.";
    }
  }
  if (platform === "youtube") {
    if (!profile.channelId) {
      return "YouTube는 채널이 있는 Google 계정만 연결할 수 있습니다.";
    }
  }
  if (platform === "linkedin") {
    if (profile.accountType !== "person" && profile.accountType !== "company") {
      return "LinkedIn은 개인 프로필 또는 회사 페이지로 연결해야 합니다.";
    }
  }
  return null;
}
