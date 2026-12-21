import { NextRequest } from "next/server";
import { drainPublisher } from "@/server/publish/worker";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const result = await drainPublisher(getRepository(), { workspaceId }, 3);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
