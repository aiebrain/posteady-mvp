import { NextRequest } from "next/server";
import { updateTrackedPostContent } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ body?: string }>(req);
    const result = await updateTrackedPostContent(getRepository(), ctx.user.id, id, body.body ?? "");
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
