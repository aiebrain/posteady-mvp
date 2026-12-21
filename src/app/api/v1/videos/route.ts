import { NextRequest } from "next/server";
import { requireMembership } from "@/server/domain/access";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const videos = await getRepository().transaction((data) => {
      requireMembership(data, ctx.user.id, workspaceId);
      return data.videos.filter((item) => item.workspaceId === workspaceId);
    });
    return json({ videos });
  } catch (error) {
    return jsonError(error);
  }
}
