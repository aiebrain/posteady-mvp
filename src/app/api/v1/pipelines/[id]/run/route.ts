import { NextRequest } from "next/server";
import { runPipeline } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const runs = await runPipeline(getRepository(), ctx.user.id, id);
    return json({ runs });
  } catch (error) {
    return jsonError(error);
  }
}
