import { NextRequest } from "next/server";
import { createWorkspace, listWorkspaces } from "@/server/domain/workspaces";
import type { WorkspaceKind } from "@/server/repository/types";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const workspaces = await listWorkspaces(getRepository(), ctx.user.id);
    return json({ workspaces });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ name?: string; kind?: WorkspaceKind; language?: string; timezone?: string }>(req);
    const workspace = await createWorkspace(getRepository(), ctx.user.id, {
      name: body.name ?? "",
      kind: body.kind,
      language: body.language,
      timezone: body.timezone,
    });
    return json({ workspace }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
