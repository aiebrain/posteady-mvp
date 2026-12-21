import { NextRequest } from "next/server";
import { trackCompetitor } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; platform?: "threads" | "instagram" | "tiktok"; handle?: string; tags?: string[] }>(req);
    const competitor = await trackCompetitor(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      platform: body.platform ?? "instagram",
      handle: body.handle ?? "",
      tags: body.tags,
    });
    return json({ competitor }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
