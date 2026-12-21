import { NextRequest } from "next/server";
import { fetchIdeaSource } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; sourceId?: string; xml?: string; force?: boolean }>(req);
    const result = await fetchIdeaSource(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      sourceId: body.sourceId,
      xml: body.xml,
      force: body.force ?? true,
    });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
