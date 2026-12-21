import { NextRequest } from "next/server";
import { exportWorkspaceOpml, importOpml } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const xml = await exportWorkspaceOpml(getRepository(), ctx.user.id, req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id);
    return new Response(xml, { headers: { "content-type": "text/x-opml; charset=utf-8" } });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; xml?: string }>(req);
    const result = await importOpml(getRepository(), ctx.user.id, body.workspaceId ?? ctx.workspace.id, body.xml ?? "");
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
