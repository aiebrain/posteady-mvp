import { getEnv } from "@/lib/env";
import type { PersonaRecord } from "@/server/repository/types";

export interface DraftPrompt {
  sourceType: "link" | "text" | "file";
  source: string;
  instructions?: string;
  persona: Pick<PersonaRecord, "name" | "concept" | "targetAudience" | "hookStyle" | "sentenceStyle" | "ctaPattern" | "coreTopics"> | null;
}

export async function generateDraftText(input: DraftPrompt): Promise<string> {
  if (input.source.includes("[[fail]]")) {
    throw new Error("모의 모델이 초안 생성을 거절했습니다.");
  }
  const env = getEnv();
  if (env.OPENROUTER_API_KEY || env.OPENAI_API_KEY) {
    return liveGenerate(env.OPENROUTER_API_KEY ? "openrouter" : "openai", buildPrompt(input));
  }
  return mockGenerate(input);
}

function buildPrompt(input: DraftPrompt): string {
  const persona = input.persona;
  return [
    "당신은 한국어 SNS 카피라이터입니다. 페르소나에 맞춰 게시 초안 하나만 작성합니다.",
    persona ? `페르소나: ${persona.name}. 콘셉트: ${persona.concept}. 독자: ${persona.targetAudience}. 훅: ${persona.hookStyle}. 문장: ${persona.sentenceStyle}. CTA: ${persona.ctaPattern}. 주제: ${persona.coreTopics.join(", ")}` : "페르소나 없음. 담백한 존댓말.",
    `입력 종류: ${input.sourceType}`,
    `자료:\n${input.source.slice(0, 4000)}`,
    input.instructions ? `이번 지시: ${input.instructions}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function mockGenerate(input: DraftPrompt): string {
  const persona = input.persona;
  const hook = persona?.hookStyle || "한 줄로 핵심부터";
  const voice = persona?.sentenceStyle || "짧은 문장, 과장 없는 말투";
  const concept = persona?.concept || "브랜드";
  const topic = persona?.coreTopics[0] || "오늘 전할 이야기";
  const excerpt = input.source.replace(/\s+/g, " ").slice(0, 180);
  const cta = persona?.ctaPattern || "필요하면 저장해 두세요.";
  return [`${hook}.`, ``, `${concept}의 시선으로 본 ${topic}. ${voice}`, ``, input.sourceType === "link" ? `참고한 내용: ${excerpt}` : excerpt, ``, input.instructions ? `반영한 요청: ${input.instructions}` : "필요한 말만 남겼습니다.", cta].join("\n");
}

async function liveGenerate(provider: "openrouter" | "openai", prompt: string): Promise<string> {
  const env = getEnv();
  const url = provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
  const key = provider === "openrouter" ? env.OPENROUTER_API_KEY : env.OPENAI_API_KEY;
  const model = provider === "openrouter" ? env.OPENROUTER_MODEL : "gpt-4o-mini";
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: "system", content: "한국어 SNS 초안만 출력합니다." },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!response.ok) throw new Error("언어 모델 요청에 실패했습니다.");
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const text = body.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("언어 모델이 빈 초안을 반환했습니다.");
  return text;
}
