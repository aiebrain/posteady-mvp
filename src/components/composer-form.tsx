"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, TextArea, TextInput } from "@/components/ui";
import { validatePlatformContent, xPostCreditCost, type MediaRef } from "@/lib/limits";
import { PLATFORM_META, type Platform } from "@/lib/platforms";
import { zonedLocalToUtc } from "@/lib/time";

interface Account {
  id: string;
  platform: Platform;
  displayName: string | null;
  username: string | null;
  accountGroupId: string | null;
  status: string;
}

interface MediaItem extends MediaRef {
  fileName: string;
}

interface Group {
  id: string;
  name: string;
}

export function ComposerForm({
  accounts,
  media,
  groups,
  timezone,
  defaultAccountId,
}: {
  accounts: Account[];
  media: MediaItem[];
  groups: Group[];
  timezone: string;
  defaultAccountId: string | null;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(defaultAccountId ? [defaultAccountId] : []);
  const [tab, setTab] = useState<"common" | Platform>("common");
  const [commonText, setCommonText] = useState("");
  const [commonMedia, setCommonMedia] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, { text?: string; title?: string; topicTag?: string }>>({});
  const [threadText, setThreadText] = useState("");
  const [firstComment, setFirstComment] = useState("");
  const [shareToStory, setShareToStory] = useState(false);
  const [documentPost, setDocumentPost] = useState(false);
  const [when, setWhen] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const selectedAccounts = accounts.filter((account) => selected.includes(account.id));
  const platforms = [...new Set(selectedAccounts.map((account) => account.platform))];

  function resolved(account: Account) {
    const override = overrides[account.id];
    return {
      text: override?.text ?? commonText,
      title: override?.title,
      topicTag: override?.topicTag,
      media: media.filter((item) => commonMedia.includes(item.id)),
    };
  }

  const issues = useMemo(
    () =>
      selectedAccounts.flatMap((account) => {
        const content = resolved(account);
        return validatePlatformContent({
          platform: account.platform,
          text: content.text,
          media: content.media,
          title: content.title,
          topicTag: content.topicTag,
        }).map((issue) => ({ ...issue, accountId: account.id, platform: account.platform }));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, commonText, commonMedia, overrides, media],
  );

  const blocked = selectedAccounts.length === 0 || issues.length > 0;
  const xCost = selectedAccounts
    .filter((account) => account.platform === "x")
    .reduce((sum, account) => sum + xPostCreditCost(resolved(account).text), 0);

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function toggleGroup(groupId: string) {
    const ids = accounts.filter((account) => account.accountGroupId === groupId).map((account) => account.id);
    const allOn = ids.every((id) => selected.includes(id));
    setSelected((current) => (allOn ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]));
  }

  async function submit(mode: "draft" | "schedule" | "now", asTemplate = false) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      let scheduledAt: string | undefined;
      if (mode === "schedule") {
        if (!when) throw new Error("예약 날짜와 시간을 선택해 주세요.");
        scheduledAt = zonedLocalToUtc(when, timezone).toISOString();
      }
      const response = await fetch("/api/v1/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accountIds: selected,
          common: { text: commonText, mediaIds: commonMedia },
          overrides: Object.fromEntries(
            selectedAccounts.map((account) => [account.id, {
              text: overrides[account.id]?.text,
              title: overrides[account.id]?.title,
              topicTag: overrides[account.id]?.topicTag,
              mediaIds: commonMedia,
              firstComment: firstComment || undefined,
              shareToStory: shareToStory || undefined,
              postType: documentPost && account.platform === "linkedin" ? "document" : shareToStory && account.platform === "instagram" ? "story" : undefined,
            }]),
          ),
          threadSegments: threadText.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean),
          publish: { mode: asTemplate ? "draft" : mode, scheduledAt, timezone },
          asTemplate,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "저장하지 못했습니다.");
      setMessage(mode === "now" ? "발행을 처리했습니다." : mode === "schedule" ? "예약했습니다. 시각은 UTC로 저장됩니다." : asTemplate ? "템플릿으로 저장했습니다." : "임시 저장했습니다.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장하지 못했습니다.");
    } finally {
      setPending(false);
    }
  }

  const activeAccount = tab === "common" ? null : selectedAccounts.find((account) => account.platform === tab);
  const activeText = activeAccount ? (overrides[activeAccount.id]?.text ?? commonText) : commonText;

  if (accounts.length === 0) {
    return (
      <section className="panel p-8">
        <h1 className="font-display text-4xl">작성</h1>
        <p className="mt-2 text-[#5c564c]">계정을 연결하면 공통 글과 채널별 글을 나눠 쓸 수 있습니다.</p>
        <a href="/accounts" className="btn btn-primary mt-5 inline-flex">계정 연결</a>
      </section>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="space-y-4">
        <header>
          <h1 className="font-display text-4xl">작성</h1>
          <p className="text-sm text-[#6d675e]">공통 탭의 글을 채널 탭에서 덮어쓸 수 있습니다. 한도를 넘으면 예약·게시가 꺼집니다.</p>
        </header>
        <div className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <button key={group.id} type="button" className="btn btn-secondary" onClick={() => toggleGroup(group.id)}>{group.name}</button>
          ))}
          {accounts.map((account) => (
            <button
              key={account.id}
              type="button"
              onClick={() => toggle(account.id)}
              className={`rounded-full border px-3 py-1 text-sm ${selected.includes(account.id) ? "border-moss-700 bg-[#e7f6ef]" : "border-[#e4dccf] bg-white"}`}
            >
              {PLATFORM_META[account.platform].label} · {account.displayName}
              {account.status !== "connected" ? " (재연동)" : ""}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`rounded-full px-3 py-1 text-sm ${tab === "common" ? "bg-moss-950 text-white" : "bg-white"}`} onClick={() => setTab("common")}>공통</button>
          {platforms.map((platform) => (
            <button key={platform} type="button" className={`rounded-full px-3 py-1 text-sm ${tab === platform ? "bg-moss-950 text-white" : "bg-white"}`} onClick={() => setTab(platform)}>
              {PLATFORM_META[platform].label}
            </button>
          ))}
        </div>
        {activeAccount ? (
          <div className="flex items-center justify-between text-sm">
            <span>{PLATFORM_META[activeAccount.platform].label} 전용 본문</span>
            <button
              type="button"
              className="font-semibold text-moss-700"
              onClick={() => setOverrides((current) => {
                const next = { ...current };
                delete next[activeAccount.id];
                return next;
              })}
            >
              공통으로 되돌리기
            </button>
          </div>
        ) : null}
        {activeAccount?.platform === "youtube" ? (
          <TextInput
            placeholder="YouTube 제목"
            value={overrides[activeAccount.id]?.title ?? ""}
            onChange={(event) => setOverrides((current) => ({ ...current, [activeAccount.id]: { ...current[activeAccount.id], title: event.target.value } }))}
          />
        ) : null}
        <TextArea
          aria-label="게시 본문"
          placeholder="오늘 전할 말을 적으세요."
          value={activeText}
          onChange={(event) => {
            const value = event.target.value;
            if (!activeAccount) {
              setCommonText(value);
              return;
            }
            setOverrides((current) => ({ ...current, [activeAccount.id]: { ...current[activeAccount.id], text: value } }));
          }}
        />
        {activeAccount?.platform === "threads" ? (
          <TextInput
            placeholder="주제 태그 (영상 글에서 해시태그와 함께 쓰면 막힙니다)"
            value={overrides[activeAccount.id]?.topicTag ?? ""}
            onChange={(event) => setOverrides((current) => ({ ...current, [activeAccount.id]: { ...current[activeAccount.id], topicTag: event.target.value } }))}
          />
        ) : null}
        <div>
          <p className="text-sm font-semibold">미디어</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {media.length === 0 ? <p className="text-sm text-[#6d675e]">라이브러리가 비어 있습니다.</p> : null}
            {media.map((item) => (
              <label key={item.id} className="flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={commonMedia.includes(item.id)}
                  onChange={() => setCommonMedia((current) => (current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id]))}
                />
                {item.fileName}
              </label>
            ))}
          </div>
        </div>
        {issues.length > 0 ? (
          <ul className="space-y-1 text-sm text-[#9f2d20]">
            {issues.map((issue) => (
              <li key={`${issue.accountId}-${issue.code}`}>{PLATFORM_META[issue.platform].label}: {issue.message}</li>
            ))}
          </ul>
        ) : null}
        {xCost > 0 ? <p className="text-sm">X 발행 크레딧 {xCost} (예약·게시 시 차감, 실패·취소 시 환불)</p> : null}
        <TextArea aria-label="타래 이어쓰기" placeholder="타래로 이을 글을 빈 줄로 구분하세요. Threads·X에서 작성기 기준 본문 포함 15개까지." value={threadText} onChange={(event) => setThreadText(event.target.value)} />
        <TextInput aria-label="첫 댓글" placeholder="첫 댓글 (LinkedIn, Instagram, YouTube, TikTok, Facebook)" value={firstComment} onChange={(event) => setFirstComment(event.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={shareToStory} onChange={(event) => setShareToStory(event.target.checked)} />
          Instagram 스토리로도 올리기 / Threads 스토리 공유
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={documentPost} onChange={(event) => setDocumentPost(event.target.checked)} />
          LinkedIn 문서 게시 (PDF 필요)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input className="field max-w-xs" type="datetime-local" step={300} value={when} onChange={(event) => setWhen(event.target.value)} aria-label="예약 시각" />
          <span className="text-xs text-[#6d675e]">{timezone}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={pending || selected.length === 0} onClick={() => submit("draft")}>임시 저장</Button>
          <Button type="button" variant="secondary" disabled={pending || selected.length === 0} onClick={() => submit("draft", true)}>템플릿 저장</Button>
          <Button type="button" disabled={pending || blocked || !when} onClick={() => submit("schedule")}>예약</Button>
          <Button type="button" disabled={pending || blocked} onClick={() => submit("now")}>지금 게시</Button>
        </div>
        {message ? <p className="text-sm text-moss-700">{message}</p> : null}
        {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
      </section>
      <aside className="space-y-3">
        <h2 className="text-sm font-semibold">미리보기</h2>
        {selectedAccounts.length === 0 ? <p className="text-sm text-[#6d675e]">계정을 선택하면 채널별 미리보기가 나타납니다.</p> : null}
        {selectedAccounts.map((account) => {
          const content = resolved(account);
          return (
            <article key={account.id} className="preview-phone">
              <div className="flex items-center justify-between">
                <strong className="text-sm">{account.displayName}</strong>
                <Badge>{PLATFORM_META[account.platform].label}</Badge>
              </div>
              {content.title ? <p className="mt-3 font-semibold">{content.title}</p> : null}
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{content.text || "본문이 비어 있습니다."}</p>
              {content.media.length > 0 ? <p className="mt-3 text-xs text-[#6d675e]">미디어 {content.media.length}개</p> : null}
              <p className="mt-4 text-xs text-[#8a8378]">{[...content.text].length}자</p>
            </article>
          );
        })}
      </aside>
    </div>
  );
}
