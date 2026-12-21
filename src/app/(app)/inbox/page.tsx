import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { listComments, listConversations } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

export default async function InboxPage() {
  const ctx = await requireAppContext();
  let comments: Awaited<ReturnType<typeof listComments>> = [];
  let conversations: Awaited<ReturnType<typeof listConversations>> = [];
  let message = "";
  try {
    comments = await listComments(getRepository(), ctx.user.id, ctx.workspace.id);
    conversations = await listConversations(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "인박스를 불러오지 못했습니다.";
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">통합 인박스</h1>
        <p className="mt-2 text-sm text-[#6d675e]">댓글, 멘션, DM을 한곳에서 봅니다. Instagram·Facebook DM은 24시간 안에만 답장할 수 있고, 숨긴 DM은 목록에 나오지 않습니다.</p>
      </header>
      <div className="flex gap-2 text-sm">
        <span className="rounded-full bg-moss-700 px-3 py-1 text-white">전체</span>
        <span className="rounded-full bg-white px-3 py-1">댓글</span>
        <span className="rounded-full bg-white px-3 py-1">멘션</span>
        <span className="rounded-full bg-white px-3 py-1">DM</span>
        <span className="rounded-full bg-white px-3 py-1">미답변</span>
      </div>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="panel p-4">
          <h2 className="font-semibold">댓글 · 멘션</h2>
          {comments.length === 0 ? <p className="mt-3 text-sm text-[#6d675e]">수집된 댓글이 없습니다. 계정을 연결한 뒤 새로고침하면 데모 메시지가 들어옵니다.</p> : null}
          <ul className="mt-3 space-y-2">
            {comments.map((comment) => (
              <li key={comment.id} className="rounded-xl bg-[#f7f3ea] px-3 py-2 text-sm">
                <p className="font-medium">{comment.kind === "mention" ? "멘션" : "댓글"} · @{comment.authorHandle}</p>
                <p>{comment.text}</p>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel p-4">
          <h2 className="font-semibold">DM</h2>
          {conversations.length === 0 ? <p className="mt-3 text-sm text-[#6d675e]">볼 수 있는 대화가 없습니다.</p> : null}
          <ul className="mt-3 space-y-2">
            {conversations.map((conversation) => (
              <li key={conversation.id} className="rounded-xl bg-[#f7f3ea] px-3 py-2 text-sm">
                @{conversation.participantHandle}
                <p className="text-[#6d675e]">마지막 수신 {conversation.lastInboundAt ?? "없음"}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
