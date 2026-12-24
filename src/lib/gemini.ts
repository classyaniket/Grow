import { isMock } from "./crypto";

export interface GeminiResult {
  text: string;
  model: string;
  mock: boolean;
}

export async function geminiGenerate(opts: { system: string; prompt: string; model?: string; mockFallback: string; maxTokens?: number }): Promise<GeminiResult> {
  const key = process.env.GEMINI_API_KEY || "";
  const primary = opts.model || process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite";
  if (isMock() || !key) {
    return { text: opts.mockFallback, model: "mock", mock: true };
  }
  const models = Array.from(new Set([primary, process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite", "gemini-3.5-flash-lite"].filter(Boolean)));
  let lastErr = "";
  for (const model of models) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: opts.system }] },
          contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: opts.maxTokens || 2048 },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        lastErr = data?.error?.message || `HTTP ${res.status}`;
        // On quota or model errors, try the next model.
        if (res.status === 429 || res.status === 404 || res.status === 400 || res.status === 503) continue;
        break;
      }
      const text = (data.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || "").join("").trim();
      if (text) return { text, model, mock: false };
      lastErr = "Gemini returned an empty answer.";
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`Gemini failed: ${lastErr}`);
}
