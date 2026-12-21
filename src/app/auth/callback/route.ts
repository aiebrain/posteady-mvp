import { NextRequest, NextResponse } from "next/server";
import { isApiError } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { ensureExternalUser } from "@/server/domain/auth";
import { getRepository } from "@/server/repository";
import { getSupabaseServer } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const supabase = await getSupabaseServer();
  if (!supabase) return NextResponse.redirect(`${appUrl}/login?error=demo`);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(`${appUrl}/login?error=oauth`);
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error || !exchanged.data.user?.email) {
    return NextResponse.redirect(`${appUrl}/login?error=oauth`);
  }
  const user = exchanged.data.user;
  const email = user.email;
  if (!email) return NextResponse.redirect(`${appUrl}/login?error=oauth`);
  const provider = user.app_metadata?.provider === "apple" ? "apple" : "google";
  let result;
  try {
    result = await ensureExternalUser(getRepository(), {
      supabaseUserId: user.id,
      email,
      name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : undefined,
      provider,
    });
  } catch (error) {
    if (isApiError(error) && (error.status === 403 || error.status === 401)) {
      return NextResponse.redirect(`${appUrl}/login?error=signup`);
    }
    throw error;
  }
  const response = NextResponse.redirect(`${appUrl}${result.needsOnboarding ? "/onboarding" : "/dashboard"}`);
  response.cookies.set("posteady_session", result.sessionId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  response.cookies.set("posteady_ws", result.workspace.id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return response;
}
