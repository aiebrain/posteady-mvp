import { NextRequest } from "next/server";
import { saveShare } from "@/server/domain/phase2-ops";
import { json, jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const form = await req.formData();
    const file = form.get("media");
    const body = file instanceof File ? Buffer.from(await file.arrayBuffer()) : null;
    const result = await saveShare(getRepository(), ctx.user.id, {
      workspaceId: ctx.workspace.id,
      intent: String(form.get("intent") || req.nextUrl.searchParams.get("intent") || ""),
      title: String(form.get("title") || ""),
      text: String(form.get("text") || ""),
      url: String(form.get("url") || ""),
      fileName: file instanceof File ? file.name : null,
      mimeType: file instanceof File ? file.type : null,
      bytes: body ? body.length : null,
      body,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
