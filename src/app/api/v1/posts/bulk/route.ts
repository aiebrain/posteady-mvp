import { NextRequest } from "next/server";
import { importBulk } from "@/server/domain/phase2-ops";
import { json, jsonError, readJson, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireUser(req);
    const body = await readJson<{ workspaceId?: string; fileName?: string; csv?: string }>(req);
    const result = await importBulk(getRepository(), ctx.user.id, {
      workspaceId: body.workspaceId ?? ctx.workspace.id,
      fileName: body.fileName ?? "bulk.csv",
      csv: body.csv ?? "",
    });
    return json(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
