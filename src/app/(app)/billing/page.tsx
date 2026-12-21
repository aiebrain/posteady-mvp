import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { getBilling } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

const PLAN_LABEL: Record<string, string> = {
  scheduler: "스케줄러",
  creator: "크리에이터",
  pro: "프로",
  factory: "팩토리",
  naver_rank: "네이버 순위",
};

export default async function BillingPage() {
  const ctx = await requireAppContext();
  let billing: Awaited<ReturnType<typeof getBilling>> | null = null;
  let message = "";
  try {
    billing = await getBilling(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "결제 정보를 불러오지 못했습니다.";
  }
  const plan = billing?.plan ?? "체험 만료";
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">결제 · 플랜</h1>
        <p className="mt-2 text-sm text-[#6d675e]">7일 체험 후 스케줄러, 크리에이터, 프로, 팩토리 중 고릅니다. 해지는 기간 끝까지 유지되고, 다운그레이드는 다음 갱신일부터 적용됩니다.</p>
      </header>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      {billing ? (
        <>
          <section className="grid gap-3 md:grid-cols-4">
            <article className="panel p-4"><p className="text-sm text-[#6d675e]">현재 플랜</p><p className="text-2xl font-semibold">{PLAN_LABEL[plan] ?? plan}</p><p className="text-sm">{billing.trialing ? "7일 체험 중" : billing.subscription?.status}</p></article>
            <article className="panel p-4"><p className="text-sm text-[#6d675e]">계정</p><p className="text-2xl font-semibold">{billing.usage.accounts} / {billing.limits.accounts ?? "무제한"}</p></article>
            <article className="panel p-4"><p className="text-sm text-[#6d675e]">사용자</p><p className="text-2xl font-semibold">{billing.usage.users} / {billing.limits.users ?? "무제한"}</p></article>
            <article className="panel p-4"><p className="text-sm text-[#6d675e]">파이프라인</p><p className="text-2xl font-semibold">{billing.usage.pipelines} / {billing.limits.pipelines ?? "무제한"}</p></article>
          </section>
          <section className="grid gap-3 md:grid-cols-2">
            {Object.entries(billing.prices).filter(([code]) => code !== "naver_rank").map(([code, price]) => (
              <article key={code} className="panel p-4">
                <h2 className="font-semibold">{PLAN_LABEL[code] ?? code}</h2>
                <p className="mt-1 text-sm text-[#6d675e]">월 {price.toLocaleString("ko-KR")}원 · 연간 30% 할인</p>
              </article>
            ))}
          </section>
        </>
      ) : null}
    </div>
  );
}
