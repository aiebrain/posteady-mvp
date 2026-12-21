import { NextRequest } from "next/server";
import { listMedia } from "@/server/domain/media";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const folderId = req.nextUrl.searchParams.get("folderId");
    const media = await listMedia(getRepository(), ctx.user.id, workspaceId, folderId);
    return json({ media });
  } catch (error) {
    return jsonError(error);
  }
}
