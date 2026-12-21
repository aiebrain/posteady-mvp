import { NextRequest } from "next/server";
import { recyclePost } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ workspaceId?: string; personaId?: string | null }>(req);
    const result = await recyclePost(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      postId: id,
      personaId: body.personaId,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
