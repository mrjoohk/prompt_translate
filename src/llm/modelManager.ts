/**
 * IF-05: LLM Backend
 * UF-17 — Model Manager
 */

import { OllamaModel } from "../types";

/**
 * UF-17 — List all locally available Ollama models.
 *
 * @param baseUrl  Ollama server URL.
 * @returns        Array of available model descriptors, sorted by name.
 * @throws         Error if Ollama is unreachable.
 */
export async function listModels(baseUrl: string): Promise<OllamaModel[]> {
  const url = `${baseUrl.replace(/\/$/, "")}/api/tags`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`listModels: HTTP ${res.status}`);
  const json = (await res.json()) as { models: OllamaModel[] };
  return (json.models ?? []).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * UF-17 — Check whether a specific model is available locally.
 *
 * @param baseUrl    Ollama server URL.
 * @param modelName  Model name, e.g. "qwen2.5:7b".
 * @returns          true if the model is available.
 */
export async function isModelAvailable(
  baseUrl: string,
  modelName: string
): Promise<boolean> {
  const models = await listModels(baseUrl);
  return models.some((m) => m.name === modelName || m.name === `${modelName}:latest`);
}

/**
 * UF-17 — Get a recommended model from the available list.
 *
 * Preference order: qwen2.5:14b > qwen2.5:7b > gemma2:9b > llama3.1:8b > first available.
 */
export async function recommendModel(baseUrl: string): Promise<string | null> {
  const preferred = ["qwen2.5:14b", "qwen2.5:7b", "gemma2:9b", "llama3.1:8b"];
  const models = await listModels(baseUrl);
  const names = models.map((m) => m.name);
  for (const pref of preferred) {
    if (names.includes(pref)) return pref;
  }
  return names[0] ?? null;
}
