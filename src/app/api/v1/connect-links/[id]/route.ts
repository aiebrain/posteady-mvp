import { NextRequest } from "next/server";
import { revokeConnectLink } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const link = await revokeConnectLink(getRepository(), ctx.user.id, id);
    return json({ link });
  } catch (error) {
    return jsonError(error);
  }
}
