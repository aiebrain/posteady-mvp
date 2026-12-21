import { NextRequest } from "next/server";
import { scheduleDowngrade } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ planCode?: string; workspaceId?: string }>(req);
    const result = await scheduleDowngrade(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      planCode: body.planCode ?? "",
    });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
