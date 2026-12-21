import { NextRequest, NextResponse } from "next/server";
import { ApiError, isApiError } from "@/lib/errors";
import { authorizeWorkspace, type WorkspaceAction } from "@/server/domain/access";
import { readSession, type SessionContext } from "@/server/domain/auth";
import { getRepository, type Repository } from "@/server/repository";

export function requestOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host")?.trim();
  if (!host) return req.nextUrl.origin;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(/:$/, "");
  return `${proto}://${host}`;
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function jsonError(error: unknown) {
  if (isApiError(error)) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } },
      { status: error.status },
    );
  }
  console.error(error);
  return NextResponse.json({ error: { code: "INTERNAL", message: "요청을 처리하지 못했습니다." } }, { status: 500 });
}

export async function readJson<T>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(422, "VALIDATION_ERROR", "JSON 본문이 필요합니다.");
  }
}

export async function contextFromRequest(req: NextRequest, repo: Repository = getRepository()): Promise<SessionContext | null> {
  const sessionId = req.cookies.get("posteady_session")?.value;
  const workspaceId = req.nextUrl.searchParams.get("workspaceId") || req.cookies.get("posteady_ws")?.value;
  return repo.transaction((data) => readSession(data, sessionId, workspaceId));
}

export async function requireUser(req: NextRequest): Promise<SessionContext> {
  const ctx = await contextFromRequest(req);
  if (!ctx) throw new ApiError(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  return ctx;
}

export function withSession(data: unknown, sessionId: string, workspaceId: string, status = 200) {
  const response = NextResponse.json(data, { status });
  response.cookies.set("posteady_session", sessionId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  response.cookies.set("posteady_ws", workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

export function clearSession() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set("posteady_session", "", { httpOnly: true, path: "/", maxAge: 0 });
  response.cookies.set("posteady_ws", "", { httpOnly: true, path: "/", maxAge: 0 });
  return response;
}

export function workspaceIdField(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new ApiError(422, "VALIDATION_ERROR", "workspaceId는 문자열이어야 합니다.");
  const trimmed = value.trim();
  return trimmed || null;
}

/** Distinct workspace ids supplied by the client. Empty values are ignored. Disagreement is a validation error. */
export function resolveSuppliedWorkspaceId(sources: Array<string | null | undefined>): string | null {
  const values = sources.map((value) => value?.trim() ?? "").filter((value) => value.length > 0);
  const unique = [...new Set(values)];
  if (unique.length > 1) throw new ApiError(422, "VALIDATION_ERROR", "요청에 서로 다른 workspaceId가 있습니다.");
  return unique[0] ?? null;
}

export async function readOptionalJson(req: NextRequest): Promise<Record<string, unknown> | null> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) return null;
  const text = await req.text();
  if (!text.trim()) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ApiError(422, "VALIDATION_ERROR", "JSON 본문이 필요합니다.");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (isApiError(error)) throw error;
    throw new ApiError(422, "VALIDATION_ERROR", "JSON 본문이 필요합니다.");
  }
}

/**
 * Resolves a client workspace id (route param, JSON body, query, `x-workspace-id`)
 * and checks it against the authenticated user before any workspace mutation.
 * When the client omits an id, the session workspace is used.
 */
export async function bindWorkspace(
  ctx: SessionContext,
  req: NextRequest,
  input: { action: WorkspaceAction; bodyWorkspaceId?: string | null; paramWorkspaceId?: string | null },
): Promise<{ workspaceId: string }> {
  const workspaceId =
    resolveSuppliedWorkspaceId([
      input.paramWorkspaceId,
      input.bodyWorkspaceId,
      req.nextUrl.searchParams.get("workspaceId"),
      req.headers.get("x-workspace-id"),
    ]) ?? ctx.workspace.id;
  await authorizeWorkspace(getRepository(), ctx.user.id, workspaceId, input.action);
  return { workspaceId };
}
