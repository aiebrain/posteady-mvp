import { NextRequest } from "next/server";
import { renderVideo } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ variant?: string }>(req).catch(() => ({ variant: "mp4" }));
    const result = await renderVideo(getRepository(), ctx.user.id, id, body.variant ?? "mp4");
    return json({
      render: result.render,
      renderer: result.renderer,
      creditsCharged: result.creditsCharged,
      width: result.render.width,
      height: result.render.height,
    }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
