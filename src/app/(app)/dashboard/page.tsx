import Link from "next/link";
import { Badge } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/labels";
import { formatInTimeZone } from "@/lib/time";
import { getDashboard } from "@/server/domain/dashboard";
import { requireAppContext } from "@/server/context";
import { getRepository } from "@/server/repository";
import type { PostStatus } from "@/lib/publish-state";

export default async function DashboardPage() {
  const ctx = await requireAppContext();
  const data = await getDashboard(getRepository(), ctx.user.id, ctx.workspace.id);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-[#6d675e]">{ctx.organization.name}</p>
        <h1 className="font-display text-4xl">{data.workspace.name}</h1>
        <p className="mt-1 text-sm text-[#6d675e]">표시 시간대 {data.workspace.timezone}</p>
      </header>

      {data.empty ? (
        <section className="panel p-8">
          <h2 className="text-2xl font-semibold">아직 연결된 소셜 계정이 없습니다</h2>
          <p className="mt-2 max-w-xl text-[#5c564c]">계정을 연결하면 예약과 발행을 시작할 수 있습니다. 연결 전에도 페르소나와 초안은 만들 수 있습니다.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/accounts" className="btn btn-primary">계정 연결</Link>
            <Link href="/drafts" className="btn btn-secondary">계정 없이 먼저 만들어 보기</Link>
          </div>
        </section>
      ) : (
        <section className="grid gap-4 lg:grid-cols-2">
          <article className="panel p-5">
            <h2 className="text-lg font-semibold">확인할 일</h2>
            {data.actionItems.total === 0 ? (
              <p className="mt-3 text-sm text-[#5c564c]">실패한 게시물이나 다시 연결할 계정이 없습니다.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {data.actionItems.reconnectAccounts.map((account) => (
                  <li key={account.id} className="flex items-center justify-between rounded-xl bg-[#fff6e8] px-3 py-2">
                    <span>{account.displayName} 재연동 필요</span>
                    <Link href="/accounts" className="font-semibold text-moss-700">연결</Link>
                  </li>
                ))}
                {data.actionItems.failedPosts.map((post) => (
                  <li key={post.id} className="rounded-xl bg-[#fde8e4] px-3 py-2">
                    <Badge tone="bad">{STATUS_LABEL[post.status as PostStatus] ?? post.status}</Badge>
                    <p className="mt-1">{post.failureMessage || "실패 이유가 기록되지 않았습니다."}</p>
                  </li>
                ))}
              </ul>
            )}
          </article>
          <article className="panel p-5">
            <h2 className="text-lg font-semibold">다가오는 예약</h2>
            <p className="text-xs text-[#6d675e]">오늘부터 7일, 최대 5개</p>
            {data.upcoming.length === 0 ? (
              <p className="mt-3 text-sm text-[#5c564c]">다가오는 예약이 없습니다.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {data.upcoming.map((post) => (
                  <li key={post.id} className="rounded-xl bg-[#f7f3ea] px-3 py-2">
                    <p className="font-medium">{formatInTimeZone(post.scheduledAt ?? "", data.workspace.timezone)}</p>
                    <p className="line-clamp-2 text-[#5c564c]">{post.body || "(본문 없음)"}</p>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/calendar" className="mt-4 inline-block text-sm font-semibold text-moss-700">캘린더 열기</Link>
          </article>
        </section>
      )}
    </div>
  );
}
