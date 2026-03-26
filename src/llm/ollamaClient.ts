/**
 * IF-05: LLM Backend
 * UF-16 — Ollama Client
 */

import { OllamaGenerateRequest, OllamaGenerateResponse } from "../types";

const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * UF-16 — Send a generation request to Ollama and return the full response text.
 *
 * Uses the non-streaming /api/generate endpoint.
 * Retries once on connection error.
 *
 * @param baseUrl   Ollama server URL (e.g. "http://localhost:11434").
 * @param request   Generation request parameters.
 * @param timeoutMs Request timeout in ms (default 60 000).
 * @returns         Generated response text from the model.
 * @throws          Error on timeout, model-not-found, or unexpected HTTP status.
 *
 * @example
 * const text = await ollamaGenerate("http://localhost:11434", {
 *   model: "qwen2.5:7b",
 *   prompt: "Translate to English: 안녕하세요",
 *   stream: false,
 * });
 */
export async function ollamaGenerate(
  baseUrl: string,
  request: OllamaGenerateRequest,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<string> {
  if (!baseUrl) throw new Error("ollamaGenerate: baseUrl is required");
  if (!request.model) throw new Error("ollamaGenerate: model is required");
  if (!request.prompt) throw new Error("ollamaGenerate: prompt is required");

  const url = `${baseUrl.replace(/\/$/, "")}/api/generate`;
  const body = JSON.stringify({ ...request, stream: false });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let attempt = 0;
  while (attempt < 2) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (res.status === 404) {
        throw new Error(
          `Model "${request.model}" not found. Run: ollama pull ${request.model}`
        );
      }
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Ollama HTTP ${res.status}: ${errText}`);
      }

      const json = (await res.json()) as OllamaGenerateResponse;
      return json.response ?? "";
    } catch (err) {
      attempt++;
      if (attempt >= 2) {
        clearTimeout(timer);
        const msg = (err as Error).message;
        if (msg.includes("abort")) {
          throw new Error(`Ollama request timed out after ${timeoutMs}ms`);
        }
        throw new Error(`Ollama request failed: ${msg}`);
      }
      // Brief pause before retry
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  throw new Error("ollamaGenerate: unexpected exit from retry loop");
}
