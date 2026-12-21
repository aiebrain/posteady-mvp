import { uid } from "@/lib/ids";
import { emailChannel } from "@/lib/phase2/rules";
import type { AppData, NotificationRecord } from "@/server/repository/types";

export function recipientEmails(data: AppData, workspaceId: string, authorId: string | null): string[] {
  const workspace = data.workspaces.find((item) => item.id === workspaceId);
  const ids = new Set<string>();
  if (authorId) ids.add(authorId);
  if (workspace) {
    const owner = data.organizationMembers.find((member) => member.organizationId === workspace.organizationId && member.orgRole === "owner");
    if (owner) ids.add(owner.userId);
    for (const member of data.workspaceMembers) {
      if (member.workspaceId === workspaceId && (member.role === "owner" || member.role === "admin")) ids.add(member.userId);
    }
  }
  return [...ids]
    .map((id) => data.users.find((user) => user.id === id)?.email)
    .filter((email): email is string => Boolean(email));
}

export function recordPublishNotice(
  data: AppData,
  input: {
    workspaceId: string;
    authorId: string | null;
    kind: NotificationRecord["kind"];
    subject: string;
    body: string;
    now?: Date;
  },
): NotificationRecord {
  const workspace = data.workspaces.find((item) => item.id === input.workspaceId);
  const channel = emailChannel();
  const notice: NotificationRecord = {
    id: uid(),
    organizationId: workspace?.organizationId ?? "",
    workspaceId: input.workspaceId,
    userId: input.authorId,
    kind: input.kind,
    channel,
    to: recipientEmails(data, input.workspaceId, input.authorId),
    subject: input.subject,
    body: input.body,
    createdAt: (input.now ?? new Date()).toISOString(),
  };
  data.notifications.push(notice);
  if (channel === "log") {
    console.info(`[mail:log] ${notice.subject} → ${notice.to.join(", ") || "수신자 없음"}`);
  }
  return notice;
}
