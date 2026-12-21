import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { listApprovals } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

const STATE_LABEL: Record<string, string> = {
  pending_review: "검토 대기",
  pending_approval: "승인 대기",
  approved: "승인됨",
  changes_requested: "수정 요청",
  on_hold: "보류",
  expired: "만료",
};

export default async function ApprovalsPage() {
  const ctx = await requireAppContext();
  let approvals: Awaited<ReturnType<typeof listApprovals>> = [];
  let message = "";
  try {
    approvals = await listApprovals(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "승인 목록을 불러오지 못했습니다.";
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">검토 · 승인</h1>
        <p className="mt-2 text-sm text-[#6d675e]">내용을 고치면 다시 승인이 필요하고, 예약 시각만 바꾸면 승인은 유지됩니다. 승인 전에는 발행과 다운로드가 막힙니다.</p>
      </header>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      {approvals.length === 0 && !message ? <p className="panel p-6 text-sm text-[#6d675e]">대기 중인 승인 요청이 없습니다.</p> : null}
      <ul className="space-y-3">
        {approvals.map((item) => (
          <li key={item.id} className="panel flex items-center justify-between p-4">
            <div>
              <p className="font-semibold">{item.targetType} · v{item.submittedVersion}</p>
              <p className="text-sm text-[#6d675e]">{item.dueAt ? `예약 ${item.dueAt}` : "예약 시각 없음"}</p>
            </div>
            <span className="rounded-full bg-[#e7f3ec] px-3 py-1 text-sm">{STATE_LABEL[item.state] ?? item.state}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
