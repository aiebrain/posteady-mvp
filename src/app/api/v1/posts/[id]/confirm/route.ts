import { NextRequest } from "next/server";
import { confirmPublished } from "@/server/domain/posts";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ published?: boolean }>(req);
    const post = await confirmPublished(getRepository(), ctx.user.id, id, Boolean(body.published));
    return json({ post });
  } catch (error) {
    return jsonError(error);
  }
}
