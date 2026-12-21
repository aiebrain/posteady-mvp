import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getSupabaseServer } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const provider = req.nextUrl.searchParams.get("provider") === "apple" ? "apple" : "google";
  const supabase = await getSupabaseServer();
  if (!supabase) return NextResponse.redirect(`${appUrl}/login?error=demo`);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${appUrl}/auth/callback` },
  });
  if (error || !data.url) return NextResponse.redirect(`${appUrl}/login?error=oauth`);
  return NextResponse.redirect(data.url);
}
