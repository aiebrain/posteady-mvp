import { NextRequest } from "next/server";
import { nextOpenSlot } from "@/server/domain/phase2-ops";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const result = await nextOpenSlot(getRepository(), ctx.user.id, id);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
