import { NextRequest } from "next/server";
import { deleteWorkspace, updateWorkspace } from "@/server/domain/workspaces";
import type { WorkspaceKind } from "@/server/repository/types";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{
      name?: string;
      language?: string;
      timezone?: string;
      defaultAccountId?: string | null;
      defaultAnalyticsPeriod?: string;
      defaultPage?: string | null;
      dmViewEnabled?: boolean;
      kind?: WorkspaceKind;
    }>(req);
    const workspace = await updateWorkspace(getRepository(), ctx.user.id, id, body);
    return json({ workspace });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const result = await deleteWorkspace(getRepository(), ctx.user.id, id);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
