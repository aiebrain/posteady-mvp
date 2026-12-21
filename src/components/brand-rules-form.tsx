"use client";

import { useEffect, useState } from "react";
import { Button, TextArea, TextInput } from "@/components/ui";

interface Group { id: string; name: string }
interface Issue { kind: string; message: string; start: number; end: number; suggestion?: string }

export function BrandRulesForm() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState("");
  const [forbidden, setForbidden] = useState("");
  const [nouns, setNouns] = useState("포스테디 → Posteady");
  const [required, setRequired] = useState("");
  const [claims, setClaims] = useState("완치");
  const [text, setText] = useState("");
  const [highlight, setHighlight] = useState("");
  const [issues, setIssues] = useState<Issue[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void fetch("/api/v1/workspaces").then(async (response) => {
      const body = await response.json();
      const active = body.workspaces?.[0];
      if (!active) return;
      const groupsRes = await fetch(`/api/v1/workspaces/${active.id}/groups`);
      const groupBody = await groupsRes.json();
      setGroups(groupBody.groups ?? []);
    });
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const properNouns = nouns.split("\n").map((line) => line.split("→").map((part) => part.trim())).filter((pair) => pair[0] && pair[1]).map(([from, to]) => ({ from, to }));
    const response = await fetch("/api/v1/brand-rules", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        accountGroupId: groupId || null,
        rules: {
          properNouns,
          forbiddenWords: forbidden.split(",").map((item) => item.trim()).filter(Boolean),
          requiredPhrases: required.split("\n").map((item) => item.trim()).filter(Boolean).map((phrase) => ({ text: phrase, placement: "any" })),
          claimPatterns: claims.split(",").map((item) => item.trim()).filter(Boolean),
        },
      }),
    });
    const body = await response.json();
    if (!response.ok) setError(body.error?.message || "규칙을 저장하지 못했습니다.");
    else setNotice(groupId ? "그룹 규칙을 워크스페이스 기본값 위에 덮어썼습니다." : "워크스페이스 브랜드 규칙을 저장했습니다.");
  }

  async function check(kind: "spelling" | "claims") {
    setError("");
    const response = await fetch(kind === "spelling" ? "/api/v1/checks/spelling" : "/api/v1/checks/claims", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, accountGroupId: groupId || null, recheck: kind === "claims" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "검사에 실패했습니다.");
      return;
    }
    setIssues(body.issues ?? []);
    setHighlight(body.highlight ?? "");
    setNotice(kind === "spelling" ? "맞춤법 검사에 2크레딧을 사용했습니다." : "효능 표현을 다시 검사했습니다. 초안 직후 검사는 무료이고 재검사는 2크레딧입니다.");
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">브랜드 규칙</h1>
        <p className="text-sm text-[#6d675e]">금칙어, 필수 문구, 고유명사, 맞춤법, 효능·광고 표현을 검사합니다. 계정 그룹 규칙은 그 그룹에서만 다시 정의됩니다.</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={save}>
        <label className="block text-sm">적용 범위
          <select className="field mt-1" aria-label="계정 그룹" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
            <option value="">워크스페이스 기본</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </label>
        <label className="block text-sm">금칙어 (쉼표)
          <TextInput className="mt-1" aria-label="금칙어" value={forbidden} onChange={(event) => setForbidden(event.target.value)} />
        </label>
        <label className="block text-sm">고유명사 (한 줄에 잘못된 표기 → 맞는 표기)
          <TextArea className="mt-1" aria-label="고유명사" value={nouns} onChange={(event) => setNouns(event.target.value)} />
        </label>
        <label className="block text-sm">필수 문구
          <TextArea className="mt-1" aria-label="필수 문구" value={required} onChange={(event) => setRequired(event.target.value)} />
        </label>
        <label className="block text-sm">효능·광고 표현
          <TextInput className="mt-1" aria-label="효능 표현" value={claims} onChange={(event) => setClaims(event.target.value)} />
        </label>
        <Button type="submit">규칙 저장</Button>
      </form>
      <section className="panel space-y-3 p-5">
        <h2 className="font-semibold">검사</h2>
        <TextArea aria-label="검사할 글" value={text} onChange={(event) => setText(event.target.value)} placeholder="검사할 문장을 붙여 넣으세요." />
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => void check("spelling")}>맞춤법 검사</Button>
          <Button type="button" variant="secondary" onClick={() => void check("claims")}>효능 표현 재검사</Button>
        </div>
        {issues.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {issues.map((issue, index) => (
              <li key={`${issue.kind}-${index}`}><mark className="rounded bg-[#ffe08a] px-1">{issue.kind}</mark> {issue.message}</li>
            ))}
          </ul>
        ) : null}
        {highlight ? <div className="rounded-2xl bg-white p-3 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: highlight }} /> : null}
      </section>
      {notice ? <p className="text-sm text-moss-700">{notice}</p> : null}
      {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
    </div>
  );
}
