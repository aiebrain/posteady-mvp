"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, TextInput } from "@/components/ui";

const PURPOSES = [
  { id: "create_and_publish", title: "만들고 게시까지", body: "초안, 예약, 발행을 모두 씁니다." },
  { id: "schedule_only", title: "예약·게시만", body: "이미 있는 글을 채널에 올려 둡니다." },
  { id: "create_only", title: "만들기만", body: "초안과 페르소나 중심으로 작업합니다." },
] as const;

export default function OnboardingPage() {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState("");
  const [purpose, setPurpose] = useState<(typeof PURPOSES)[number]["id"]>("create_and_publish");
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/auth/me").then(async (response) => {
      if (!response.ok) {
        router.replace("/login");
        return;
      }
      const body = await response.json();
      setOrganizationName(body.organization?.name ?? "");
      if (body.organization?.purpose) router.replace("/dashboard");
    });
  }, [router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/auth/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationName, purpose }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error?.message || "저장하지 못했습니다.");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-16">
      <p className="text-sm font-semibold text-moss-700">첫 설정</p>
      <h1 className="mt-2 font-display text-4xl">조직 이름과 사용 목적</h1>
      <p className="mt-3 text-[#5c564c]">목적은 안내 문구에만 쓰이고, 기능은 모두 열려 있습니다. 워크스페이스는 이미 하나 만들어 두었습니다.</p>
      <form className="mt-8 space-y-4" onSubmit={submit}>
        <label className="block text-sm">
          조직 이름
          <TextInput className="mt-1" value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} required />
        </label>
        <div className="grid gap-3 md:grid-cols-3">
          {PURPOSES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPurpose(item.id)}
              className={`rounded-2xl border p-4 text-left ${purpose === item.id ? "border-moss-700 bg-[#e8f6ef]" : "border-[#e4dccf] bg-white"}`}
            >
              <span className="block font-semibold">{item.title}</span>
              <span className="mt-1 block text-sm text-[#5c564c]">{item.body}</span>
            </button>
          ))}
        </div>
        {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
        <Button type="submit">작업 시작</Button>
      </form>
    </main>
  );
}
