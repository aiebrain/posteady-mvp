import { NextRequest } from "next/server";
import { decidePipelineRun } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const run = await decidePipelineRun(getRepository(), ctx.user.id, id, false);
    return json({ run });
  } catch (error) {
    return jsonError(error);
  }
}
