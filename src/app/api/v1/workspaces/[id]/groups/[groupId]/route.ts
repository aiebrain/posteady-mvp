import { NextRequest } from "next/server";
import { deleteGroup } from "@/server/domain/workspaces";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string; groupId: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id, groupId } = await context.params;
    const result = await deleteGroup(getRepository(), ctx.user.id, id, groupId);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
