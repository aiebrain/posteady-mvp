import { NextRequest } from "next/server";
import { generateDraft } from "@/server/domain/drafts";
import { generateExtendedDraft } from "@/server/domain/phase2-content";
import type { Platform } from "@/lib/platforms";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{
      workspaceId?: string;
      sourceType?: "link" | "text" | "file";
      source?: string;
      personaId?: string | null;
      instructions?: string;
      fileName?: string;
      channels?: Platform[];
      length?: "short" | "persona" | "full";
      requiredPhrases?: string[];
      productIds?: string[];
      languages?: string[];
      fileCount?: number;
      ocr?: boolean;
      accountGroupId?: string | null;
    }>(req);
    const extended = Boolean(body.channels?.length || body.languages?.length || body.length || body.requiredPhrases?.length || body.productIds?.length || body.ocr || body.accountGroupId);
    if (extended) {
      const result = await generateExtendedDraft(getRepository(), ctx.user.id, {
        workspaceId: body.workspaceId ?? ctx.workspace.id,
        sourceType: body.sourceType ?? "text",
        source: body.source ?? "",
        personaId: body.personaId,
        channels: body.channels,
        length: body.length,
        instructions: body.instructions,
        requiredPhrases: body.requiredPhrases,
        productIds: body.productIds,
        languages: body.languages,
        fileCount: body.fileCount ?? (body.sourceType === "file" ? 1 : 1),
        ocr: body.ocr,
        accountGroupId: body.accountGroupId,
      });
      return json(result, 201);
    }
    const result = await generateDraft(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      sourceType: body.sourceType ?? "text",
      source: body.source ?? "",
      personaId: body.personaId,
      instructions: body.instructions,
      fileName: body.fileName,
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
