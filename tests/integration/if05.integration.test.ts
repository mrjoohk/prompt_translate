/**
 * IF-05 LLM Backend — Integration Tests
 *
 * Tests the full UF-18 → UF-17 → UF-16 chain via runIF05Generate() and runIF05Status().
 * All Ollama network calls are mocked (ollamaClient, modelManager, healthCheck).
 *
 * Coverage:
 *   AC-1: Returns generated text string on success
 *   AC-2: Raises descriptive error when Ollama is unreachable
 *   AC-3: Raises descriptive error when model is not found locally
 *   AC-4: Timeout error surfaces with readable message
 */

import {
  runIF05Generate,
  runIF05Status,
  IF05Error,
} from "../../src/if/if05LlmBackend";
import type { IF05GenerateInput } from "../../src/if/if05LlmBackend";
import type { HealthStatus, OllamaModel } from "../../src/types";

// ── Mock modules ──────────────────────────────────────────────────────────

jest.mock("../../src/llm/ollamaClient", () => ({
  ollamaGenerate: jest.fn(),
}));
jest.mock("../../src/llm/healthCheck", () => ({
  checkOllamaHealth: jest.fn(),
}));
jest.mock("../../src/llm/modelManager", () => ({
  listModels: jest.fn(),
  isModelAvailable: jest.fn(),
  recommendModel: jest.fn(),
}));

import { ollamaGenerate } from "../../src/llm/ollamaClient";
import { checkOllamaHealth } from "../../src/llm/healthCheck";
import { listModels, recommendModel } from "../../src/llm/modelManager";

const mockGenerate    = ollamaGenerate    as jest.MockedFunction<typeof ollamaGenerate>;
const mockHealth      = checkOllamaHealth as jest.MockedFunction<typeof checkOllamaHealth>;
const mockListModels  = listModels        as jest.MockedFunction<typeof listModels>;
const mockRecommend   = recommendModel    as jest.MockedFunction<typeof recommendModel>;

// ── Helpers ───────────────────────────────────────────────────────────────

const HEALTHY: HealthStatus = {
  status: "ok",
  modelLoaded: true,
  latencyMs: 20,
};

const UNHEALTHY: HealthStatus = {
  status: "error",
  modelLoaded: false,
  latencyMs: 0,
  errorMessage: "Connection refused",
};

const MODELS: OllamaModel[] = [
  { name: "qwen2.5:7b", size: 4_000_000_000, digest: "abc123", modifiedAt: "2025-01-01" },
];

function makeGenerateInput(overrides: Partial<IF05GenerateInput> = {}): IF05GenerateInput {
  return {
    baseUrl: "http://localhost:11434",
    model: "qwen2.5:7b",
    prompt: "Translate to English: 안녕하세요",
    params: { temperature: 0.1, maxTokens: 512 },
    preflight: false,
    ...overrides,
  };
}

// ── Setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  mockGenerate.mockResolvedValue("Hello.");
  mockHealth.mockResolvedValue(HEALTHY);
  mockListModels.mockResolvedValue(MODELS);
  mockRecommend.mockResolvedValue("qwen2.5:7b");
});

// ─────────────────────────────────────────────────────────────────────────
// runIF05Generate — happy path
// ─────────────────────────────────────────────────────────────────────────

