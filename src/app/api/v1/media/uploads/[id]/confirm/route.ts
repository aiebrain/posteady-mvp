import { NextRequest } from "next/server";
import { confirmUpload } from "@/server/domain/media";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const upload = await confirmUpload(getRepository(), ctx.user.id, id);
    return json({ upload });
  } catch (error) {
    return jsonError(error);
  }
}
