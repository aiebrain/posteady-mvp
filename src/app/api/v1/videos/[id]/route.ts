import { NextRequest } from "next/server";
import { requireMembership } from "@/server/domain/access";
import { updateVideoTimeline } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const video = await getRepository().transaction((data) => {
      const found = data.videos.find((item) => item.id === id);
      if (!found) return null;
      requireMembership(data, ctx.user.id, found.workspaceId);
      return found;
    });
    if (!video) return json({ error: { code: "NOT_FOUND", message: "영상을 찾을 수 없습니다." } }, 404);
    return json({ video });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ script?: string; scenes?: { id: string; text: string; narration: string; durationSec: number }[]; timeline?: { tracks: { id: string; kind: "media" | "sfx" | "voice" | "text"; label: string; startSec: number; durationSec: number; text?: string }[] } }>(req);
    const video = await updateVideoTimeline(getRepository(), ctx.user.id, id, body);
    return json({ video });
  } catch (error) {
    return jsonError(error);
  }
}
