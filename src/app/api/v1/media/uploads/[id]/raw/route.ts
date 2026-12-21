import { NextRequest } from "next/server";
import { writeUpload } from "@/server/domain/media";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const bytes = Buffer.from(await req.arrayBuffer());
    const upload = await writeUpload(getRepository(), ctx.user.id, id, bytes);
    return json({ upload });
  } catch (error) {
    return jsonError(error);
  }
}
