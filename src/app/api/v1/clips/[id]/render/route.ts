import { NextRequest } from "next/server";
import { renderClip } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ layout?: string }>(req).catch(() => ({ layout: "auto" }));
    const result = await renderClip(getRepository(), ctx.user.id, id, body.layout ?? "auto");
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
