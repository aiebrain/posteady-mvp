import { NextRequest } from "next/server";
import { createReel } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; source?: string; language?: string; reelType?: string }>(req);
    const result = await createReel(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      source: body.source ?? "",
      language: body.language,
      reelType: body.reelType,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
