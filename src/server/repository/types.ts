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
  learnedEdits?: string[];
  learnedLikes?: string[];
  wordingSuggestions?: { from: string; to: string }[];
  affiliateMode?: "standard" | "ad" | "tag";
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
  recurringSeriesId?: string | null;
  occurrenceIndex?: number | null;
  firstCommentStatus?: "planned" | "posted" | "failed" | "skipped" | null;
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
  ideaId?: string | null;
  lengthMode?: "short" | "persona" | "full";
  requiredPhrases?: string[];
  productIds?: string[];
  ledgerIds?: string[];
  claimCheck?: { issues: { kind: string; message: string; start: number; end: number }[] } | null;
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

export type IdeaOrigin = "auto_search" | "manual_search" | "ai_create" | "file" | "share" | "idea_feed" | "pipeline" | "remake_suggestion";
export type IdeaSourceType =
  | "rss"
  | "atom"
  | "youtube"
  | "instagram"
  | "x"
  | "threads"
  | "tiktok"
  | "facebook_page"
  | "linkedin_company"
  | "reddit"
  | "telegram"
  | "github"
  | "google_keyword";

export interface IdeaSourceRecord {
  id: string;
  workspaceId: string;
  sourceType: IdeaSourceType;
  url: string;
  title: string;
  isCompetitor: boolean;
  lastFetchedAt: string | null;
  fetchStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IdeaItemRecord {
  id: string;
  sourceId: string;
  workspaceId: string;
  externalId: string;
  title: string;
  body: string;
  url: string;
  media: unknown[];
  publishedAt: string | null;
  metrics: Record<string, unknown>;
  createdAt: string;
}

export interface IdeaRecord {
  id: string;
  workspaceId: string;
  origin: IdeaOrigin;
  inputType: "link" | "text" | "prompt" | "search" | "file" | null;
  inputRef: Record<string, unknown>;
  title: string;
  summary: string;
  angle: string;
  status: "new" | "used" | "discarded";
  draftId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrandRuleRecord {
  id: string;
  workspaceId: string;
  accountGroupId: string | null;
  properNouns: { from: string; to: string }[];
  forbiddenWords: string[];
  requiredPhrases: { text: string; placement: "any" | "start" | "end" | "each_post" | "cover" | "closing" | "all_slides" | "caption" }[];
  claimPatterns: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductRecord {
  id: string;
  workspaceId: string;
  name: string;
  price: string;
  purchaseUrl: string;
  ingredients: string;
  allowedClaims: string[];
  purchaseLinkPosition: "first_comment" | "body";
  createdAt: string;
  updatedAt: string;
}

export interface LocalizationRecord {
  id: string;
  workspaceId: string;
  accountGroupId: string | null;
  language: string;
  country: string | null;
  toneGuideline: string;
  closingCta: string;
  requiredPhrases: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PostSegmentRecord {
  postId: string;
  position: number;
  body: string;
  mediaIds: string[];
  platformPostId: string | null;
  status: PostStatus;
}

export interface PostingSlotRecord {
  id: string;
  socialAccountId: string;
  weekday: number;
  localTime: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringSeriesRecord {
  id: string;
  workspaceId: string;
  kind: "recurring" | "event_reminder";
  socialAccountId: string;
  body: string;
  intervalUnit: "day" | "week" | "month" | null;
  intervalN: number | null;
  weekdays: number[];
  eventAt: string | null;
  reminderOffsets: string[];
  endMode: "count" | "date" | null;
  endCount: number | null;
  endDate: string | null;
  status: "active" | "canceled";
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutoRepostRecord {
  id: string;
  postId: string;
  delayMinutes: number;
  runAt: string;
  status: "planned" | "reposted" | "skipped" | "failed" | "canceled";
  platformRepostId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BulkImportRecord {
  id: string;
  workspaceId: string;
  uploadedBy: string | null;
  totalRows: number;
  validRows: number;
  failedRows: number;
  rowErrors: { row: number; field: string; message: string }[];
  status: string;
  createdAt: string;
}

export interface CarouselRecord {
  id: string;
  workspaceId: string;
  source: Record<string, unknown>;
  designMode: "ai" | "template" | "free" | "blank";
  templateId: string | null;
  ratio: "1:1" | "3:4" | "4:5" | "9:16" | "16:9";
  structure: string;
  language: string;
  status: "generating" | "ready" | "failed";
  creditsCharged: number;
  ledgerIds: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CarouselSlideRecord {
  id: string;
  carouselId: string;
  position: number;
  canvas: {
    background: string;
    elements: { id: string; type: "text" | "shape" | "image"; text: string; x: number; y: number; w: number; h: number; rotation: number; fill: string }[];
  };
}

export interface VideoRecord {
  id: string;
  workspaceId: string;
  kind: "reels" | "clip" | "ai_video" | "stitch" | "external";
  source: Record<string, unknown>;
  reelType: string;
  language: string;
  script: string;
  scenes: { id: string; text: string; narration: string; durationSec: number }[];
  timeline: { tracks: { id: string; kind: "media" | "sfx" | "voice" | "text"; label: string; startSec: number; durationSec: number; text?: string }[] };
  captionStyle: Record<string, unknown>;
  outputRatio: string;
  durationSec: number;
  status: string;
  parentVideoId: string | null;
  contentHash: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VideoRenderRecord {
  id: string;
  videoId: string;
  variant: string;
  contentHash: string;
  storageKey: string;
  bytes: number;
  width: number;
  height: number;
  status: "queued" | "ready" | "failed";
  creditsCharged: number;
  ledgerIds: string[];
  createdAt: string;
}

export interface LongVideoRecord {
  id: string;
  workspaceId: string;
  sourceUrl: string | null;
  fileName: string;
  durationSec: number;
  bytes: number;
  analysisStatus: "ready" | "rejected" | "failed";
  creditsCharged: number;
  ledgerIds: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VideoClipRecord {
  id: string;
  longVideoId: string;
  startSec: number;
  endSec: number;
  score: number;
  reason: string;
  layout: string;
  purpose: string;
  videoId: string | null;
}

export interface NotificationRecord {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  userId: string | null;
  kind: "publish_failed" | "publish_unknown" | "account_disconnected" | "approval_turn" | "ops_alert";
  channel: "log" | "smtp" | "web_push" | "kakao";
  to: string[];
  subject: string;
  body: string;
  delivery?: "mock" | "smtp" | "live";
  createdAt: string;
}

export interface SubscriptionRecord {
  organizationId: string;
  planCode: string;
  status: "trialing" | "active" | "past_due" | "canceled" | "expired";
  billingCycle?: "monthly" | "annual";
  accountQuantity?: number;
  creditQuantity?: number;
  addons?: Record<string, number>;
  trialEndsAt: string | null;
  currentPeriodEnd?: string | null;
  pendingDowngrade?: { planCode: string; addons?: Record<string, number>; accountQuantity?: number } | null;
  paymentProvider?: "domestic" | "international" | "mock" | null;
  providerSubscriptionId?: string | null;
  canceledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type StageMode = "auto" | "approval" | "paused";
export type PipelineStageName = "collect" | "select" | "produce" | "schedule" | "evaluate";

export interface BillingEventRecord {
  id: string;
  organizationId: string | null;
  provider: string;
  eventId: string;
  type: string;
  payloadHash: string;
  status: "processed" | "ignored";
  createdAt: string;
}

export interface WorkspaceInviteRecord {
  id: string;
  workspaceId: string;
  email: string;
  role: WsRole;
  permissions: Record<string, boolean>;
  emailLanguage: string;
  tokenHash: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ConnectLinkRecord {
  id: string;
  workspaceId: string;
  kind: "client" | "ai";
  platforms: string[];
  dmVisibility: "workspace" | "connector_only" | "hidden";
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ApprovalPolicyRecord {
  workspaceId: string;
  flow: "off" | "approve_only" | "review_then_approve";
  reviewers: string[];
  approvers: string[];
  targets: ("post" | "carousel" | "video")[];
}

export interface ApprovalRequestRecord {
  id: string;
  workspaceId: string;
  targetType: "post" | "carousel" | "video" | "pipeline_stage";
  targetId: string;
  language: string | null;
  state: "pending_review" | "pending_approval" | "approved" | "changes_requested" | "on_hold" | "expired";
  submittedVersion: number;
  contentHash: string;
  dueAt: string | null;
  requestedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalDecisionRecord {
  id: string;
  requestId: string;
  actorId: string | null;
  viaClientLink: boolean;
  decision: "review_done" | "approve" | "hold" | "request_changes";
  reason: string | null;
  snapshot: Record<string, unknown>;
  createdAt: string;
}

export interface ClientReviewLinkRecord {
  id: string;
  requestId: string;
  tokenHash: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface PipelineRecord {
  id: string;
  organizationId: string;
  workspaceId: string;
  socialAccountId: string | null;
  name: string;
  collectMode: StageMode;
  selectMode: StageMode;
  produceMode: StageMode;
  scheduleMode: StageMode;
  evaluateMode: StageMode;
  outputFormat: "post" | "carousel" | "reels" | null;
  selectionCriteria: string;
  collectIntervalHours: number;
  weeklyDraftCap: number;
  isPaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineRunRecord {
  id: string;
  pipelineId: string;
  stage: PipelineStageName;
  state: "running" | "waiting_approval" | "done" | "rejected" | "failed" | "paused";
  payload: Record<string, unknown>;
  score: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CommentRecord {
  id: string;
  socialAccountId: string;
  postPlatformId: string | null;
  platformCommentId: string;
  kind: "comment" | "mention";
  authorHandle: string;
  text: string;
  postedAt: string;
  isReplied: boolean;
  isResolved: boolean;
  isHidden: boolean;
  parentCommentId: string | null;
}

export interface ConversationRecord {
  id: string;
  socialAccountId: string;
  platformThreadId: string;
  participantHandle: string;
  lastInboundAt: string | null;
  isCompleted: boolean;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  platformMessageId: string;
  direction: "inbound" | "outbound";
  text: string;
  sentAt: string;
}

export interface SavedReplyRecord {
  id: string;
  workspaceId: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface CommentAutomationRecord {
  id: string;
  workspaceId: string;
  socialAccountId: string;
  triggerType: "comment" | "dm";
  keywordMode: "any" | "keywords";
  keywords: string[];
  actions: { type: "dm" | "public_reply" | "hide" | "email_resource" | "lead"; text?: string }[];
  enabled: boolean;
  createdAt: string;
}

export interface AutomationRunRecord {
  id: string;
  automationId: string;
  triggerPlatformId: string;
  state: "done" | "skipped";
  result: Record<string, unknown>;
  createdAt: string;
}

export interface UgcItemRecord {
  id: string;
  socialAccountId: string;
  platformPostId: string;
  permissionState: "not_requested" | "requested" | "approved" | "denied" | "expired";
  evidence: Record<string, unknown>;
  createdAt: string;
}

export interface LeadRecord {
  id: string;
  workspaceId: string;
  automationId: string;
  email: string;
  sourceId: string;
  createdAt: string;
}

export interface InboxRefreshRecord {
  socialAccountId: string;
  refreshedAt: string;
}

export interface AnalyticsDailyRecord {
  socialAccountId: string;
  day: string;
  followers: number;
  followersGained: number;
  impressions: number;
  reach: number;
  engagements: number;
}

export interface PostMetricRecord {
  postId: string;
  socialAccountId: string;
  capturedAt: string;
  views: number;
  likes: number;
  comments: number;
  reposts: number;
  quotes: number;
  shares: number;
  saves: number;
  watchTimeSec: number;
  avgRetention: number;
}

export interface ClientReportRecord {
  id: string;
  workspaceId: string;
  periodStart: string;
  periodEnd: string;
  logoText: string;
  aiSummary: string;
  pdfBase64: string;
  shareTokenHash: string;
  schedule: "monthly" | "once";
  createdAt: string;
}

export interface CompetitorRecord {
  id: string;
  workspaceId: string;
  platform: "threads" | "instagram" | "tiktok";
  handle: string;
  profile: Record<string, unknown>;
  tags: string[];
  lastRefreshedAt: string | null;
  createdAt: string;
}

export interface CompetitorPostRecord {
  id: string;
  competitorId: string;
  platformPostId: string;
  text: string;
  metrics: Record<string, number>;
  isSponsored: boolean;
  postedAt: string;
}

export interface RankTargetRecord {
  id: string;
  workspaceId: string;
  keyword: string;
  targetUrl: string;
  channel: "blog" | "cafe" | "clip" | "kin" | "place" | "shopping";
  checkHourKst: 3 | 8 | 12 | 16 | 20;
  createdAt: string;
}

export interface RankRecordEntry {
  targetId: string;
  checkedAt: string;
  rank: number | null;
  adRank: number | null;
  onFirstPage: boolean;
  captureKey: string;
}

export interface LinkPageRecord {
  id: string;
  workspaceId: string;
  slug: string;
  title: string;
  design: Record<string, unknown>;
  pixels: Record<string, string>;
  passwordHash: string | null;
  hideBadge: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LinkBlockRecord {
  id: string;
  linkPageId: string;
  blockType: string;
  position: number;
  content: Record<string, unknown>;
}

export interface LinkEventRecord {
  id: string;
  linkPageId: string;
  blockId: string | null;
  eventType: "view" | "click" | "contact" | "inquiry";
  referrerHost: string | null;
  visitorHash: string;
  occurredAt: string;
}

export interface ApiKeyRecord {
  id: string;
  workspaceId: string;
  ownerUserId: string;
  name: string;
  prefix: string;
  keyHash: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ApiUsageRecord {
  organizationId: string;
  month: string;
  calls: number;
}

export interface ApiRateBucketRecord {
  key: string;
  windowStart: string;
  count: number;
}

export interface IdempotencyRecord {
  id: string;
  workspaceId: string;
  requestId: string;
  payloadHash: string;
  response: unknown;
  createdAt: string;
}

export interface OAuthAccessTokenRecord {
  id: string;
  apiKeyId: string;
  tokenHash: string;
  scope: string;
  expiresAt: string;
  createdAt: string;
}

export interface SnsWebhookEventRecord {
  id: string;
  provider: string;
  eventId: string;
  createdAt: string;
}

export interface NotificationPreferenceRecord {
  userId: string;
  email: boolean;
  webPush: boolean;
  kakao: boolean;
}

export interface OpsEventRecord {
  id: string;
  level: "info" | "error";
  kind: string;
  message: string;
  traceId: string;
  meta: Record<string, unknown>;
  createdAt: string;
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
  ideaSources: IdeaSourceRecord[];
  ideaItems: IdeaItemRecord[];
  ideas: IdeaRecord[];
  brandRules: BrandRuleRecord[];
  products: ProductRecord[];
  localizations: LocalizationRecord[];
  postSegments: PostSegmentRecord[];
  postingSlots: PostingSlotRecord[];
  recurringSeries: RecurringSeriesRecord[];
  autoReposts: AutoRepostRecord[];
  bulkImports: BulkImportRecord[];
  carousels: CarouselRecord[];
  carouselSlides: CarouselSlideRecord[];
  videos: VideoRecord[];
  videoRenders: VideoRenderRecord[];
  longVideos: LongVideoRecord[];
  videoClips: VideoClipRecord[];
  notifications: NotificationRecord[];
  billingEvents: BillingEventRecord[];
  workspaceInvites: WorkspaceInviteRecord[];
  connectLinks: ConnectLinkRecord[];
  approvalPolicies: ApprovalPolicyRecord[];
  approvalRequests: ApprovalRequestRecord[];
  approvalDecisions: ApprovalDecisionRecord[];
  clientReviewLinks: ClientReviewLinkRecord[];
  pipelines: PipelineRecord[];
  pipelineRuns: PipelineRunRecord[];
  comments: CommentRecord[];
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  savedReplies: SavedReplyRecord[];
  commentAutomations: CommentAutomationRecord[];
  automationRuns: AutomationRunRecord[];
  ugcItems: UgcItemRecord[];
  leads: LeadRecord[];
  inboxRefreshes: InboxRefreshRecord[];
  analyticsDaily: AnalyticsDailyRecord[];
  postMetrics: PostMetricRecord[];
  clientReports: ClientReportRecord[];
  competitors: CompetitorRecord[];
  competitorPosts: CompetitorPostRecord[];
  rankTargets: RankTargetRecord[];
  rankRecords: RankRecordEntry[];
  linkPages: LinkPageRecord[];
  linkBlocks: LinkBlockRecord[];
  linkEvents: LinkEventRecord[];
  apiKeys: ApiKeyRecord[];
  apiUsage: ApiUsageRecord[];
  apiRateBuckets: ApiRateBucketRecord[];
  idempotencyKeys: IdempotencyRecord[];
  oauthAccessTokens: OAuthAccessTokenRecord[];
  snsWebhookEvents: SnsWebhookEventRecord[];
  notificationPreferences: NotificationPreferenceRecord[];
  opsEvents: OpsEventRecord[];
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
    ideaSources: [],
    ideaItems: [],
    ideas: [],
    brandRules: [],
    products: [],
    localizations: [],
    postSegments: [],
    postingSlots: [],
    recurringSeries: [],
    autoReposts: [],
    bulkImports: [],
    carousels: [],
    carouselSlides: [],
    videos: [],
    videoRenders: [],
    longVideos: [],
    videoClips: [],
    notifications: [],
    billingEvents: [],
    workspaceInvites: [],
    connectLinks: [],
    approvalPolicies: [],
    approvalRequests: [],
    approvalDecisions: [],
    clientReviewLinks: [],
    pipelines: [],
    pipelineRuns: [],
    comments: [],
    conversations: [],
    messages: [],
    savedReplies: [],
    commentAutomations: [],
    automationRuns: [],
    ugcItems: [],
    leads: [],
    inboxRefreshes: [],
    analyticsDaily: [],
    postMetrics: [],
    clientReports: [],
    competitors: [],
    competitorPosts: [],
    rankTargets: [],
    rankRecords: [],
    linkPages: [],
    linkBlocks: [],
    linkEvents: [],
    apiKeys: [],
    apiUsage: [],
    apiRateBuckets: [],
    idempotencyKeys: [],
    oauthAccessTokens: [],
    snsWebhookEvents: [],
    notificationPreferences: [],
    opsEvents: [],
  };
}
