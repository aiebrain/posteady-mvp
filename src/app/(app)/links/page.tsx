import { isApiError } from "@/lib/errors";
import { requireAppContext } from "@/server/context";
import { listLinkPages } from "@/server/domain/phase3";
import { getRepository } from "@/server/repository";

export default async function LinksPage() {
  const ctx = await requireAppContext();
  let pages: Awaited<ReturnType<typeof listLinkPages>> = [];
  let message = "";
  try {
    pages = await listLinkPages(getRepository(), ctx.user.id, ctx.workspace.id);
  } catch (error) {
    message = isApiError(error) ? error.message : "링크 페이지를 불러오지 못했습니다.";
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">링크 페이지</h1>
        <p className="mt-2 text-sm text-[#6d675e]">아이디는 3~30자의 소문자·숫자·.·_·- 입니다. 방문과 클릭만 집계하고 IP 원문은 저장하지 않습니다.</p>
      </header>
      {message ? <p className="panel p-4 text-sm">{message}</p> : null}
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <section className="space-y-3">
          {pages.length === 0 && !message ? <p className="panel p-6 text-sm text-[#6d675e]">아직 페이지가 없습니다. 결제 전에는 3개, 결제 후에는 5개까지 만들 수 있습니다.</p> : null}
          {pages.map((page) => (
            <article key={page.id} className="panel p-4">
              <h2 className="font-semibold">{page.title}</h2>
              <p className="text-sm text-[#6d675e]">/{page.slug} · 블록 {page.blocks} · 조회 {page.views} · 클릭 {page.clicks}</p>
            </article>
          ))}
        </section>
        <aside className="panel p-4">
          <p className="text-xs text-[#6d675e]">미리보기</p>
          <div className="mx-auto mt-3 w-44 rounded-[28px] border border-[#e6dfd2] bg-white p-4">
            <div className="mx-auto h-14 w-14 rounded-full bg-[#d7efe4]" />
            <p className="mt-3 text-center font-semibold">내 브랜드</p>
            <div className="mt-3 space-y-2">
              <div className="rounded-xl bg-moss-700 px-3 py-2 text-center text-sm text-white">쇼핑몰</div>
              <div className="rounded-xl bg-[#f4efe4] px-3 py-2 text-center text-sm">인스타그램</div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
