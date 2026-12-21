import { NextRequest } from "next/server";
import { createUpload } from "@/server/domain/media";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; fileName?: string; mimeType?: string; bytes?: number; folderId?: string | null; tags?: string[] }>(req);
    const result = await createUpload(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      fileName: body.fileName ?? "file",
      mimeType: body.mimeType ?? "",
      bytes: body.bytes ?? 0,
      folderId: body.folderId,
      tags: body.tags,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
