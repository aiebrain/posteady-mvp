import { NextRequest } from "next/server";
import { createClientReport } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; periodStart?: string; periodEnd?: string; logoText?: string; schedule?: "monthly" | "once"; ai?: boolean }>(req);
    const report = await createClientReport(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      periodStart: body.periodStart ?? "",
      periodEnd: body.periodEnd ?? "",
      logoText: body.logoText,
      schedule: body.schedule,
      ai: body.ai,
    });
    return json({ report }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
