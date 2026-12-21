import { ApiError } from "@/lib/errors";
import { uid } from "@/lib/ids";
import { sha256 } from "@/lib/phase3/rules";
import { isOpenSignupEnabled, signupPermitted } from "@/lib/signup-policy";
import type { Repository } from "@/server/repository";
import type { AppData, AuthProvider, OrganizationRecord, SessionRecord, UsagePurpose, UserRecord, WorkspaceInviteRecord, WorkspaceRecord } from "@/server/repository/types";
import { hashPassword, verifyPassword } from "@/server/domain/passwords";

const SESSION_MS = 1000 * 60 * 60 * 24 * 30;
export const TRIAL_CREDITS = 1500;
const TRIAL_DAYS = 7;

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  providers: AuthProvider[];
}

export function publicUser(user: UserRecord): PublicUser {
  return { id: user.id, email: user.email, name: user.name, providers: user.providers };
}

function iso(date = new Date()): string {
  return date.toISOString();
}

export function createTenant(data: AppData, user: UserRecord, now = new Date()): { organization: OrganizationRecord; workspace: WorkspaceRecord } {
  if (data.organizationMembers.some((member) => member.userId === user.id)) {
    throw new ApiError(409, "CONFLICT", "한 사용자는 하나의 조직에만 속할 수 있습니다.");
  }
  const trialEnds = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
  const organization: OrganizationRecord = {
    id: uid(),
    name: `${user.name}의 조직`,
    ownerUserId: user.id,
    purpose: null,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
  const workspace: WorkspaceRecord = {
    id: uid(),
    organizationId: organization.id,
    name: "첫 워크스페이스",
    kind: "brand",
    language: "ko",
    timezone: "Asia/Seoul",
    defaultAccountId: null,
    defaultAnalyticsPeriod: "30d",
    defaultPage: "dashboard",
    dmViewEnabled: true,
    deletedAt: null,
    createdAt: iso(now),
    updatedAt: iso(now),
  };
  data.organizations.push(organization);
  data.organizationMembers.push({ organizationId: organization.id, userId: user.id, orgRole: "owner" });
  data.workspaces.push(workspace);
  data.workspaceMembers.push({
    workspaceId: workspace.id,
    userId: user.id,
    role: "owner",
    permissions: {
      "post.schedule": true,
      "account.connect": true,
      "ai.use": true,
      "persona.edit": true,
    },
  });
  data.subscriptions.push({
    organizationId: organization.id,
    planCode: "creator",
    status: "trialing",
    trialEndsAt: iso(trialEnds),
    createdAt: iso(now),
    updatedAt: iso(now),
  });
  data.creditGrants.push({
    id: uid(),
    organizationId: organization.id,
    kind: "monthly",
    amount: TRIAL_CREDITS,
    remaining: TRIAL_CREDITS,
    expiresAt: iso(trialEnds),
    createdAt: iso(now),
    updatedAt: iso(now),
  });
  return { organization, workspace };
}

function issueSession(data: AppData, userId: string, now = new Date()): SessionRecord {
  const session: SessionRecord = {
    id: uid(),
    userId,
    expiresAt: iso(new Date(now.getTime() + SESSION_MS)),
    createdAt: iso(now),
  };
  data.sessions.push(session);
  return session;
}

function activeWorkspace(data: AppData, userId: string): WorkspaceRecord {
  const workspace = data.workspaces.find((item) => !item.deletedAt && data.workspaceMembers.some((member) => member.workspaceId === item.id && member.userId === userId));
  if (!workspace) throw new ApiError(500, "INTERNAL", "워크스페이스가 없습니다.");
  return workspace;
}

const AUTH_PROVIDERS: readonly AuthProvider[] = ["email", "google", "apple"];

function assertAuthProvider(value: string): AuthProvider {
  if (!AUTH_PROVIDERS.includes(value as AuthProvider)) {
    throw new ApiError(422, "VALIDATION_ERROR", "지원하지 않는 로그인 방식입니다.");
  }
  return value as AuthProvider;
}

const SIGNUP_DENIED = "허용되지 않은 이메일로는 가입할 수 없습니다. 초대 토큰, 가입 코드, 또는 허용된 이메일이 필요합니다.";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function assertEmailShape(email: string): void {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(422, "VALIDATION_ERROR", "이메일 형식이 올바르지 않습니다.");
  }
}

function inviteStillOpen(invite: WorkspaceInviteRecord, now: Date): boolean {
  return !invite.acceptedAt && !invite.revokedAt && new Date(invite.expiresAt).getTime() > now.getTime();
}

function pendingInvitesFor(data: AppData, email: string, now: Date): WorkspaceInviteRecord[] {
  return data.workspaceInvites.filter((invite) => invite.email === email && inviteStillOpen(invite, now));
}

