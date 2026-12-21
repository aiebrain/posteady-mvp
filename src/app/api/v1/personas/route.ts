import { NextRequest } from "next/server";
import { listPersonas } from "@/server/domain/personas";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaceId = req.nextUrl.searchParams.get("workspaceId") ?? ctx.workspace.id;
    const personas = await listPersonas(getRepository(), ctx.user.id, workspaceId);
    return json({ personas });
  } catch (error) {
    return jsonError(error);
  }
}
