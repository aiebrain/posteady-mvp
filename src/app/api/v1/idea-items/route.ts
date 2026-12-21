import { NextRequest } from "next/server";
import { listIdeaItems } from "@/server/domain/phase2-content";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const items = await listIdeaItems(getRepository(), ctx.user.id, req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id, req.nextUrl.searchParams.get("sourceId") ?? undefined);
    return json({ items });
  } catch (error) {
    return jsonError(error);
  }
}
