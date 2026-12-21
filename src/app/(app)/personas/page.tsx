"use client";

import { useEffect, useState } from "react";
import { Badge, Button, TextArea, TextInput } from "@/components/ui";
import { PLATFORM_META, type Platform } from "@/lib/platforms";

interface Account { id: string; platform: Platform; displayName: string | null; samplePostCount: number }
interface Persona {
  id: string;
  name: string;
  slot: "A" | "B";
  socialAccountId: string | null;
  concept: string;
  targetAudience: string;
  hookStyle: string;
  sentenceStyle: string;
  ctaPattern: string;
  sampleCount: number;
  status: string;
  insufficientSample: boolean;
}

export default function PersonasPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [method, setMethod] = useState<"own" | "brand_description">("brand_description");
  const [accountId, setAccountId] = useState("");
  const [slot, setSlot] = useState<"A" | "B">("A");
  const [brandText, setBrandText] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  async function reload() {
    const [accountsRes, personasRes] = await Promise.all([fetch("/api/v1/accounts"), fetch("/api/v1/personas")]);
    const accountsBody = await accountsRes.json();
    const personasBody = await personasRes.json();
    setAccounts(accountsBody.accounts ?? []);
    setPersonas(personasBody.personas ?? []);
  }

  useEffect(() => { void reload(); }, []);

  async function analyze(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/v1/personas/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method, accountId: accountId || null, slot, brandText, name }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "분석하지 못했습니다.");
      return;
    }
    setBrandText("");
    await reload();
  }

  async function save(persona: Persona, concept: string) {
    await fetch(`/api/v1/personas/${persona.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ concept }),
    });
    await reload();
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">페르소나</h1>
        <p className="text-sm text-[#6d675e]">계정당 A/B 두 개까지. 샘플이 5개 미만이면 표본 부족으로 표시하고, 0개면 분석하지 않습니다.</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={analyze}>
        <div className="flex gap-2">
          <Button type="button" variant={method === "own" ? "primary" : "secondary"} onClick={() => setMethod("own")}>내 계정 분석</Button>
          <Button type="button" variant={method === "brand_description" ? "primary" : "secondary"} onClick={() => setMethod("brand_description")}>브랜드 설명</Button>
        </div>
        <label className="block text-sm">이름
          <TextInput className="mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="브랜드 보이스 A" />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">계정
            <select className="field mt-1" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">계정 없음</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {PLATFORM_META[account.platform].label} · {account.displayName} · 샘플 {account.samplePostCount}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">슬롯
            <select className="field mt-1" value={slot} onChange={(event) => setSlot(event.target.value as "A" | "B")}>
              <option value="A">A</option>
              <option value="B">B</option>
            </select>
          </label>
        </div>
        {method === "brand_description" ? (
          <TextArea value={brandText} onChange={(event) => setBrandText(event.target.value)} placeholder="브랜드가 누구인지, 어떤 말로 고객을 대하는지 적어 주세요." />
        ) : null}
        {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
        <Button type="submit">페르소나 만들기 · 5 크레딧</Button>
      </form>
      <div className="grid gap-3 md:grid-cols-2">
        {personas.map((persona) => (
          <article key={persona.id} className="panel space-y-2 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{persona.name} · {persona.slot}</h2>
              {persona.insufficientSample ? <Badge tone="warn">표본 부족 · {persona.sampleCount}개</Badge> : <Badge tone="good">준비됨</Badge>}
            </div>
            <p className="text-sm text-[#5c564c]">{persona.sentenceStyle}</p>
            <label className="block text-sm">콘셉트
              <TextArea className="mt-1 min-h-24" defaultValue={persona.concept} onBlur={(event) => save(persona, event.target.value)} />
            </label>
            <p className="text-xs text-[#6d675e]">독자 {persona.targetAudience} · 훅 {persona.hookStyle} · CTA {persona.ctaPattern}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
