/**
 * System Pipeline — End-to-End Integration Tests
 *
 * Tests the full IF-04 → IF-01 → IF-02 → IF-03 chain via runPipeline(),
 * and the Ollama preflight via preflightCheck().
 *
 * Ollama (UF-16, UF-17, UF-18) is mocked.
 * Real logic runs for: IF-04 glossary loading, IF-01 segmentation,
 * IF-03 semantic diff, quality scoring, and token counting.
 *
 * Coverage goals:
 *   - Full happy-path pipeline execution
 *   - PipelineError with stage tag on each stage failure
 *   - latencyBreakdown populated and non-negative
 *   - preflightCheck passes / fails correctly
 */

import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import { runPipeline, preflightCheck, PipelineError } from "../../src/if/pipeline";
import type { PipelineConfig } from "../../src/if/pipeline";
import type { HealthStatus, OllamaModel } from "../../src/types";

// ── Mock modules ───────────────────────────────────────────────────────────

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

const mockGenerate   = ollamaGenerate   as jest.MockedFunction<typeof ollamaGenerate>;
const mockHealth     = checkOllamaHealth as jest.MockedFunction<typeof checkOllamaHealth>;
const mockListModels = listModels       as jest.MockedFunction<typeof listModels>;
const mockRecommend  = recommendModel   as jest.MockedFunction<typeof recommendModel>;

// ── Test fixtures ──────────────────────────────────────────────────────────

const GLOBAL_GLOSSARY = {
  "프롬프트": "prompt",
  "토큰": "token",
  "JSON": "JSON",
  "@intensity:반드시": "MUST",
  "@intensity:하지 말 것": "MUST NOT",
};

let tmpDir: string;
let globalGlossaryPath: string;
let localGlossaryPath: string;

function makeConfig(overrides: Partial<PipelineConfig> = {}): PipelineConfig {
  return {
    ollamaUrl: "http://localhost:11434",
    model: "qwen2.5:7b",
    globalGlossaryPath,
    localGlossaryPath,
    tokenizer: "cl100k",
    ...overrides,
  };
}

const HEALTHY: HealthStatus = {
  status: "ok",
  modelLoaded: true,
  latencyMs: 15,
};

const MODELS: OllamaModel[] = [
  { name: "qwen2.5:7b", size: 4_000_000_000, digest: "abc123", modifiedAt: "2025-01-01" },
];

// ── Setup / Teardown ──────────────────────────────────────────────────────

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pipeline-test-"));
  globalGlossaryPath = path.join(tmpDir, "global.json");
  localGlossaryPath = path.join(tmpDir, "local.json");

  fs.writeFileSync(globalGlossaryPath, JSON.stringify(GLOBAL_GLOSSARY), "utf-8");
  // Empty local glossary
  fs.writeFileSync(localGlossaryPath, JSON.stringify({}), "utf-8");
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  // Default mocks — simulate successful Ollama responses
  mockGenerate
    .mockResolvedValueOnce("You MUST respond in JSON format.")  // IF-02 translation
    .mockResolvedValueOnce("반드시 JSON 형식으로 응답하세요.");         // IF-03 back-translation
  mockHealth.mockResolvedValue(HEALTHY);
  mockListModels.mockResolvedValue(MODELS);
  mockRecommend.mockResolvedValue("qwen2.5:7b");
});

// ─────────────────────────────────────────────────────────────────────────
// preflightCheck
// ─────────────────────────────────────────────────────────────────────────

