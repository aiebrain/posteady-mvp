import { NextRequest } from "next/server";
import { createRecurring } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string; accountId?: string; body?: string; kind?: "recurring" | "event_reminder";
      start?: string; unit?: "day" | "week" | "month"; interval?: number; weekdays?: number[];
      count?: number | null; until?: string | null; eventAt?: string; offsets?: string[];
    }>(req);
    const result = await createRecurring(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      accountId: body.accountId ?? "",
      body: body.body ?? "",
      kind: body.kind,
      start: body.start,
      unit: body.unit,
      interval: body.interval,
      weekdays: body.weekdays,
      count: body.count,
      until: body.until,
      eventAt: body.eventAt,
      offsets: body.offsets,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
