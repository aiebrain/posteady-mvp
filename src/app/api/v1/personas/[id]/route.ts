import { NextRequest } from "next/server";
import { deletePersona, updatePersona } from "@/server/domain/personas";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const body = await readJson<{
      name?: string;
      concept?: string;
      targetAudience?: string;
      hookStyle?: string;
      sentenceStyle?: string;
      ctaPattern?: string;
      extraInstructions?: string;
      coreTopics?: string[];
    }>(req);
    const persona = await updatePersona(getRepository(), ctx.user.id, id, body);
    return json({ persona });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const result = await deletePersona(getRepository(), ctx.user.id, id);
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
