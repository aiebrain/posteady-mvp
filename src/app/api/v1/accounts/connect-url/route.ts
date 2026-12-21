import { NextRequest } from "next/server";
import { ApiError } from "@/lib/errors";
import { startConnect } from "@/server/domain/accounts";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const platform = req.nextUrl.searchParams.get("platform") ?? "";
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    if (!platform) throw new ApiError(422, "VALIDATION_ERROR", "플랫폼이 필요합니다.");
    const result = await startConnect(getRepository(), ctx.user.id, workspaceId, platform);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
