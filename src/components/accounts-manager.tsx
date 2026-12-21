"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, TextInput } from "@/components/ui";
import { PLATFORM_META, PLATFORMS, type Platform } from "@/lib/platforms";

interface Account {
  id: string;
  platform: Platform;
  platformAccountId: string;
  displayName: string | null;
  username: string | null;
  accountType: string | null;
  status: "connected" | "reconnect_required" | "disconnected";
  samplePostCount: number;
  accountGroupId: string | null;
}

export function AccountsManager({
  accounts,
  groups,
  notice,
}: {
  accounts: Account[];
  groups: { id: string; name: string }[];
  notice?: { tone: "good" | "bad"; text: string };
}) {
  const router = useRouter();
  const [target, setTarget] = useState<Account | null>(null);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");

  async function connect(platform: Platform) {
    const response = await fetch(`/api/v1/accounts/connect-url?platform=${platform}`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "연결을 시작하지 못했습니다.");
      return;
    }
    window.location.href = body.url;
  }

  async function disconnect() {
    if (!target) return;
    const response = await fetch(`/api/v1/accounts/${target.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "연결을 해제하지 못했습니다.");
      return;
    }
    setTarget(null);
    setConfirm("");
    router.refresh();
  }

  async function markReconnect(account: Account) {
    await fetch(`/api/v1/accounts/${account.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "reconnect_required" }),
    });
    router.refresh();
  }

  async function assignGroup(accountId: string, accountGroupId: string) {
    await fetch(`/api/v1/accounts/${accountId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountGroupId: accountGroupId || null }),
    });
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">계정 연결</h1>
        <p className="text-sm text-[#6d675e]">공식 OAuth만 사용합니다. 같은 플랫폼 계정은 서비스 전체에서 한 곳만 연결됩니다.</p>
      </header>
      {notice ? <p className={`rounded-2xl px-4 py-3 text-sm ${notice.tone === "good" ? "bg-[#e7f6ef]" : "bg-[#fde8e4]"}`}>{notice.text}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {PLATFORMS.map((platform) => (
          <article key={platform} className="panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{PLATFORM_META[platform].label}</h2>
              <Badge>{PLATFORM_META[platform].sync ? "동기" : "비동기"}</Badge>
            </div>
            <p className="mt-2 text-sm text-[#5c564c]">{PLATFORM_META[platform].hint}</p>
            <Button className="mt-4" type="button" onClick={() => connect(platform)}>연결</Button>
          </article>
        ))}
      </div>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">연결된 계정</h2>
        {accounts.length === 0 ? <p className="text-sm text-[#6d675e]">아직 없습니다.</p> : null}
        {accounts.map((account) => (
          <article key={account.id} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold">{PLATFORM_META[account.platform].label} · {account.displayName}</p>
              <p className="text-xs text-[#6d675e]">@{account.username} · {account.platformAccountId} · 샘플 {account.samplePostCount}개 · {account.accountType}</p>
              <div className="mt-2">
                <Badge tone={account.status === "connected" ? "good" : "warn"}>
                  {account.status === "connected" ? "연결됨" : "재연동 필요"}
                </Badge>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select className="field py-2" value={account.accountGroupId ?? ""} onChange={(event) => assignGroup(account.id, event.target.value)} aria-label="계정 그룹">
                <option value="">그룹 없음</option>
                {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </select>
              {account.status === "connected" ? <Button type="button" variant="secondary" onClick={() => markReconnect(account)}>재연동 필요로 표시</Button> : <Button type="button" onClick={() => connect(account.platform)}>재연결</Button>}
              <Button type="button" variant="danger" onClick={() => { setTarget(account); setConfirm(""); }}>연결 해제</Button>
            </div>
          </article>
        ))}
      </section>
      {target ? (
        <div className="fixed inset-0 z-20 grid place-items-center bg-black/40 p-4">
          <div className="panel w-full max-w-md p-5">
            <h3 className="text-xl font-semibold">연결을 해제할까요?</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#5c564c]">
              {target.displayName}의 게시물, 예약, 페르소나는 삭제됩니다. 라이브러리의 미디어는 남습니다. 확인하려면 disconnect를 입력하세요.
            </p>
            <TextInput className="mt-3" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="disconnect" />
            <div className="mt-4 flex gap-2">
              <Button type="button" variant="danger" disabled={confirm !== "disconnect"} onClick={disconnect}>해제</Button>
              <Button type="button" variant="secondary" onClick={() => setTarget(null)}>취소</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
