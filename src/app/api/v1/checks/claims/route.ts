import { NextRequest } from "next/server";
import { runCheck } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; text?: string; accountGroupId?: string | null; recheck?: boolean }>(req);
    const result = await runCheck(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      text: body.text ?? "",
      accountGroupId: body.accountGroupId,
      kind: "claims",
      recheck: body.recheck,
    });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
