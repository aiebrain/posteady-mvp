import { NextRequest } from "next/server";
import { getCarousel, updateCarouselSlide } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    return json(await getCarousel(getRepository(), ctx.user.id, id));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ position?: number; background?: string; elements?: { id: string; type: "text" | "shape" | "image"; text: string; x: number; y: number; w: number; h: number; rotation: number; fill: string }[] }>(req);
    const slide = await updateCarouselSlide(getRepository(), ctx.user.id, id, body.position ?? 1, {
      background: body.background,
      elements: body.elements,
    });
    return json({ slide });
  } catch (error) {
    return jsonError(error);
  }
}
