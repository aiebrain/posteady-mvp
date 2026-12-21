import { NextRequest } from "next/server";
import { createLinkPage } from "@/server/domain/phase3";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; slug?: string; title?: string; pixels?: Record<string, string>; password?: string; hideBadge?: boolean }>(req);
    const page = await createLinkPage(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      slug: body.slug ?? "",
      title: body.title,
      pixels: body.pixels,
      password: body.password,
      hideBadge: body.hideBadge,
    });
    return json({ page }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
