import { NextRequest } from "next/server";
import { decideApproval } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ decision?: "review_done" | "approve" | "hold" | "request_changes"; reason?: string }>(req);
    const result = await decideApproval(getRepository(), ctx.user.id, id, { decision: body.decision ?? "approve", reason: body.reason });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
