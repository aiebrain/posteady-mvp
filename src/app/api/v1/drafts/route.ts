import { NextRequest } from "next/server";
import { listDrafts } from "@/server/domain/drafts";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const drafts = await listDrafts(getRepository(), ctx.user.id, workspaceId);
    return json({ drafts });
  } catch (error) {
    return jsonError(error);
  }
}
