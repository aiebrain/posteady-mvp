import { NextRequest } from "next/server";
import { deleteMedia, updateMedia } from "@/server/domain/media";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ folderId?: string | null; tags?: string[] }>(req);
    const media = await updateMedia(getRepository(), ctx.user.id, id, body);
    return json({ media });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const result = await deleteMedia(getRepository(), ctx.user.id, id);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
