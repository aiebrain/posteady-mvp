import { NextRequest } from "next/server";
import { ApiError } from "@/lib/errors";
import { listAccounts } from "@/server/domain/accounts";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    if (!workspaceId) throw new ApiError(422, "VALIDATION_ERROR", "워크스페이스가 필요합니다.");
    const accounts = await listAccounts(getRepository(), ctx.user.id, workspaceId);
    return json({ accounts });
  } catch (error) {
    return jsonError(error);
  }
}
