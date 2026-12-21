import { NextRequest, NextResponse } from "next/server";
import { isApiError } from "@/lib/errors";
import { isPlatform } from "@/lib/platforms";
import type { ConnectProfile } from "@/lib/account-rules";
import { completeConnection } from "@/server/domain/accounts";
import { requestOrigin } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ platform: string }> }) {
  const { platform } = await context.params;
  const appUrl = requestOrigin(req);
  if (!isPlatform(platform)) {
    return NextResponse.redirect(`${appUrl}/accounts?error=rejected&reason=${encodeURIComponent("지원하지 않는 플랫폼입니다.")}`, 303);
  }
  const form = await req.formData();
  const state = String(form.get("state") ?? "");
  const username = String(form.get("username") ?? "demo").trim();
  const profile: ConnectProfile = {
    platformAccountId: String(form.get("platformAccountId") ?? username).trim(),
    accountType: String(form.get("accountType") ?? "") || null,
    username,
    displayName: String(form.get("displayName") ?? username).trim(),
    channelId: form.get("hasChannel") === "on" || form.get("channelId") ? String(form.get("channelId") || `${username}-channel`) : null,
    samplePostCount: Number(form.get("samplePostCount") ?? 12),
  };
  if (platform === "youtube" && form.get("hasChannel") !== "on") profile.channelId = null;
  if (platform !== "youtube") profile.channelId = profile.channelId;
  try {
    const result = await completeConnection(getRepository(), {
      state,
      platform,
      profile,
      tokens: {
        accessToken: `mock-access-${platform}-${profile.platformAccountId}`,
        refreshToken: `mock-refresh-${platform}-${profile.platformAccountId}`,
        expiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    const flag = result.reconnected ? "reconnected=1" : "connected=1";
    return NextResponse.redirect(`${appUrl}/accounts?${flag}`, 303);
  } catch (error) {
    const message = isApiError(error) ? error.message : "계정 연결에 실패했습니다.";
    const code = isApiError(error) ? error.code : "OAUTH_FAILED";
    const key = code === "DUPLICATE_CONNECTION" ? "duplicate" : "rejected";
    return NextResponse.redirect(`${appUrl}/accounts?error=${key}&reason=${encodeURIComponent(message)}`, 303);
  }
}
