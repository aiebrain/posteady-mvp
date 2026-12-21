import { NextRequest } from "next/server";
import { requireMembership } from "@/server/domain/access";
import { createCarousel } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const carousels = await getRepository().transaction((data) => {
      requireMembership(data, ctx.user.id, workspaceId);
      return data.carousels.filter((item) => item.workspaceId === workspaceId);
    });
    return json({ carousels });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; source?: string; ratio?: string; templateId?: string | null; structure?: string; language?: string }>(req);
    const result = await createCarousel(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      source: body.source ?? "",
      ratio: body.ratio,
      templateId: body.templateId,
      structure: body.structure,
      language: body.language,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
