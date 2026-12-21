import { NextRequest } from "next/server";
import { publicLinkPage, recordLinkEvent } from "@/server/domain/phase3";
import { json, jsonError, readJson } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const page = await publicLinkPage(getRepository(), slug, req.nextUrl.searchParams.get("password") ?? undefined);
    await recordLinkEvent(getRepository(), slug, {
      eventType: "view",
      referrerHost: req.headers.get("referer") ?? undefined,
      visitor: req.headers.get("user-agent") ?? undefined,
    });
    return json({ page });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const body = await readJson<{ blockId?: string }>(req);
    const result = await recordLinkEvent(getRepository(), slug, { eventType: "click", blockId: body.blockId });
    return json(result);
  } catch (error) {
    return jsonError(error);
  }
}
