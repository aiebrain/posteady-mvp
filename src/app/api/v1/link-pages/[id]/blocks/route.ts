import { NextRequest } from "next/server";
import { addLinkBlock } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ blockType?: string; content?: Record<string, unknown> }>(req);
    const block = await addLinkBlock(getRepository(), ctx.user.id, id, { blockType: body.blockType ?? "link", content: body.content ?? {} });
    return json({ block }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
