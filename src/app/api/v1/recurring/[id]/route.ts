import { NextRequest } from "next/server";
import { cancelRecurring } from "@/server/domain/phase2-ops";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const result = await cancelRecurring(getRepository(), ctx.user.id, id);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
