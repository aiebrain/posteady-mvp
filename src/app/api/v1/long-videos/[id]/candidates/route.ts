import { NextRequest } from "next/server";
import { requireMembership } from "@/server/domain/access";
import { ApiError } from "@/lib/errors";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const clips = await getRepository().transaction((data) => {
      const video = data.longVideos.find((item) => item.id === id);
      if (!video) throw new ApiError(404, "NOT_FOUND", "롱폼 영상을 찾을 수 없습니다.");
      requireMembership(data, ctx.user.id, video.workspaceId);
      return data.videoClips.filter((clip) => clip.longVideoId === id);
    });
    return json({ clips });
  } catch (error) {
    return jsonError(error);
  }
}
