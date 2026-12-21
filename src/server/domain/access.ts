import { ApiError } from "@/lib/errors";
import type { Repository } from "@/server/repository";
import type { AppData, OrganizationRecord, WorkspaceMemberRecord, WorkspaceRecord } from "@/server/repository/types";

export function membership(data: AppData, userId: string, workspaceId: string): WorkspaceMemberRecord | undefined {
  return data.workspaceMembers.find((member) => member.userId === userId && member.workspaceId === workspaceId);
}

export function requireMembership(data: AppData, userId: string, workspaceId: string): WorkspaceMemberRecord {
  const member = membership(data, userId, workspaceId);
  const workspace = data.workspaces.find((item) => item.id === workspaceId && !item.deletedAt);
  if (!member || !workspace) {
    throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 워크스페이스에 접근할 수 없습니다.");
  }
  return member;
}

export function requireWriter(data: AppData, userId: string, workspaceId: string): WorkspaceMemberRecord {
  const member = requireMembership(data, userId, workspaceId);
  if (member.role === "client" || member.permissions["post.schedule"] === false) {
    throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 작업을 할 권한이 없습니다.");
  }
  return member;
}

export function requireOrgOwner(data: AppData, userId: string, organizationId: string) {
  const member = data.organizationMembers.find(
    (item) => item.userId === userId && item.organizationId === organizationId && item.orgRole === "owner",
  );
  if (!member) {
    throw new ApiError(403, "INSUFFICIENT_PERMISSION", "조직 소유자만 워크스페이스를 만들 수 있습니다.");
  }
  return member;
}

export function workspaceOrThrow(data: AppData, workspaceId: string): WorkspaceRecord {
  const workspace = data.workspaces.find((item) => item.id === workspaceId && !item.deletedAt);
  if (!workspace) throw new ApiError(404, "NOT_FOUND", "워크스페이스를 찾을 수 없습니다.");
  return workspace;
}

export function organizationForUser(data: AppData, userId: string): OrganizationRecord | undefined {
  const member = data.organizationMembers.find((item) => item.userId === userId);
  if (!member) return undefined;
  return data.organizations.find((org) => org.id === member.organizationId);
}

export async function withWorkspace<T>(
  repo: Repository,
  userId: string,
  workspaceId: string,
  fn: (data: AppData) => T | Promise<T>,
  write = false,
): Promise<T> {
  return repo.transaction(async (data) => {
    if (write) requireWriter(data, userId, workspaceId);
    else requireMembership(data, userId, workspaceId);
    return fn(data);
  });
}

export type WorkspaceAction = "read" | "publish";

/**
 * Server-side workspace gate. `publish` requires a non-client member with `post.schedule`.
 * Missing and foreign workspace ids both return 403 so callers cannot probe ids.
 */
export async function authorizeWorkspace(
  repo: Repository,
  userId: string,
  workspaceId: string,
  action: WorkspaceAction,
): Promise<WorkspaceMemberRecord> {
  if (!userId) throw new ApiError(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  const id = workspaceId.trim();
  if (!id) throw new ApiError(403, "INSUFFICIENT_PERMISSION", "이 워크스페이스에 접근할 수 없습니다.");
  return repo.transaction((data) => (action === "publish" ? requireWriter(data, userId, id) : requireMembership(data, userId, id)));
}
