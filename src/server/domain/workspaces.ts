import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import type { Repository } from "@/server/repository";
import type { WorkspaceKind, WorkspaceRecord } from "@/server/repository/types";
import { organizationForUser, requireMembership, requireOrgOwner, requireWriter, workspaceOrThrow } from "@/server/domain/access";
import { assertWorkspaceQuota } from "@/server/domain/phase3";

function iso(): string {
  return new Date().toISOString();
}

const TIMEZONES = new Set(Intl.supportedValuesOf("timeZone"));

export async function listWorkspaces(repo: Repository, userId: string) {
  return repo.transaction((data) => {
    return data.workspaces.filter(
      (workspace) => !workspace.deletedAt && data.workspaceMembers.some((member) => member.workspaceId === workspace.id && member.userId === userId),
    );
  });
}

export async function createWorkspace(
  repo: Repository,
  userId: string,
  input: { name: string; kind?: WorkspaceKind; language?: string; timezone?: string },
) {
  const name = input.name.trim();
  if (!name) throw new ApiError(422, "VALIDATION_ERROR", "워크스페이스 이름이 필요합니다.");
  const timezone = input.timezone ?? "Asia/Seoul";
  if (!TIMEZONES.has(timezone)) throw new ApiError(422, "VALIDATION_ERROR", "알 수 없는 타임존입니다.");
  const language = input.language ?? "ko";
  if (!/^[a-z]{2}(-[A-Za-z0-9]+)?$/.test(language)) {
    throw new ApiError(422, "VALIDATION_ERROR", "언어 코드가 올바르지 않습니다.");
  }
  return repo.transaction((data) => {
    const organization = organizationForUser(data, userId);
    if (!organization) throw new ApiError(404, "NOT_FOUND", "조직을 찾을 수 없습니다.");
    requireOrgOwner(data, userId, organization.id);
    assertWorkspaceQuota(data, organization.id);
    const workspace: WorkspaceRecord = {
      id: uid(),
      organizationId: organization.id,
      name,
      kind: input.kind ?? "brand",
      language,
      timezone,
      defaultAccountId: null,
      defaultAnalyticsPeriod: "30d",
      defaultPage: "dashboard",
      dmViewEnabled: true,
      deletedAt: null,
      createdAt: iso(),
      updatedAt: iso(),
    };
    data.workspaces.push(workspace);
    data.workspaceMembers.push({
      workspaceId: workspace.id,
      userId,
      role: "owner",
      permissions: { "post.schedule": true, "account.connect": true, "ai.use": true, "persona.edit": true },
    });
    return workspace;
  });
}

export async function updateWorkspace(
  repo: Repository,
  userId: string,
  workspaceId: string,
  patch: {
    name?: string;
    language?: string;
    timezone?: string;
    defaultAccountId?: string | null;
    defaultAnalyticsPeriod?: string;
    defaultPage?: string | null;
    dmViewEnabled?: boolean;
    kind?: WorkspaceKind;
  },
) {
  return repo.transaction((data) => {
    const member = requireWriter(data, userId, workspaceId);
    if (member.role !== "owner" && member.role !== "admin") {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "소유자 또는 관리자만 설정을 바꿀 수 있습니다.");
    }
    const workspace = workspaceOrThrow(data, workspaceId);
    if (patch.timezone && !TIMEZONES.has(patch.timezone)) {
      throw new ApiError(422, "VALIDATION_ERROR", "알 수 없는 타임존입니다.");
    }
    if (patch.language && !/^[a-z]{2}(-[A-Za-z0-9]+)?$/.test(patch.language)) {
      throw new ApiError(422, "VALIDATION_ERROR", "언어 코드가 올바르지 않습니다.");
    }
    if (patch.defaultAccountId) {
      const account = data.socialAccounts.find((item) => item.id === patch.defaultAccountId && item.workspaceId === workspaceId);
      if (!account) throw new ApiError(422, "VALIDATION_ERROR", "기본 계정은 이 워크스페이스에 연결된 계정이어야 합니다.");
    }
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!name) throw new ApiError(422, "VALIDATION_ERROR", "이름이 비어 있습니다.");
      workspace.name = name;
    }
    if (patch.language) workspace.language = patch.language;
    if (patch.timezone) workspace.timezone = patch.timezone;
    if (patch.defaultAccountId !== undefined) workspace.defaultAccountId = patch.defaultAccountId;
    if (patch.defaultAnalyticsPeriod) workspace.defaultAnalyticsPeriod = patch.defaultAnalyticsPeriod;
    if (patch.defaultPage !== undefined) workspace.defaultPage = patch.defaultPage;
    if (patch.dmViewEnabled !== undefined) workspace.dmViewEnabled = patch.dmViewEnabled;
    if (patch.kind) workspace.kind = patch.kind;
    workspace.updatedAt = iso();
    return workspace;
  });
}

export async function deleteWorkspace(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    const member = requireMembership(data, userId, workspaceId);
    if (member.role !== "owner") throw new ApiError(403, "INSUFFICIENT_PERMISSION", "워크스페이스 소유자만 삭제할 수 있습니다.");
    const workspace = workspaceOrThrow(data, workspaceId);
    const alive = data.workspaces.filter((item) => item.organizationId === workspace.organizationId && !item.deletedAt);
    if (alive.length <= 1) throw new ApiError(422, "VALIDATION_ERROR", "마지막 워크스페이스는 삭제할 수 없습니다.");
    workspace.deletedAt = iso();
    workspace.updatedAt = iso();
    return { deleted: true };
  });
}

export async function listGroups(repo: Repository, userId: string, workspaceId: string) {
  return repo.transaction((data) => {
    requireMembership(data, userId, workspaceId);
    return data.accountGroups.filter((group) => group.workspaceId === workspaceId);
  });
}

export async function createGroup(repo: Repository, userId: string, workspaceId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new ApiError(422, "VALIDATION_ERROR", "그룹 이름이 필요합니다.");
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    if (data.accountGroups.some((group) => group.workspaceId === workspaceId && group.name === trimmed)) {
      throw new ApiError(409, "CONFLICT", "같은 이름의 계정 그룹이 있습니다.");
    }
    const group = { id: uid(), workspaceId, name: trimmed, createdAt: iso(), updatedAt: iso() };
    data.accountGroups.push(group);
    return group;
  });
}

export async function deleteGroup(repo: Repository, userId: string, workspaceId: string, groupId: string) {
  return repo.transaction((data) => {
    requireWriter(data, userId, workspaceId);
    const group = data.accountGroups.find((item) => item.id === groupId && item.workspaceId === workspaceId);
    if (!group) throw new ApiError(404, "NOT_FOUND", "계정 그룹을 찾을 수 없습니다.");
    data.accountGroups = data.accountGroups.filter((item) => item.id !== groupId);
    for (const account of data.socialAccounts) {
      if (account.accountGroupId === groupId) account.accountGroupId = null;
    }
    return { deleted: true };
  });
}
