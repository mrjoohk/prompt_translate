/**
 * IF-05: LLM Backend — Integration Module
 *
 * Public entry-point for all Ollama interactions.
 * Orchestrates: UF-18 (health) → UF-17 (model) → UF-16 (generate)
 *
 * REQ links: (infrastructure dependency for REQ-001, 003, 006)
 *
 * Acceptance Criteria:
 *   - AC-1: Returns generated text string on success
 *   - AC-2: Raises descriptive error when Ollama is unreachable
 *   - AC-3: Raises descriptive error when model is not found locally
 *   - AC-4: Respects timeout of 60 000 ms
 */

import { HealthStatus, OllamaModel, LLMParams } from "../types";
import { ollamaGenerate } from "../llm/ollamaClient";
import { listModels, isModelAvailable, recommendModel } from "../llm/modelManager";
import { checkOllamaHealth } from "../llm/healthCheck";

// ─── Public types ────────────────────────────────────────────

export interface IF05GenerateInput {
  /** Ollama server URL. */
  baseUrl: string;
  /** Model name (e.g. "qwen2.5:7b"). */
  model: string;
  /** Full prompt string to send to the LLM. */
  prompt: string;
  /** Generation parameters. */
  params: LLMParams;
  /**
   * If true, verify Ollama health before generating.
   * Set false for hot-path calls after a warm-up health check.
   * Default: false
   */
  preflight?: boolean;
}

export interface IF05GenerateOutput {
  /** Raw text response from the model. */
  text: string;
  /** Wall-clock generation time in ms. */
  latencyMs: number;
  /** Health status (populated only when preflight=true). */
  health?: HealthStatus;
}

export interface IF05StatusOutput {
  health: HealthStatus;
  availableModels: OllamaModel[];
  recommendedModel: string | null;
}

// ─── Integration Error ───────────────────────────────────────

export class IF05Error extends Error {
  constructor(message: string) {
    super(`[IF-05] ${message}`);
    this.name = "IF05Error";
  }
}

// ─── Entry Point — Generate ──────────────────────────────────

/**
 * runIF05Generate — Send a prompt to Ollama and return the response.
 *
 * Integrates: [UF-18 health check (optional)] → UF-16 (ollamaGenerate)
 *
 * @param input  IF05GenerateInput
 * @returns      IF05GenerateOutput with text and latency
 * @throws       IF05Error if Ollama is down, model missing, or timeout
 *
 * @example
 * const { text } = await runIF05Generate({
 *   baseUrl: "http://localhost:11434",
 *   model: "qwen2.5:7b",
 *   prompt: "Translate to English: 안녕하세요",
 *   params: { temperature: 0.1, maxTokens: 512 },
 *   preflight: true,
 * });
 */
export async function runIF05Generate(input: IF05GenerateInput): Promise<IF05GenerateOutput> {
  const { baseUrl, model, prompt, params, preflight = false } = input;

  // ── Guard ──────────────────────────────────────────────────
  if (!baseUrl) throw new IF05Error("baseUrl is required");
  if (!model)   throw new IF05Error("model is required");
  if (!prompt || prompt.trim() === "") throw new IF05Error("prompt must not be empty");

  // ── Optional preflight health check (UF-18) ───────────────
  let health: HealthStatus | undefined;
  if (preflight) {
    health = await checkOllamaHealth(baseUrl, model);
    if (health.status !== "ok") {
      throw new IF05Error(
        health.errorMessage ??
          `Ollama is not reachable at ${baseUrl}. Run: ollama serve`
      );
    }
    if (!health.modelLoaded) {
      throw new IF05Error(
        `Model "${model}" is not available locally. Run: ollama pull ${model}`
      );
    }
  }

  // ── UF-16: Ollama Generate ────────────────────────────────
  const start = Date.now();
  let text: string;
  try {
    text = await ollamaGenerate(baseUrl, {
      model,
      prompt,
      stream: false,
      options: {
        temperature: params.temperature,
        num_predict: params.maxTokens,
      },
    });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("not found")) {
      throw new IF05Error(`Model "${model}" not found. Run: ollama pull ${model}`);
    }
    if (msg.includes("timed out")) {
      throw new IF05Error(`Request timed out after 60 000ms. Consider a smaller model.`);
    }
    throw new IF05Error(`Generation failed: ${msg}`);
  }

  const latencyMs = Date.now() - start;

  // ── Postcondition ──────────────────────────────────────────
  if (!text || text.trim() === "") {
    throw new IF05Error("Postcondition FAIL: model returned empty response");
  }

  return { text, latencyMs, health };
}

// ─── Entry Point — Status ─────────────────────────────────────

/**
 * runIF05Status — Query Ollama health + available models + recommendation.
 *
 * Integrates: UF-18 (checkOllamaHealth) → UF-17 (listModels + recommendModel)
 *
 * @param baseUrl  Ollama server URL.
 * @param model    Model name to check availability for.
 * @returns        IF05StatusOutput
 */
export async function runIF05Status(
  baseUrl: string,
  model: string
): Promise<IF05StatusOutput> {
  const [health, availableModels, recommendedModel] = await Promise.all([
    checkOllamaHealth(baseUrl, model),
    listModels(baseUrl).catch(() => [] as OllamaModel[]),
    recommendModel(baseUrl).catch(() => null),
  ]);

  return { health, availableModels, recommendedModel };
}
