import { NextRequest } from "next/server";
import { createPosts, listPosts, type PostOverride } from "@/server/domain/posts";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const params = req.nextUrl.searchParams;
    const posts = await listPosts(getRepository(), ctx.user.id, {
      workspaceId: params.get("workspaceId") ?? ctx.workspace.id,
      status: params.get("status") ?? undefined,
      from: params.get("from") ?? undefined,
      to: params.get("to") ?? undefined,
      templates: params.get("templates") === "1",
    });
    return json({ posts });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string;
      accountIds?: string[];
      common?: { text?: string; mediaIds?: string[] };
      overrides?: Record<string, PostOverride>;
      publish?: { mode?: "draft" | "schedule" | "now"; scheduledAt?: string; timezone?: string };
      asTemplate?: boolean;
      threadSegments?: string[];
      via?: "composer" | "api";
      postType?: string;
    }>(req);
    const result = await createPosts(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      accountIds: body.accountIds ?? [],
      common: { text: body.common?.text ?? "", mediaIds: body.common?.mediaIds ?? [] },
      overrides: body.overrides,
      publish: {
        mode: body.publish?.mode ?? "draft",
        scheduledAt: body.publish?.scheduledAt,
        timezone: body.publish?.timezone,
      },
      asTemplate: body.asTemplate,
      threadSegments: body.threadSegments,
      via: body.via,
      postType: body.postType,
    });
    return json(result, result.accepted ? 202 : 200);
  } catch (error) {
    return jsonError(error);
  }
}
