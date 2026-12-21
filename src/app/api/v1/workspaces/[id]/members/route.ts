import { NextRequest } from "next/server";
import { inviteMember, listMembers } from "@/server/domain/phase3";
import type { WsRole } from "@/server/repository/types";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const result = await listMembers(getRepository(), ctx.user.id, id);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ email?: string; role?: WsRole; permissions?: Record<string, boolean>; emailLanguage?: string }>(req);
    const result = await inviteMember(getRepository(), ctx.user.id, {
      workspaceId: id,
      email: body.email ?? "",
      role: body.role ?? "member",
      permissions: body.permissions,
      emailLanguage: body.emailLanguage,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
