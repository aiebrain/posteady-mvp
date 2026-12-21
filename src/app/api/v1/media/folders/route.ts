import { NextRequest } from "next/server";
import { createFolder, listFolders } from "@/server/domain/media";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const folders = await listFolders(getRepository(), ctx.user.id, workspaceId);
    return json({ folders });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; name?: string }>(req);
    const folder = await createFolder(getRepository(), ctx.user.id, body.workspaceId ?? ctx.workspace.id, body.name ?? "");
    return json({ folder }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
