import { NextRequest } from "next/server";
import { listApprovals } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const approvals = await listApprovals(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ approvals });
  } catch (error) {
    return jsonError(error);
  }
}
