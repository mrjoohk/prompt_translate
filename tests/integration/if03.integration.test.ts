/**
 * IF-03 CrossCheck & Reporting — Integration Tests
 *
 * Tests the full UF-09 → UF-10 → (UF-11 ∥ UF-12) chain via runIF03CrossCheck().
 * Ollama (UF-09) is mocked; UF-10/UF-11/UF-12 run against real logic.
 *
 * Coverage:
 *   AC-1: Back-translation produced alongside original
 *   AC-2: Diff highlights computed; all quality score fields populated
 *   AC-3: Token counts and savings % always present
 *   AC-4: overallScore ∈ [0, 1] (never null, never NaN)
 */

import { runIF03CrossCheck, assertIF03Postcondition, IF03Error } from "../../src/if/if03CrossCheck";
import type { IF03Input } from "../../src/if/if03CrossCheck";
import type { Glossary } from "../../src/types";

// ── Mock Ollama client ─────────────────────────────────────────────────────
jest.mock("../../src/llm/ollamaClient", () => ({
  ollamaGenerate: jest.fn(),
}));

import { ollamaGenerate } from "../../src/llm/ollamaClient";
const mockGenerate = ollamaGenerate as jest.MockedFunction<typeof ollamaGenerate>;

// ── Test helpers ──────────────────────────────────────────────────────────

function makeGlossary(entries: Record<string, string> = {}): Glossary {
  return new Map(Object.entries(entries));
}

function makeInput(overrides: Partial<IF03Input> = {}): IF03Input {
  return {
    originalText: "반드시 JSON 형식으로 응답하세요.",
    translatedText: "You MUST respond in JSON format.",
    glossary: makeGlossary({ "JSON": "JSON", "프롬프트": "prompt" }),
    ollamaUrl: "http://localhost:11434",
    model: "qwen2.5:7b",
    tokenizer: "cl100k",
    ...overrides,
  };
}

// ── Setup / Teardown ──────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  // Default: back-translation succeeds
  mockGenerate.mockResolvedValue("반드시 JSON 형식으로 응답하세요.");
});

// ─────────────────────────────────────────────────────────────────────────
// Test Cases
// ─────────────────────────────────────────────────────────────────────────

describe("IF-03 runIF03CrossCheck — happy path", () => {
  it("TC-IF03-01: returns all required output fields", async () => {
    const result = await runIF03CrossCheck(makeInput());

    expect(result).toHaveProperty("backTranslatedText");
    expect(result).toHaveProperty("diffResult");
    expect(result).toHaveProperty("qualityReport");
    expect(result).toHaveProperty("tokenComparison");
    expect(result).toHaveProperty("crossCheckLatencyMs");
  });

  it("TC-IF03-02: backTranslatedText matches mock LLM response", async () => {
    mockGenerate.mockResolvedValue("꼭 JSON 형식으로 응답하세요.");
    const result = await runIF03CrossCheck(makeInput());
    expect(result.backTranslatedText).toBe("꼭 JSON 형식으로 응답하세요.");
  });

  it("TC-IF03-03: overallScore is in [0, 1] — AC-4", async () => {
    const result = await runIF03CrossCheck(makeInput());
    const score = result.qualityReport.overallScore;
    expect(typeof score).toBe("number");
    expect(isNaN(score)).toBe(false);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(1);
  });

  it("TC-IF03-04: token counts are non-negative integers — AC-3", async () => {
    const result = await runIF03CrossCheck(makeInput());
    expect(result.tokenComparison.krTokens).toBeGreaterThanOrEqual(0);
    expect(result.tokenComparison.enTokens).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(result.tokenComparison.krTokens)).toBe(true);
    expect(Number.isInteger(result.tokenComparison.enTokens)).toBe(true);
  });

  it("TC-IF03-05: savingsPct is a finite number", async () => {
    const result = await runIF03CrossCheck(makeInput());
    expect(typeof result.tokenComparison.savingsPct).toBe("number");
    expect(isFinite(result.tokenComparison.savingsPct)).toBe(true);
  });

  it("TC-IF03-06: diffResult has highlights array — AC-2", async () => {
    const result = await runIF03CrossCheck(makeInput());
    expect(Array.isArray(result.diffResult.highlights)).toBe(true);
  });

  it("TC-IF03-07: crossCheckLatencyMs is positive number", async () => {
    const result = await runIF03CrossCheck(makeInput());
    expect(result.crossCheckLatencyMs).toBeGreaterThanOrEqual(0);
  });

  it("TC-IF03-08: qualityReport has all scoring dimensions populated — AC-2", async () => {
    const result = await runIF03CrossCheck(makeInput());
    const report = result.qualityReport;
    expect(typeof report.glossaryPreservation).toBe("number");
    expect(typeof report.intensityAccuracy).toBe("number");
    expect(typeof report.structurePreservation).toBe("number");
    expect(typeof report.semanticFidelity).toBe("number");
    expect(typeof report.overallScore).toBe("number");
  });

  it("TC-IF03-09: o200k tokenizer also produces valid token counts", async () => {
    const result = await runIF03CrossCheck(makeInput({ tokenizer: "o200k" }));
    expect(result.tokenComparison.krTokens).toBeGreaterThanOrEqual(0);
    expect(result.tokenComparison.enTokens).toBeGreaterThanOrEqual(0);
  });

  it("TC-IF03-10: back-translation failure degrades gracefully — non-fatal", async () => {
    mockGenerate.mockRejectedValue(new Error("Connection refused"));
    // Should NOT throw — back-translation failure is non-fatal
    const result = await runIF03CrossCheck(makeInput());
    expect(result.backTranslatedText).toBe("");
    // Quality scoring must still succeed despite empty back-translation
    expect(result.qualityReport.overallScore).toBeGreaterThanOrEqual(0);
    expect(result.qualityReport.overallScore).toBeLessThanOrEqual(1);
  });
});

