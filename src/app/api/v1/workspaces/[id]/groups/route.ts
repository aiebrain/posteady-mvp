import { NextRequest } from "next/server";
import { createGroup, listGroups } from "@/server/domain/workspaces";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const groups = await listGroups(getRepository(), ctx.user.id, id);
    return json({ groups });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ name?: string }>(req);
    const group = await createGroup(getRepository(), ctx.user.id, id, body.name ?? "");
    return json({ group }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
