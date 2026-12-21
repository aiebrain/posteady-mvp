import { NextRequest } from "next/server";
import { cancelPost, reschedulePost } from "@/server/domain/posts";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ scheduledAt?: string }>(req);
    const post = await reschedulePost(getRepository(), ctx.user.id, id, body.scheduledAt ?? "");
    return json({ post });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const post = await cancelPost(getRepository(), ctx.user.id, id);
    return json({ post });
  } catch (error) {
    return jsonError(error);
  }
}
