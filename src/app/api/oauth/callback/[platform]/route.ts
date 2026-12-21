import { NextRequest, NextResponse } from "next/server";
import { isApiError } from "@/lib/errors";
import { isPlatform } from "@/lib/platforms";
import { liveCallback } from "@/server/domain/accounts";
import { requestOrigin } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ platform: string }> }) {
  const { platform } = await context.params;
  const appUrl = requestOrigin(req);
  if (!isPlatform(platform)) {
    return NextResponse.redirect(`${appUrl}/accounts?error=rejected&reason=${encodeURIComponent("지원하지 않는 플랫폼입니다.")}`);
  }
  try {
    const result = await liveCallback(getRepository(), platform, {
      code: req.nextUrl.searchParams.get("code") ?? undefined,
      state: req.nextUrl.searchParams.get("state") ?? undefined,
      error: req.nextUrl.searchParams.get("error") ?? undefined,
    });
    const flag = result.reconnected ? "reconnected=1" : "connected=1";
    return NextResponse.redirect(`${appUrl}/accounts?${flag}`);
  } catch (error) {
    const message = isApiError(error) ? error.message : "계정 연결에 실패했습니다.";
    const code = isApiError(error) ? error.code : "OAUTH_FAILED";
    const key = code === "DUPLICATE_CONNECTION" ? "duplicate" : "rejected";
    return NextResponse.redirect(`${appUrl}/accounts?error=${key}&reason=${encodeURIComponent(message)}`);
  }
}
