"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, TextArea, TextInput } from "@/components/ui";

interface Persona { id: string; name: string; slot: string }
interface Draft { id: string; body: string; sourceType: string; sourceLabel: string; creditsCharged: number; boardStage: string; version: number }

export default function DraftsPage() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [sourceType, setSourceType] = useState<"link" | "text" | "file">("text");
  const [source, setSource] = useState("");
  const [personaId, setPersonaId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function reload() {
    const [personaRes, draftRes] = await Promise.all([fetch("/api/v1/personas"), fetch("/api/v1/drafts")]);
    setPersonas((await personaRes.json()).personas ?? []);
    setDrafts((await draftRes.json()).drafts ?? []);
  }

  useEffect(() => { void reload(); }, []);

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    const response = await fetch("/api/v1/drafts/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceType, source, personaId: personaId || null, instructions, fileName }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "초안을 만들지 못했습니다.");
      if (String(body.error?.message || "").includes("돌려")) setNotice("실패 환불이 원장에 기록됩니다.");
      await reload();
      return;
    }
    setSource("");
    setNotice(`초안을 보드에 올렸습니다. ${body.creditsCharged} 크레딧을 사용했습니다.`);
    await reload();
  }

  const cost = sourceType === "link" ? 10 : sourceType === "file" ? 15 : 5;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">초안 보드</h1>
        <p className="text-sm text-[#6d675e]">링크 10, 텍스트 5, 파일 15 크레딧. 생성이 실패하면 자동으로 환불합니다.</p>
      </header>
      <form className="panel space-y-3 p-5" onSubmit={generate}>
        <div className="flex gap-2">
          {(["link", "text", "file"] as const).map((type) => (
            <Button key={type} type="button" variant={sourceType === type ? "primary" : "secondary"} onClick={() => setSourceType(type)}>
              {type === "link" ? "링크" : type === "text" ? "텍스트" : "파일"}
            </Button>
          ))}
        </div>
        <label className="block text-sm">페르소나
          <select className="field mt-1" value={personaId} onChange={(event) => setPersonaId(event.target.value)}>
            <option value="">페르소나 없이</option>
            {personas.map((persona) => <option key={persona.id} value={persona.id}>{persona.name} · {persona.slot}</option>)}
          </select>
        </label>
        {sourceType === "file" ? (
          <label className="block text-sm">텍스트 파일
            <input
              className="mt-1 block text-sm"
              type="file"
              accept="text/plain,text/markdown,.md,.txt"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setFileName(file.name);
                setSource(await file.text());
              }}
            />
          </label>
        ) : (
          <TextArea value={source} onChange={(event) => setSource(event.target.value)} placeholder={sourceType === "link" ? "https://example.com/story" : "원문이나 메모를 붙여 넣으세요."} />
        )}
        <TextInput value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="이번 글에만 적용할 지시" />
        {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
        {notice ? <p className="text-sm text-moss-700">{notice}</p> : null}
        <Button type="submit">초안 생성 · {cost} 크레딧</Button>
      </form>
      <section>
        <h2 className="text-lg font-semibold">초안</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {drafts.filter((draft) => draft.boardStage === "draft").map((draft) => (
            <article key={draft.id} className="panel p-4">
              <p className="text-xs text-[#6d675e]">{draft.sourceType} · {draft.sourceLabel} · {draft.creditsCharged} 크레딧</p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{draft.body}</p>
              <Link href="/composer" className="mt-3 inline-block text-sm font-semibold text-moss-700">작성기로 이어서</Link>
            </article>
          ))}
        </div>
        {drafts.length === 0 ? <p className="mt-3 text-sm text-[#6d675e]">아직 초안이 없습니다. 계정 없이도 만들 수 있습니다.</p> : null}
      </section>
    </div>
  );
}
