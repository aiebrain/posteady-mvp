import { NextRequest } from "next/server";
import { runAutomation } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ platformId?: string; text?: string; email?: string }>(req);
    const result = await runAutomation(getRepository(), ctx.user.id, id, {
      platformId: body.platformId ?? "",
      text: body.text ?? "",
      email: body.email,
    });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