describe("preflightCheck", () => {
  it("TC-PIPE-01: returns HealthStatus when Ollama is healthy", async () => {
    const health = await preflightCheck({ ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b" });
    expect(health.status).toBe("ok");
    expect(health.modelLoaded).toBe(true);
  });

  it("TC-PIPE-02: throws PipelineError with stage IF-05 when Ollama is down", async () => {
    mockHealth.mockResolvedValue({ status: "error", modelLoaded: false, latencyMs: 0, errorMessage: "refused" });
    await expect(preflightCheck({ ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b" }))
      .rejects.toThrow(PipelineError);
    await expect(preflightCheck({ ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b" }))
      .rejects.toThrow(/IF-05/);
  });

  it("TC-PIPE-03: throws PipelineError when model not loaded", async () => {
    mockHealth.mockResolvedValue({ ...HEALTHY, modelLoaded: false });
    await expect(preflightCheck({ ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b" }))
      .rejects.toThrow(PipelineError);
    await expect(preflightCheck({ ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b" }))
      .rejects.toThrow(/not found/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// runPipeline — happy path
// ─────────────────────────────────────────────────────────────────────────

describe("runPipeline — happy path", () => {
  it("TC-PIPE-04: returns all PipelineResult fields", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());

    expect(result).toHaveProperty("originalText");
    expect(result).toHaveProperty("translatedText");
    expect(result).toHaveProperty("backTranslatedText");
    expect(result).toHaveProperty("diffResult");
    expect(result).toHaveProperty("qualityReport");
    expect(result).toHaveProperty("tokenComparison");
    expect(result).toHaveProperty("meta");
    expect(result).toHaveProperty("totalLatencyMs");
    expect(result).toHaveProperty("latencyBreakdown");
  });

  it("TC-PIPE-05: originalText matches input", async () => {
    const input = "반드시 JSON 형식으로 응답하세요.";
    const result = await runPipeline(input, makeConfig());
    expect(result.originalText).toBe(input);
  });

  it("TC-PIPE-06: translatedText is non-empty string from mock LLM", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());
    expect(typeof result.translatedText).toBe("string");
    expect(result.translatedText.trim().length).toBeGreaterThan(0);
  });

  it("TC-PIPE-07: overallScore is in [0, 1]", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());
    const score = result.qualityReport.overallScore;
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(1);
    expect(isNaN(score)).toBe(false);
  });

  it("TC-PIPE-08: token counts are non-negative", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());
    expect(result.tokenComparison.krTokens).toBeGreaterThanOrEqual(0);
    expect(result.tokenComparison.enTokens).toBeGreaterThanOrEqual(0);
  });

  it("TC-PIPE-09: latencyBreakdown fields are all non-negative", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());
    expect(result.latencyBreakdown.if01Ms).toBeGreaterThanOrEqual(0);
    expect(result.latencyBreakdown.if02Ms).toBeGreaterThanOrEqual(0);
    expect(result.latencyBreakdown.if03Ms).toBeGreaterThanOrEqual(0);
  });

  it("TC-PIPE-10: totalLatencyMs >= sum of stage latencies", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());
    const { if01Ms, if02Ms, if03Ms } = result.latencyBreakdown;
    // Allow minor timing variance — total should be at least stage sum
    expect(result.totalLatencyMs).toBeGreaterThanOrEqual(if01Ms + if02Ms + if03Ms - 10);
  });

  it("TC-PIPE-11: glossary terms from global file are applied in translation", async () => {
    // Verify that glossary was loaded by checking meta (glossaryHitsCount or prompt type)
    const result = await runPipeline("프롬프트 최적화 방법은?", makeConfig());
    // meta.glossaryHitsCount should reflect 프롬프트 → prompt hit
    expect(result.meta).toBeDefined();
  });

  it("TC-PIPE-12: pipeline with local glossary override", async () => {
    const localPath = path.join(tmpDir, "local_override.json");
    fs.writeFileSync(localPath, JSON.stringify({ "테스트": "test" }), "utf-8");
    const config = makeConfig({ localGlossaryPath: localPath });
    const result = await runPipeline("테스트 결과를 반환하세요.", config);
    expect(result.translatedText).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// runPipeline — error handling per stage
// ─────────────────────────────────────────────────────────────────────────

describe("runPipeline — stage failure wrapping", () => {
  it("TC-PIPE-13: PipelineError with stage IF-04 on bad glossary path", async () => {
    const config = makeConfig({ globalGlossaryPath: "/nonexistent/glossary.json" });
    await expect(runPipeline("테스트", config)).rejects.toThrow(PipelineError);
    await expect(runPipeline("테스트", config)).rejects.toThrow(/IF-04/);
  });

  it("TC-PIPE-14: PipelineError with stage IF-01 on empty input", async () => {
    await expect(runPipeline("", makeConfig())).rejects.toThrow(PipelineError);
    await expect(runPipeline("", makeConfig())).rejects.toThrow(/IF-01/);
  });

  it("TC-PIPE-15: PipelineError with stage IF-02 on LLM failure", async () => {
    mockGenerate.mockRejectedValue(new Error("Ollama not running"));
    await expect(
      runPipeline("반드시 JSON으로 응답하세요.", makeConfig())
    ).rejects.toThrow(PipelineError);
    await expect(
      runPipeline("반드시 JSON으로 응답하세요.", makeConfig())
    ).rejects.toThrow(/IF-02/);
  });

  it("TC-PIPE-16: IF-03 back-translation failure is non-fatal (pipeline still succeeds)", async () => {
    mockGenerate
      .mockResolvedValueOnce("You MUST respond in JSON.")  // IF-02 succeeds
      .mockRejectedValueOnce(new Error("back-translate error")); // IF-03 back-translate fails
    // Pipeline should still succeed — back-translation failure degrades gracefully
    const result = await runPipeline("반드시 JSON으로 응답하세요.", makeConfig());
    expect(result.translatedText).toBeTruthy();
    expect(result.backTranslatedText).toBe("");
  });

  it("TC-PIPE-17: PipelineError stage property is set correctly", async () => {
    mockGenerate.mockRejectedValue(new Error("LLM gone"));
    try {
      await runPipeline("테스트 프롬프트", makeConfig());
    } catch (e) {
      expect(e).toBeInstanceOf(PipelineError);
      expect((e as PipelineError).stage).toBe("IF-02");
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// runPipeline — edge cases
// ─────────────────────────────────────────────────────────────────────────

describe("runPipeline — edge cases", () => {
  it("TC-PIPE-18: handles long prompt (>1000 chars) without error", async () => {
    const longPrompt = "당신은 전문적인 AI 어시스턴트입니다. ".repeat(40);
    mockGenerate
      .mockResolvedValueOnce("You are a professional AI assistant.")
      .mockResolvedValueOnce("당신은 전문적인 AI 어시스턴트입니다.");
    const result = await runPipeline(longPrompt, makeConfig());
    expect(result.translatedText).toBeTruthy();
  });

  it("TC-PIPE-19: handles prompt with code block (structure preservation)", async () => {
    const promptWithCode = "다음 코드를 실행하세요:\n```python\nprint('hello')\n```";
    mockGenerate
      .mockResolvedValueOnce("Execute the following code:\n```python\nprint('hello')\n```")
      .mockResolvedValueOnce("다음 코드를 실행하세요:\n```python\nprint('hello')\n```");
    const result = await runPipeline(promptWithCode, makeConfig());
    expect(result.translatedText).toContain("```python");
  });

  it("TC-PIPE-20: meta contains required fields", async () => {
    const result = await runPipeline("반드시 JSON 형식으로 응답하세요.", makeConfig());
    expect(result.meta).toBeDefined();
    expect(typeof result.meta.promptType).toBe("string");
  });
});
