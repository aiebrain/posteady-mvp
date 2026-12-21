import { NextRequest } from "next/server";
import { updateMember } from "@/server/domain/phase3";
import type { WsRole } from "@/server/repository/types";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string; userId: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id, userId } = await context.params;
    const body = await readJson<{ role?: WsRole; permissions?: Record<string, boolean> }>(req);
    const member = await updateMember(getRepository(), ctx.user.id, id, userId, body);
    return json({ member });
  } catch (error) {
    return jsonError(error);
  }
}
