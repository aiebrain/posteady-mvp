import { NextRequest } from "next/server";
import { aiAnalytics } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const result = await aiAnalytics(getRepository(), ctx.user.id, ctx.workspace.id, "report");
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
