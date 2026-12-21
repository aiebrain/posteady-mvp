import { NextRequest } from "next/server";
import { createPipeline, listPipelines } from "@/server/domain/phase3";
import type { StageMode } from "@/lib/phase3/rules";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const pipelines = await listPipelines(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ pipelines });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ name?: string; workspaceId?: string; collectIntervalHours?: number; modes?: Partial<Record<"collect" | "select" | "produce" | "schedule" | "evaluate", StageMode>> }>(req);
    const pipeline = await createPipeline(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      name: body.name ?? "",
      collectIntervalHours: body.collectIntervalHours,
      modes: body.modes,
    });
    return json({ pipeline }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
