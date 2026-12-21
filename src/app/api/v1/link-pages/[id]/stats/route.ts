import { NextRequest } from "next/server";
import { linkStats } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const stats = await linkStats(getRepository(), ctx.user.id, id);
    return json({ stats });
  } catch (error) {
    return jsonError(error);
  }
}
