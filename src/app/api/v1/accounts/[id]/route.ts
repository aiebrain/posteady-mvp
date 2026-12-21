import { NextRequest } from "next/server";
import { disconnectAccount, updateAccount } from "@/server/domain/accounts";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{
      accountGroupId?: string | null;
      country?: string | null;
      dmVisibility?: "workspace" | "connector_only" | "hidden";
      igStoryCrosspostDefault?: boolean;
      status?: "reconnect_required";
    }>(req);
    const account = await updateAccount(getRepository(), ctx.user.id, id, body);
    return json({ account });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ confirm?: string }>(req);
    const result = await disconnectAccount(getRepository(), ctx.user.id, id, body.confirm ?? "");
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