function inviteForToken(data: AppData, token: string | undefined, now: Date): WorkspaceInviteRecord | undefined {
  if (!token?.trim()) return undefined;
  const tokenHash = sha256(token.trim());
  return data.workspaceInvites.find((invite) => invite.tokenHash === tokenHash && inviteStillOpen(invite, now));
}

function denySignup(): never {
  throw new ApiError(403, "SIGNUP_RESTRICTED", SIGNUP_DENIED);
}

function registrationFacts(data: AppData, email: string, signupCode: string | undefined, now: Date) {
  const pending = pendingInvitesFor(data, email, now);
  const tokenInvite = inviteForToken(data, signupCode, now);
  return {
    pending,
    tokenInvite: tokenInvite && tokenInvite.email === email ? tokenInvite : undefined,
    inviteTokenMatches: Boolean(tokenInvite && tokenInvite.email === email),
    pendingInviteForEmail: pending.length > 0,
  };
}

function attachInvite(data: AppData, user: UserRecord, invite: WorkspaceInviteRecord, now: Date) {
  if (user.email !== invite.email) denySignup();
  const workspace = data.workspaces.find((item) => item.id === invite.workspaceId && !item.deletedAt);
  if (!workspace) throw new ApiError(404, "NOT_FOUND", "초대한 워크스페이스를 찾을 수 없습니다.");
  if (!data.organizationMembers.some((item) => item.userId === user.id)) {
    data.organizationMembers.push({ organizationId: workspace.organizationId, userId: user.id, orgRole: "member" });
  }
  if (!data.workspaceMembers.some((item) => item.workspaceId === workspace.id && item.userId === user.id)) {
    data.workspaceMembers.push({
      workspaceId: workspace.id,
      userId: user.id,
      role: invite.role,
      permissions: invite.permissions,
    });
  }
  invite.acceptedAt = iso(now);
}

function assertRegistration(
  data: AppData,
  input: { email: string; signupCode?: string; emailVerified: boolean },
  now: Date,
) {
  const facts = registrationFacts(data, input.email, input.signupCode, now);
  if (
    !signupPermitted({
      email: input.email,
      signupCode: input.signupCode,
      emailVerified: input.emailVerified,
      inviteTokenMatches: facts.inviteTokenMatches,
      pendingInviteForEmail: facts.pendingInviteForEmail,
    })
  ) {
    denySignup();
  }
  return facts;
}

/** Read-only gate used before an external auth provider creates a user. */
export async function assertSignupPermitted(
  repo: Repository,
  input: { email: string; signupCode?: string; emailVerified?: boolean },
) {
  const email = normalizeEmail(input.email);
  assertEmailShape(email);
  return repo.transaction((data) => {
    assertRegistration(data, { email, signupCode: input.signupCode, emailVerified: input.emailVerified === true }, new Date());
    return { email };
  });
}

export async function loginOrSignup(
  repo: Repository,
  input: { provider: AuthProvider; email: string; password?: string; name?: string; signupCode?: string },
) {
  return repo.transaction((data) => {
    const now = new Date();
    const provider = assertAuthProvider(input.provider);
    const email = normalizeEmail(input.email);
    assertEmailShape(email);
    let user = data.users.find((item) => item.email === email);
    let created = false;
    if (!user) {
      const facts = assertRegistration(data, { email, signupCode: input.signupCode, emailVerified: false }, now);
      if (!isOpenSignupEnabled() && facts.pendingInviteForEmail && !facts.tokenInvite) {
        throw new ApiError(403, "SIGNUP_RESTRICTED", "이 이메일에는 초대가 있습니다. 초대 토큰으로 가입해 주세요.");
      }
      if (!input.password || input.password.length < 8) {
        throw new ApiError(422, "VALIDATION_ERROR", "비밀번호는 8자 이상이어야 합니다.");
      }
      user = {
        id: uid(),
        email,
        name: input.name?.trim() || email.split("@")[0] || "사용자",
        providers: [provider],
        passwordHash: hashPassword(input.password),
        supabaseUserId: null,
        createdAt: iso(now),
      };
      data.users.push(user);
      if (facts.tokenInvite) attachInvite(data, user, facts.tokenInvite, now);
      else createTenant(data, user);
      created = true;
    } else if (!user.passwordHash || !input.password || !verifyPassword(input.password, user.passwordHash)) {
      throw new ApiError(401, "UNAUTHENTICATED", "이메일 또는 비밀번호가 올바르지 않습니다.");
    } else if (!user.providers.includes(provider)) {
      user.providers.push(provider);
    }

    const session = issueSession(data, user.id);
    const member = data.organizationMembers.find((item) => item.userId === user.id);
    const organization = data.organizations.find((item) => item.id === member?.organizationId);
    if (!organization) throw new ApiError(500, "INTERNAL", "조직을 찾을 수 없습니다.");
    return {
      created,
      sessionId: session.id,
      user: publicUser(user),
      organization,
      workspace: activeWorkspace(data, user.id),
      needsOnboarding: organization.purpose === null,
    };
  });
}

