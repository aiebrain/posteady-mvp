import { NextRequest } from "next/server";
import { ApiError } from "@/lib/errors";
import { loginOrSignup } from "@/server/domain/auth";
import { jsonError, readJson, withSession } from "@/server/http";
import { getRepository } from "@/server/repository";
import type { AuthProvider } from "@/server/repository/types";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<{ provider?: AuthProvider; email?: string; password?: string; name?: string; signupCode?: string }>(req);
    if (!body.email) throw new ApiError(422, "VALIDATION_ERROR", "이메일이 필요합니다.");
    const result = await loginOrSignup(getRepository(), {
      provider: body.provider ?? "email",
      email: body.email,
      password: body.password,
      name: body.name,
      signupCode: body.signupCode,
    });
    return withSession(
      {
        created: result.created,
        needsOnboarding: result.needsOnboarding,
        user: result.user,
        organization: result.organization,
        workspace: result.workspace,
      },
      result.sessionId,
      result.workspace.id,
      result.created ? 201 : 200,
    );
  } catch (error) {
    return jsonError(error);
  }
}
