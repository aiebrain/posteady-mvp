import { NextRequest } from "next/server";
import { createIdeaSource, listIdeaSources } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const sources = await listIdeaSources(getRepository(), ctx.user.id, req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id);
    return json({ sources });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; sourceType?: string; url?: string; title?: string }>(req);
    const source = await createIdeaSource(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      sourceType: body.sourceType ?? "rss",
      url: body.url ?? "",
      title: body.title,
    });
    return json({ source }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
