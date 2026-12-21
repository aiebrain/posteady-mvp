import { NextRequest } from "next/server";
import { collectAnalytics } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; rows?: { socialAccountId: string; day: string; engagements: number }[] }>(req);
    const result = await collectAnalytics(getRepository(), ctx.user.id, body.workspaceId ?? ctx.workspace.id, body.rows ?? []);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
