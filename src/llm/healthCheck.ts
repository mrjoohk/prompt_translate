/**
 * IF-05: LLM Backend
 * UF-18 — Health Checker
 */

import { HealthStatus } from "../types";
import { isModelAvailable } from "./modelManager";

/**
 * UF-18 — Verify Ollama server connectivity and model availability.
 *
 * @param baseUrl    Ollama server URL.
 * @param modelName  Model name to check availability for.
 * @returns          HealthStatus object with connectivity and model info.
 *
 * @example
 * const h = await checkOllamaHealth("http://localhost:11434", "qwen2.5:7b");
 * if (h.status !== "ok") { showErrorMessage(h.errorMessage!); }
 */
export async function checkOllamaHealth(
  baseUrl: string,
  modelName: string
): Promise<HealthStatus> {
  const start = Date.now();
  try {
    // Ping /api/version — lightweight endpoint
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/version`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return { status: "error", modelLoaded: false, errorMessage: `HTTP ${res.status}` };
    }
    const latencyMs = Date.now() - start;
    const modelLoaded = await isModelAvailable(baseUrl, modelName);
    return { status: "ok", modelLoaded, latencyMs };
  } catch (e) {
    return {
      status: "error",
      modelLoaded: false,
      errorMessage: `Cannot connect to Ollama at ${baseUrl}. Is it running? (ollama serve)`,
    };
  }
}