describe("IF-05 runIF05Generate — happy path", () => {
  it("TC-IF05-01: returns text and latencyMs on success — AC-1", async () => {
    const result = await runIF05Generate(makeGenerateInput());
    expect(result.text).toBe("Hello.");
    expect(typeof result.latencyMs).toBe("number");
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("TC-IF05-02: health is undefined when preflight=false", async () => {
    const result = await runIF05Generate(makeGenerateInput({ preflight: false }));
    expect(result.health).toBeUndefined();
  });

  it("TC-IF05-03: health is populated when preflight=true", async () => {
    const result = await runIF05Generate(makeGenerateInput({ preflight: true }));
    expect(result.health).toBeDefined();
    expect(result.health!.status).toBe("ok");
  });

  it("TC-IF05-04: passes correct model and prompt to ollamaGenerate", async () => {
    await runIF05Generate(makeGenerateInput({ prompt: "Say hello", model: "llama3:8b" }));
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    const [, req] = mockGenerate.mock.calls[0];
    expect(req.model).toBe("llama3:8b");
    expect(req.prompt).toBe("Say hello");
  });

  it("TC-IF05-05: passes temperature and maxTokens to ollamaGenerate", async () => {
    await runIF05Generate(makeGenerateInput({ params: { temperature: 0.5, maxTokens: 1024 } }));
    const [, req] = mockGenerate.mock.calls[0];
    expect(req.options?.temperature).toBe(0.5);
    expect(req.options?.num_predict).toBe(1024);
  });

  it("TC-IF05-06: preflight skips health check when false (checkOllamaHealth not called)", async () => {
    await runIF05Generate(makeGenerateInput({ preflight: false }));
    expect(mockHealth).not.toHaveBeenCalled();
  });

  it("TC-IF05-07: preflight calls health check when true", async () => {
    await runIF05Generate(makeGenerateInput({ preflight: true }));
    expect(mockHealth).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// runIF05Generate — error cases
// ─────────────────────────────────────────────────────────────────────────

describe("IF-05 runIF05Generate — error cases", () => {
  it("TC-IF05-08: throws IF05Error on empty prompt", async () => {
    await expect(runIF05Generate(makeGenerateInput({ prompt: "" }))).rejects.toThrow(IF05Error);
    await expect(runIF05Generate(makeGenerateInput({ prompt: "   " }))).rejects.toThrow(IF05Error);
  });

  it("TC-IF05-09: throws IF05Error on missing baseUrl", async () => {
    await expect(runIF05Generate(makeGenerateInput({ baseUrl: "" }))).rejects.toThrow(IF05Error);
  });

  it("TC-IF05-10: throws IF05Error on missing model", async () => {
    await expect(runIF05Generate(makeGenerateInput({ model: "" }))).rejects.toThrow(IF05Error);
  });

  it("TC-IF05-11: throws IF05Error when Ollama unreachable (preflight=true) — AC-2", async () => {
    mockHealth.mockResolvedValue(UNHEALTHY);
    await expect(
      runIF05Generate(makeGenerateInput({ preflight: true }))
    ).rejects.toThrow(IF05Error);
    await expect(
      runIF05Generate(makeGenerateInput({ preflight: true }))
    ).rejects.toThrow(/Connection refused/);
  });

  it("TC-IF05-12: throws IF05Error when model not loaded (preflight=true) — AC-3", async () => {
    mockHealth.mockResolvedValue({ ...HEALTHY, modelLoaded: false });
    await expect(
      runIF05Generate(makeGenerateInput({ preflight: true }))
    ).rejects.toThrow(IF05Error);
    await expect(
      runIF05Generate(makeGenerateInput({ preflight: true }))
    ).rejects.toThrow(/not available locally/);
  });

  it("TC-IF05-13: wraps 'not found' error from ollamaGenerate — AC-3", async () => {
    mockGenerate.mockRejectedValue(new Error("model not found"));
    await expect(runIF05Generate(makeGenerateInput())).rejects.toThrow(IF05Error);
    await expect(runIF05Generate(makeGenerateInput())).rejects.toThrow(/not found/);
  });

  it("TC-IF05-14: wraps timeout error from ollamaGenerate — AC-4", async () => {
    mockGenerate.mockRejectedValue(new Error("request timed out"));
    await expect(runIF05Generate(makeGenerateInput())).rejects.toThrow(IF05Error);
    await expect(runIF05Generate(makeGenerateInput())).rejects.toThrow(/timed out/);
  });

  it("TC-IF05-15: throws IF05Error if model returns empty text", async () => {
    mockGenerate.mockResolvedValue("   ");
    await expect(runIF05Generate(makeGenerateInput())).rejects.toThrow(IF05Error);
    await expect(runIF05Generate(makeGenerateInput())).rejects.toThrow(/empty response/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// runIF05Status
// ─────────────────────────────────────────────────────────────────────────

describe("IF-05 runIF05Status", () => {
  it("TC-IF05-16: returns health, availableModels, recommendedModel", async () => {
    const result = await runIF05Status("http://localhost:11434", "qwen2.5:7b");
    expect(result.health.status).toBe("ok");
    expect(Array.isArray(result.availableModels)).toBe(true);
    expect(result.availableModels).toHaveLength(1);
    expect(result.recommendedModel).toBe("qwen2.5:7b");
  });

  it("TC-IF05-17: health is 'error' when Ollama is down", async () => {
    mockHealth.mockResolvedValue(UNHEALTHY);
    const result = await runIF05Status("http://localhost:11434", "qwen2.5:7b");
    expect(result.health.status).toBe("error");
  });

  it("TC-IF05-18: availableModels is empty array when listModels fails", async () => {
    mockListModels.mockRejectedValue(new Error("network error"));
    const result = await runIF05Status("http://localhost:11434", "qwen2.5:7b");
    expect(result.availableModels).toEqual([]);
  });

  it("TC-IF05-19: recommendedModel is null when recommendModel fails", async () => {
    mockRecommend.mockRejectedValue(new Error("no models"));
    const result = await runIF05Status("http://localhost:11434", "qwen2.5:7b");
    expect(result.recommendedModel).toBeNull();
  });

  it("TC-IF05-20: all three UF calls run (health + listModels + recommendModel)", async () => {
    await runIF05Status("http://localhost:11434", "qwen2.5:7b");
    expect(mockHealth).toHaveBeenCalledTimes(1);
    expect(mockListModels).toHaveBeenCalledTimes(1);
    expect(mockRecommend).toHaveBeenCalledTimes(1);
  });
});
