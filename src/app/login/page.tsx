"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, TextInput } from "@/components/ui";
import { isDemoAuth } from "@/lib/public-env";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState(params.get("mode") === "signup" ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [signupCode, setSignupCode] = useState(params.get("invite") ?? "");
  const [error, setError] = useState(
    params.get("error") === "demo"
      ? "Supabase가 없어 데모 로그인을 사용합니다."
      : params.get("error") === "signup"
        ? "가입이 제한되어 있습니다. 초대 토큰, 가입 코드, 또는 허용된 이메일이 필요합니다."
        : "",
  );
  const [pending, setPending] = useState(false);
  const demo = isDemoAuth();
  const openSignup = demo && process.env.NODE_ENV !== "production";

  async function submit(provider: "email" | "google" | "apple") {
    setPending(true);
    setError("");
    try {
      if (!demo && provider !== "email") {
        window.location.href = `/api/auth/supabase/oauth?provider=${provider}`;
        return;
      }
      const endpoint = demo || provider !== "email" ? "/api/auth/login" : "/api/auth/supabase/password";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider,
          email,
          password,
          name,
          signupCode,
          mode: mode === "signup" ? "signup" : "login",
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "로그인에 실패했습니다.");
      router.push(body.needsOnboarding ? "/onboarding" : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "로그인에 실패했습니다.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-5 py-10 md:grid-cols-2">
      <div>
        <Link href="/" className="font-display text-3xl">포스테디</Link>
        <h1 className="mt-6 font-display text-5xl leading-tight">오늘 올릴 글을<br />한 자리에서 마무리</h1>
        <p className="mt-4 max-w-md text-[#5c564c]">
          가입하면 조직 하나와 첫 워크스페이스가 만들어집니다. 한 사람은 조직 하나에만 속합니다.
        </p>
      </div>
      <form
        className="panel space-y-4 p-6"
        onSubmit={(event) => {
          event.preventDefault();
          void submit("email");
        }}
      >
        <div className="flex gap-2 text-sm">
          <button type="button" className={mode === "login" ? "font-bold" : "text-[#6d675e]"} onClick={() => setMode("login")}>로그인</button>
          <button type="button" className={mode === "signup" ? "font-bold" : "text-[#6d675e]"} onClick={() => setMode("signup")}>가입</button>
        </div>
        {demo ? (
          <p className="rounded-2xl bg-[#f7f1e2] px-3 py-2 text-sm leading-relaxed">
            {openSignup
              ? "로컬 데모입니다. Supabase 키가 없어도 이메일, Google, Apple 가입을 이 기기에서 시험할 수 있습니다."
              : "데모 데이터로 동작하지만 새 가입은 제한되어 있습니다. 허용된 이메일, 가입 코드, 또는 워크스페이스 초대 토큰이 필요합니다."}
          </p>
        ) : null}
        {mode === "signup" ? (
          <label className="block text-sm">
            이름
            <TextInput className="mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="김포스" />
          </label>
        ) : null}
        <label className="block text-sm">
          이메일
          <TextInput className="mt-1" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@brand.com" />
        </label>
        <label className="block text-sm">
          비밀번호
          <TextInput className="mt-1" type="password" minLength={8} required={demo || true} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="8자 이상" />
        </label>
        {mode === "signup" ? (
          <label className="block text-sm">
            가입 코드 또는 초대 토큰
            <TextInput
              className="mt-1"
              value={signupCode}
              onChange={(event) => setSignupCode(event.target.value)}
              placeholder={openSignup ? "로컬 데모에서는 비워 둘 수 있습니다" : "초대 토큰 또는 가입 코드"}
              required={!openSignup}
            />
          </label>
        ) : null}
        {error ? <p className="text-sm text-[#9f2d20]">{error}</p> : null}
        <Button type="submit" disabled={pending} className="w-full">{mode === "signup" ? "이메일로 가입" : "이메일로 로그인"}</Button>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="secondary" disabled={pending || !email || password.length < 8} onClick={() => submit("google")}>Google</Button>
          <Button type="button" variant="secondary" disabled={pending || !email || password.length < 8} onClick={() => submit("apple")}>Apple</Button>
        </div>
        {demo ? <p className="text-xs text-[#6d675e]">데모의 Google·Apple은 입력한 이메일을 해당 로그인 방식으로 연결합니다. 비밀번호는 해시만 저장됩니다.</p> : null}
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-10">로그인 화면을 준비하는 중</div>}>
      <LoginForm />
    </Suspense>
  );
}
