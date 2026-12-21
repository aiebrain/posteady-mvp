import { NextRequest } from "next/server";
import { regenerateDraft } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ instructions?: string }>(req);
    const result = await regenerateDraft(getRepository(), ctx.user.id, id, body.instructions);
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
