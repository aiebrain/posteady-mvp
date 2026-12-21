import { NextRequest } from "next/server";
import { createConnectLink, listConnectLinks } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const links = await listConnectLinks(getRepository(), ctx.user.id, ctx.workspace.id);
    return json({ links });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ kind?: "client" | "ai"; platforms?: string[]; dmVisibility?: "workspace" | "connector_only" | "hidden"; workspaceId?: string }>(req);
    const link = await createConnectLink(getRepository(), ctx.user.id, { workspaceId: body.workspaceId ?? ctx.workspace.id, ...body });
    return json({ link }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
