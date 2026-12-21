import { NextRequest } from "next/server";
import { aiAnalytics } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ question?: string }>(req);
    const result = await aiAnalytics(getRepository(), ctx.user.id, ctx.workspace.id, "chat", body.question);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
