import { NextRequest } from "next/server";
import { listPostingSlots, savePostingSlots } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const slots = await listPostingSlots(getRepository(), ctx.user.id, id);
    return json({ slots });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ slots?: { weekday: number; localTime: string }[]; groupId?: string | null }>(req);
    const slots = await savePostingSlots(getRepository(), ctx.user.id, { accountId: id, slots: body.slots ?? [], groupId: body.groupId });
    return json({ slots });
  } catch (error) {
    return jsonError(error);
  }
}
