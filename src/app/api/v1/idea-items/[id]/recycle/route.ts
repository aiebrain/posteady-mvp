import { NextRequest } from "next/server";
import { recycleIdeaItem } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ personaId?: string | null }>(req).catch(() => ({ personaId: null }));
    void ctx;
    const result = await recycleIdeaItem(getRepository(), ctx.user.id, id, body.personaId);
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
