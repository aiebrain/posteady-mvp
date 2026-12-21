import { NextRequest } from "next/server";
import { listConversations } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const conversations = await listConversations(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ conversations });
  } catch (error) {
    return jsonError(error);
  }
}
