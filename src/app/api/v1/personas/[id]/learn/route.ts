import { NextRequest } from "next/server";
import { learnPersona } from "@/server/domain/phase2-content";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{ samples?: { before: string; after: string }[]; likes?: string[] }>(req);
    const result = await learnPersona(getRepository(), ctx.user.id, id, body);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
