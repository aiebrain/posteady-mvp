import { NextRequest } from "next/server";
import { getDashboard } from "@/server/domain/dashboard";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const dashboard = await getDashboard(getRepository(), ctx.user.id, workspaceId);
    return json(dashboard);
  } catch (error) {
    return jsonError(error);
  }
}