describe("IF-03 runIF03CrossCheck — input validation", () => {
  it("TC-IF03-11: throws IF03Error on empty originalText", async () => {
    await expect(
      runIF03CrossCheck(makeInput({ originalText: "" }))
    ).rejects.toThrow(IF03Error);
    await expect(
      runIF03CrossCheck(makeInput({ originalText: "" }))
    ).rejects.toThrow(/originalText must not be empty/);
  });

  it("TC-IF03-12: throws IF03Error on whitespace-only originalText", async () => {
    await expect(
      runIF03CrossCheck(makeInput({ originalText: "   \n\t" }))
    ).rejects.toThrow(IF03Error);
  });

  it("TC-IF03-13: throws IF03Error on empty translatedText", async () => {
    await expect(
      runIF03CrossCheck(makeInput({ translatedText: "" }))
    ).rejects.toThrow(IF03Error);
    await expect(
      runIF03CrossCheck(makeInput({ translatedText: "" }))
    ).rejects.toThrow(/translatedText must not be empty/);
  });

  it("TC-IF03-14: throws IF03Error on whitespace-only translatedText", async () => {
    await expect(
      runIF03CrossCheck(makeInput({ translatedText: "   " }))
    ).rejects.toThrow(IF03Error);
  });
});

describe("IF-03 assertIF03Postcondition", () => {
  it("TC-IF03-15: passes for valid score and positive token counts", () => {
    const report = {
      overallScore: 0.85,
      glossaryPreservation: 1.0,
      intensityAccuracy: 0.9,
      structurePreservation: 1.0,
      semanticFidelity: 0.7,
    };
    const tokens = { krTokens: 12, enTokens: 9, savingsPct: 25 };
    expect(() => assertIF03Postcondition(report, tokens)).not.toThrow();
  });

  it("TC-IF03-16: throws IF03Error when overallScore is NaN", () => {
    const report = {
      overallScore: NaN,
      glossaryPreservation: 1.0,
      intensityAccuracy: 0.9,
      structurePreservation: 1.0,
      semanticFidelity: 0.7,
    };
    const tokens = { krTokens: 12, enTokens: 9, savingsPct: 25 };
    expect(() => assertIF03Postcondition(report, tokens)).toThrow(IF03Error);
  });

  it("TC-IF03-17: throws IF03Error when overallScore > 1", () => {
    const report = {
      overallScore: 1.5,
      glossaryPreservation: 1.0,
      intensityAccuracy: 0.9,
      structurePreservation: 1.0,
      semanticFidelity: 0.7,
    };
    const tokens = { krTokens: 12, enTokens: 9, savingsPct: 25 };
    expect(() => assertIF03Postcondition(report, tokens)).toThrow(IF03Error);
  });

  it("TC-IF03-18: throws IF03Error when token count is negative", () => {
    const report = {
      overallScore: 0.85,
      glossaryPreservation: 1.0,
      intensityAccuracy: 0.9,
      structurePreservation: 1.0,
      semanticFidelity: 0.7,
    };
    const tokens = { krTokens: -1, enTokens: 9, savingsPct: 25 };
    expect(() => assertIF03Postcondition(report, tokens)).toThrow(IF03Error);
    expect(() => assertIF03Postcondition(report, tokens)).toThrow(/non-negative/);
  });
});
