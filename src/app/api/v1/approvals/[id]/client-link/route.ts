import { NextRequest } from "next/server";
import { createClientReviewLink } from "@/server/domain/phase3";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const link = await createClientReviewLink(getRepository(), ctx.user.id, id);
    return json({ link }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
