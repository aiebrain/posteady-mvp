import { NextRequest } from "next/server";
import { bindWorkspace, json, jsonError, readOptionalJson, requireUser, workspaceIdField } from "@/server/http";
import { publishWorkspaceNow } from "@/server/publish/worker";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readOptionalJson(req);
    const bodyWorkspaceId = body && "workspaceId" in body ? workspaceIdField(body.workspaceId) : null;
    const { workspaceId } = await bindWorkspace(ctx, req, { action: "publish", bodyWorkspaceId });
    const result = await publishWorkspaceNow(getRepository(), ctx.user.id, workspaceId);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
