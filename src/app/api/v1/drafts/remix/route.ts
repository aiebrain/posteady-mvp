import { NextRequest } from "next/server";
import { remixBest } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; postIds?: string[]; personaId?: string | null; topic?: string }>(req);
    const result = await remixBest(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      postIds: body.postIds ?? [],
      personaId: body.personaId,
      topic: body.topic,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
