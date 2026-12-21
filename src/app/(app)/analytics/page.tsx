import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { analyticsOverview } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

export default async function AnalyticsPage() {
  const ctx = await requireAppContext();
  const to = new Date();
  const from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
  let overview: Awaited<ReturnType<typeof analyticsOverview>> | null = null;
  let message = "";
  try {
    overview = await analyticsOverview(getRepository(), ctx.user.id, ctx.workspace.id, from.toISOString(), to.toISOString());
  } catch (error) {
    message = isApiError(error) ? error.message : "분석을 불러오지 못했습니다.";
  }
  const comparison = overview?.comparison;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">성과 분석</h1>
        <p className="mt-2 text-sm text-[#6d675e]">같은 길이의 바로 이전 기간과 비교합니다. CSV·JSON으로 내보내고, AI 요약은 키가 없으면 모의 작성기를 씁니다.</p>
      </header>
      {overview?.sample ? <p className="panel bg-[#fff6e8] p-4 text-sm">이 플랜에서는 샘플만 보입니다. 분석을 쓰려면 플랜을 올려 주세요.</p> : null}
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      <section className="grid gap-3 md:grid-cols-3">
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">이번 기간 참여</p><p className="text-3xl font-semibold">{comparison?.current ?? 0}</p></article>
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">직전 기간</p><p className="text-3xl font-semibold">{comparison?.previous ?? 0}</p></article>
        <article className="panel p-4"><p className="text-sm text-[#6d675e]">차이</p><p className="text-3xl font-semibold">{comparison?.delta ?? 0}</p></article>
      </section>
    </div>
  );
}
