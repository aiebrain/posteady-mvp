import { NextRequest, NextResponse } from "next/server";
import { ApiError } from "@/lib/errors";
import { jsonError, readJson, requireUser } from "@/server/http";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string }>(req);
    const workspace = ctx.workspaces.find((item) => item.id === body.workspaceId);
    if (!workspace) throw new ApiError(403, "INSUFFICIENT_PERMISSION", "전환할 수 없는 워크스페이스입니다.");
    const response = NextResponse.json({ workspace });
    response.cookies.set("posteady_ws", workspace.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
