import { NextRequest } from "next/server";
import { replyToComment } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ text?: string }>(req);
    const reply = await replyToComment(getRepository(), ctx.user.id, id, body.text ?? "");
    return json({ reply });
  } catch (error) {
    return jsonError(error);
  }
}
