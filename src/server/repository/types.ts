import type { Platform } from "@/lib/platforms";
import type { PostStatus } from "@/lib/publish-state";

export type UsagePurpose = "create_and_publish" | "schedule_only" | "create_only";
export type WorkspaceKind = "client" | "brand" | "project";
export type OrgRole = "owner" | "member";
export type WsRole = "owner" | "admin" | "member" | "client";
export type AccountStatus = "connected" | "reconnect_required" | "disconnected";
export type UploadStatus = "pending" | "uploaded" | "confirmed" | "expired";
export type CreditKind = "monthly" | "purchased" | "trial" | "refund";
export type PersonaSlot = "A" | "B";
export type PersonaStatus = "analyzing" | "ready" | "failed" | "insufficient_sample";
export type AuthProvider = "email" | "google" | "apple";

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  providers: AuthProvider[];
  passwordHash: string | null;
  supabaseUserId: string | null;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  ownerUserId: string;
  purpose: UsagePurpose | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMemberRecord {
  organizationId: string;
  userId: string;
  orgRole: OrgRole;
}

export interface WorkspaceRecord {
  id: string;
  organizationId: string;
  name: string;
  kind: WorkspaceKind;
  language: string;
  timezone: string;
  defaultAccountId: string | null;
  defaultAnalyticsPeriod: string;
  defaultPage: string | null;
  dmViewEnabled: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMemberRecord {
  workspaceId: string;
  userId: string;
  role: WsRole;
  permissions: Record<string, boolean>;
}

export interface AccountGroupRecord {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface SocialAccountRecord {
  id: string;
  workspaceId: string;
  accountGroupId: string | null;
  platform: Platform;
  platformAccountId: string;
  accountType: string | null;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  country: string | null;
  status: AccountStatus;
  connectedBy: string | null;
  connectedVia: "app" | "client_link" | "ai_link";
  dmVisibility: "workspace" | "connector_only" | "hidden";
  igStoryCrosspostDefault: boolean;
  samplePostCount: number;
  scopes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SocialTokenRecord {
  socialAccountId: string;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  keyVersion: number;
  expiresAt: string | null;
}

export interface OAuthStateRecord {
  id: string;
  workspaceId: string;
  userId: string;
  platform: Platform;
  codeVerifier: string;
  redirectUri: string;
  expiresAt: string;
  createdAt: string;
}

export interface PersonaRecord {
  id: string;
  workspaceId: string;
  socialAccountId: string | null;
  slot: PersonaSlot;
  name: string;
  sourceMethod: "own" | "brand_description" | "other_account" | "post_links" | "copy";
  concept: string;
  targetAudience: string;
  hookStyle: string;
  sentenceStyle: string;
  ctaPattern: string;
  coreTopics: string[];
  extraInstructions: string;
  sampleCount: number;
  status: PersonaStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PostGroupRecord {
  id: string;
  workspaceId: string;
  authorId: string | null;
  commonContent: { text: string; mediaIds: string[] };
  createdFrom: "composer" | "draft" | "api";
  createdAt: string;
  updatedAt: string;
}

export interface PostRecord {
  id: string;
  workspaceId: string;
  postGroupId: string | null;
  socialAccountId: string;
  authorId: string | null;
  body: string;
  mediaIds: string[];
  postType: string;
  platformOptions: Record<string, unknown>;
  title: string | null;
  firstComment: string | null;
  status: PostStatus;
  scheduledAt: string | null;
  scheduleTimezone: string | null;
  publishedAt: string | null;
  platformPostId: string | null;
  platformPostUrl: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  isTemplate: boolean;
  attempt: number;
  creditLedgerIds: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublishJobRecord {
  id: string;
  postId: string;
  attempt: number;
  status: "queued" | "scheduled" | "processing" | "published" | "sent_to_inbox" | "failed" | "canceled" | "unknown";
  runAfter: string;
  lockedAt: string | null;
  lockedBy: string | null;
  platformContainerId: string | null;
  lastError: { code?: string; message: string } | null;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaFolderRecord {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAssetRecord {
  id: string;
  workspaceId: string;
  folderId: string | null;
  storageKey: string;
  fileName: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  origin: "upload" | "generated" | "share";
  uploadStatus: UploadStatus;
  uploadUrlExpiresAt: string | null;
  tags: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DraftRecord {
  id: string;
  workspaceId: string;
  personaId: string | null;
  boardStage: "idea" | "draft" | "scheduled" | "published";
  sourceType: "link" | "text" | "file";
  sourceLabel: string;
  instructions: string;
  version: number;
  creditsCharged: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DraftVariantRecord {
  id: string;
  draftId: string;
  platform: Platform | null;
  language: string;
  body: string;
}

export interface CreditGrantRecord {
  id: string;
  organizationId: string;
  kind: CreditKind;
  amount: number;
  remaining: number;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreditLedgerRecord {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  userId: string | null;
  action: string;
  delta: number;
  grantId: string | null;
  refType: string | null;
  refId: string | null;
  status: "charged" | "refunded";
  createdAt: string;
}

export interface SubscriptionRecord {
  organizationId: string;
  planCode: string;
  status: "trialing" | "active" | "past_due" | "canceled" | "expired";
  trialEndsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppData {
  users: UserRecord[];
  sessions: SessionRecord[];
  organizations: OrganizationRecord[];
  organizationMembers: OrganizationMemberRecord[];
  workspaces: WorkspaceRecord[];
  workspaceMembers: WorkspaceMemberRecord[];
  accountGroups: AccountGroupRecord[];
  socialAccounts: SocialAccountRecord[];
  socialTokens: SocialTokenRecord[];
  oauthStates: OAuthStateRecord[];
  personas: PersonaRecord[];
  postGroups: PostGroupRecord[];
  posts: PostRecord[];
  publishJobs: PublishJobRecord[];
  mediaFolders: MediaFolderRecord[];
  mediaAssets: MediaAssetRecord[];
  drafts: DraftRecord[];
  draftVariants: DraftVariantRecord[];
  creditGrants: CreditGrantRecord[];
  creditLedger: CreditLedgerRecord[];
  subscriptions: SubscriptionRecord[];
}

export function emptyData(): AppData {
  return {
    users: [],
    sessions: [],
    organizations: [],
    organizationMembers: [],
    workspaces: [],
    workspaceMembers: [],
    accountGroups: [],
    socialAccounts: [],
    socialTokens: [],
    oauthStates: [],
    personas: [],
    postGroups: [],
    posts: [],
    publishJobs: [],
    mediaFolders: [],
    mediaAssets: [],
    drafts: [],
    draftVariants: [],
    creditGrants: [],
    creditLedger: [],
    subscriptions: [],
  };
}