export async function ensureExternalUser(
  repo: Repository,
  input: { supabaseUserId: string; email: string; name?: string; provider: AuthProvider; signupCode?: string },
) {
  return loginWithLinkedIdentity(repo, input);
}

function loginWithLinkedIdentity(
  repo: Repository,
  input: { supabaseUserId: string; email: string; name?: string; provider: AuthProvider; signupCode?: string },
) {
  return repo.transaction((data) => {
    const now = new Date();
    const email = normalizeEmail(input.email);
    assertEmailShape(email);
    let user =
      data.users.find((item) => item.supabaseUserId === input.supabaseUserId) ??
      data.users.find((item) => item.email === email);
    let created = false;
    if (!user) {
      const facts = assertRegistration(data, { email, signupCode: input.signupCode, emailVerified: true }, now);
      user = {
        id: uid(),
        email,
        name: input.name?.trim() || email.split("@")[0] || "사용자",
        providers: [input.provider],
        passwordHash: null,
        supabaseUserId: input.supabaseUserId,
        createdAt: iso(now),
      };
      data.users.push(user);
      const invite = facts.tokenInvite ?? facts.pending[0];
      if (invite) attachInvite(data, user, invite, now);
      else createTenant(data, user);
      created = true;
    } else {
      user.supabaseUserId = input.supabaseUserId;
      if (!user.providers.includes(input.provider)) user.providers.push(input.provider);
    }
    const session = issueSession(data, user.id);
    const member = data.organizationMembers.find((item) => item.userId === user.id);
    const organization = data.organizations.find((item) => item.id === member?.organizationId);
    if (!organization) throw new ApiError(500, "INTERNAL", "조직을 찾을 수 없습니다.");
    return {
      created,
      sessionId: session.id,
      user: publicUser(user),
      organization,
      workspace: activeWorkspace(data, user.id),
      needsOnboarding: organization.purpose === null,
    };
  });
}

export async function completeOnboarding(
  repo: Repository,
  userId: string,
  input: { organizationName: string; purpose: UsagePurpose },
) {
  const purposes: UsagePurpose[] = ["create_and_publish", "schedule_only", "create_only"];
  if (!purposes.includes(input.purpose)) {
    throw new ApiError(422, "VALIDATION_ERROR", "사용 목적을 선택해 주세요.");
  }
  const name = input.organizationName.trim();
  if (name.length < 1 || name.length > 80) {
    throw new ApiError(422, "VALIDATION_ERROR", "조직 이름은 1~80자여야 합니다.");
  }
  return repo.transaction((data) => {
    const member = data.organizationMembers.find((item) => item.userId === userId);
    const organization = data.organizations.find((item) => item.id === member?.organizationId);
    if (!organization || !member) throw new ApiError(404, "NOT_FOUND", "조직을 찾을 수 없습니다.");
    if (member.orgRole !== "owner") {
      throw new ApiError(403, "INSUFFICIENT_PERMISSION", "조직 소유자만 온보딩을 마칠 수 있습니다.");
    }
    organization.name = name;
    organization.purpose = input.purpose;
    organization.updatedAt = iso();
    return organization;
  });
}

export interface SessionContext {
  session: SessionRecord;
  user: PublicUser;
  organization: OrganizationRecord;
  workspaces: WorkspaceRecord[];
  workspace: WorkspaceRecord;
}

export function readSession(data: AppData, sessionId: string | undefined, workspaceId?: string | null, now = new Date()): SessionContext | null {
  if (!sessionId) return null;
  const session = data.sessions.find((item) => item.id === sessionId);
  if (!session || new Date(session.expiresAt).getTime() <= now.getTime()) return null;
  const user = data.users.find((item) => item.id === session.userId);
  if (!user) return null;
  const member = data.organizationMembers.find((item) => item.userId === user.id);
  const organization = data.organizations.find((item) => item.id === member?.organizationId);
  if (!organization) return null;
  const workspaces = data.workspaces.filter(
    (workspace) =>
      !workspace.deletedAt &&
      data.workspaceMembers.some((item) => item.workspaceId === workspace.id && item.userId === user.id),
  );
  if (workspaces.length === 0) return null;
  const workspace = workspaces.find((item) => item.id === workspaceId) ?? workspaces[0];
  return { session, user: publicUser(user), organization, workspaces, workspace };
}

export async function logout(repo: Repository, sessionId: string) {
  await repo.transaction((data) => {
    data.sessions = data.sessions.filter((session) => session.id !== sessionId);
  });
}
