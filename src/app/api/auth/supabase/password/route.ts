import { NextRequest } from "next/server";
import { ApiError } from "@/lib/errors";
import { assertSignupPermitted, ensureExternalUser } from "@/server/domain/auth";
import { jsonError, readJson, withSession } from "@/server/http";
import { getRepository } from "@/server/repository";
import { getSupabaseServer } from "@/lib/supabase/server";

export async function POST(req: NextRequest) {
  try {
    const supabase = await getSupabaseServer();
    if (!supabase) throw new ApiError(501, "DEMO_MODE", "Supabase가 설정되지 않아 데모 로그인을 사용합니다.");
    const body = await readJson<{ email?: string; password?: string; mode?: "login" | "signup"; name?: string; signupCode?: string }>(req);
    if (!body.email || !body.password) throw new ApiError(422, "VALIDATION_ERROR", "이메일과 비밀번호가 필요합니다.");
    if (body.mode === "signup") {
      await assertSignupPermitted(getRepository(), { email: body.email, signupCode: body.signupCode, emailVerified: false });
    }
    const auth = body.mode === "signup"
      ? await supabase.auth.signUp({ email: body.email, password: body.password, options: { data: { full_name: body.name } } })
      : await supabase.auth.signInWithPassword({ email: body.email, password: body.password });
    if (auth.error || !auth.data.user?.email) {
      throw new ApiError(401, "UNAUTHENTICATED", auth.error?.message || "로그인에 실패했습니다.");
    }
    if (!auth.data.session) {
      return jsonError(new ApiError(202, "EMAIL_CONFIRMATION", "이메일 확인이 필요합니다. 받은 편지함을 확인해 주세요."));
    }
    const result = await ensureExternalUser(getRepository(), {
      supabaseUserId: auth.data.user.id,
      email: auth.data.user.email,
      name: body.name,
      provider: "email",
      signupCode: body.signupCode,
    });
    return withSession(
      { created: result.created, needsOnboarding: result.needsOnboarding, user: result.user, workspace: result.workspace },
      result.sessionId,
      result.workspace.id,
      result.created ? 201 : 200,
    );
  } catch (error) {
    return jsonError(error);
  }
}
