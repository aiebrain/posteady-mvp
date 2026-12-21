import { NextRequest } from "next/server";
import { scheduleAutoRepost } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ delayMinutes?: number }>(req);
    const result = await scheduleAutoRepost(getRepository(), ctx.user.id, { postId: id, delayMinutes: body.delayMinutes ?? 0 });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
