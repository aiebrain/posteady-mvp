"use client";

import { useEffect, useState } from "react";
import { Button, TextArea } from "@/components/ui";

interface Card {
  id: string;
  kind: "idea" | "draft";
  stage: "idea" | "draft" | "scheduled" | "published";
  title: string;
  body: string;
  origin?: string;
}

interface Account {
  id: string;
  displayName: string | null;
  platform: string;
}

const COLUMNS = [
  { id: "idea", label: "소재" },
  { id: "draft", label: "초안" },
  { id: "scheduled", label: "예약" },
  { id: "published", label: "게시" },
] as const;

export function StudioBoard() {
  const [columns, setColumns] = useState<Record<string, Card[]>>({ idea: [], draft: [], scheduled: [], published: [] });
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mode, setMode] = useState<"manual_search" | "auto_search" | "ai_create" | "file">("manual_search");
  const [query, setQuery] = useState("");
  const [accountId, setAccountId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    const [boardRes, accountRes] = await Promise.all([fetch("/api/v1/ideas"), fetch("/api/v1/accounts")]);
    const board = await boardRes.json();
    const accountBody = await accountRes.json();
    setColumns(board.columns ?? { idea: [], draft: [], scheduled: [], published: [] });
    setAccounts(accountBody.accounts ?? []);
    if (!accountId && accountBody.accounts?.[0]) setAccountId(accountBody.accounts[0].id);
  }

  useEffect(() => {
    void (async () => {
      const [boardRes, accountRes] = await Promise.all([fetch("/api/v1/ideas"), fetch("/api/v1/accounts")]);
      const board = await boardRes.json();
      const accountBody = await accountRes.json();
      setColumns(board.columns ?? { idea: [], draft: [], scheduled: [], published: [] });
      const list = (accountBody.accounts ?? []) as Account[];
      setAccounts(list);
      setAccountId((current) => current || list[0]?.id || "");
    })();
  }, []);

  async function createMaterial(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/v1/ideas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode, query, text: query }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "소재를 만들지 못했습니다.");
      return;
    }
    setQuery("");
    setNotice(`소재 ${body.ideas?.length ?? 0}개를 보드에 올렸습니다. 검색·AI·파일 소재는 무료입니다.`);
    await reload();
  }

  async function advance(card: Card) {
    const order = ["idea", "draft", "scheduled", "published"] as const;
    const next = order[order.indexOf(card.stage) + 1];
    if (!next) return;
    setError("");
    const response = await fetch("/api/v1/ideas/advance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: card.kind, id: card.id, to: next, accountId: accountId || null }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "단계를 옮기지 못했습니다.");
      return;
    }
    setNotice(`${card.title} 카드를 다음 단계로 옮겼습니다.`);
    await reload();
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">콘텐츠 스튜디오</h1>
        <p className="text-sm text-[#6d675e]">소재를 만들고 초안, 예약, 게시 단계로 한 칸씩 옮깁니다.</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={createMaterial}>
        <div className="flex flex-wrap gap-2">
          {([
            ["manual_search", "직접 검색"],
            ["auto_search", "자동 검색"],
            ["ai_create", "AI 창작"],
            ["file", "내 파일"],
          ] as const).map(([value, label]) => (
            <Button key={value} type="button" variant={mode === value ? "primary" : "secondary"} onClick={() => setMode(value)}>
              {label}
            </Button>
          ))}
        </div>
        <TextArea aria-label="소재 입력" placeholder={mode === "file" ? "파일에서 뽑은 문장" : "검색어, 주제, 또는 만들고 싶은 글"} value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm">예약에 쓸 계정
            <select className="field ml-2" aria-label="예약 계정" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">계정 없음</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{account.displayName} · {account.platform}</option>
              ))}
            </select>
          </label>
          <Button type="submit">소재 만들기</Button>
        </div>
      </form>
      {notice ? <p className="text-sm text-moss-700">{notice}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
      <div className="grid gap-3 md:grid-cols-4">
        {COLUMNS.map((column) => (
          <section key={column.id} className="panel min-h-64 p-3">
            <h2 className="px-1 text-sm font-semibold">{column.label}</h2>
            <div className="mt-3 space-y-2">
              {(columns[column.id] ?? []).length === 0 ? <p className="px-1 text-sm text-[#8a8378]">비어 있습니다.</p> : null}
              {(columns[column.id] ?? []).map((card) => (
                <article key={card.id} className="rounded-2xl bg-white p-3 text-sm shadow-sm">
                  <p className="font-semibold">{card.title}</p>
                  <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-[#5c564c]">{card.body}</p>
                  {card.stage !== "published" ? (
                    <button className="mt-3 text-xs font-semibold text-moss-700" type="button" onClick={() => void advance(card)}>
                      다음 단계로
                    </button>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
      <p className="text-xs text-[#8a8378]">초안 생성 크레딧은 초안 화면과 같은 표로 계산되고, 실패하면 환불됩니다.</p>
    </div>
  );
}
