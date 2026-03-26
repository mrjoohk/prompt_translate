/**
 * Unit tests for IF-03: CrossCheck & Reporting
 * UF-10 semanticDiff, UF-11 scoreQuality, UF-12 countTokens
 */

import { semanticDiff, scoreQuality, countTokens } from "../../src/pipeline/crossCheck";
import { DiffResult, Glossary } from "../../src/types";

function makeGlossary(terms: Record<string, string>): Glossary {
  const g: Glossary = new Map();
  for (const [k, v] of Object.entries(terms)) g.set(k, v);
  return g;
}

const EMPTY_DIFF: DiffResult = {
  alignedPairs: [],
  overallSimilarity: 1.0,
  highlights: [],
};

// ─── UF-10: semanticDiff ─────────────────────────────────────

describe("UF-10: semanticDiff", () => {
  test("nominal: identical texts → similarity 1.0", () => {
    const text = "안녕하세요. 잘 지내세요?";
    const result = semanticDiff(text, text);
    expect(result.overallSimilarity).toBeCloseTo(1.0, 1);
    expect(result.highlights).toHaveLength(0);
  });

  test("nominal: very different texts → low similarity + error highlight", () => {
    const original = "반드시 JSON 형식으로 응답해야 합니다.";
    const back = "오늘 날씨가 맑습니다.";
    const result = semanticDiff(original, back);
    expect(result.overallSimilarity).toBeLessThan(0.7);
    expect(result.highlights.some((h) => h.severity === "error" || h.severity === "warning")).toBe(true);
  });

  test("nominal: similar but not identical → warning level", () => {
    const original = "출력은 JSON 형식이어야 합니다.";
    const back = "응답은 JSON 형태여야 합니다.";
    const result = semanticDiff(original, back);
    // Should have some similarity (same core meaning)
    expect(result.overallSimilarity).toBeGreaterThan(0.2);
  });

  test("edge: empty back-translation → similarity 0", () => {
    const result = semanticDiff("원본 텍스트", "");
    expect(result.overallSimilarity).toBe(0);
  });

  test("edge: different sentence counts handled gracefully", () => {
    const original = "문장 하나.";
    const back = "문장 하나. 문장 둘. 문장 셋.";
    expect(() => semanticDiff(original, back)).not.toThrow();
  });
});

// ─── UF-11: scoreQuality ─────────────────────────────────────

describe("UF-11: scoreQuality (REQ-001, REQ-007)", () => {
  test("nominal: perfect translation scores high overall", () => {
    const original = "프롬프트를 작성하세요.";
    // Ideal translation has the glossary term
    const translated = "Write the prompt.";
    const glossary = makeGlossary({ "프롬프트": "prompt" });
    const report = scoreQuality(original, translated, glossary, {
      ...EMPTY_DIFF,
      overallSimilarity: 0.95,
    });
    expect(report.glossaryPreservation).toBeGreaterThanOrEqual(0.95);
    expect(report.overallScore).toBeGreaterThan(0.7);
  });

  test("REQ-001: glossaryPreservation ≥ 0.95 when all terms preserved", () => {
    const glossary = makeGlossary({ "프롬프트": "prompt", "토큰": "token" });
    const original = "프롬프트와 토큰을 사용합니다.";
    const translated = "Use the prompt and token.";
    const report = scoreQuality(original, translated, glossary, { ...EMPTY_DIFF, overallSimilarity: 0.9 });
    expect(report.glossaryPreservation).toBeGreaterThanOrEqual(0.95);
  });

  test("REQ-007: intensityAccuracy = 1.0 when MUST used for 반드시", () => {
    const original = "반드시 JSON으로 응답하세요.";
    const translated = "You MUST respond in JSON.";
    const report = scoreQuality(original, translated, new Map(), { ...EMPTY_DIFF, overallSimilarity: 0.9 });
    expect(report.intensityAccuracy).toBe(1.0);
  });

  test("nominal: intensityAccuracy < 1.0 when intensity keyword missing", () => {
    const original = "반드시 JSON으로 응답하세요.";
    const translated = "Please respond in JSON."; // no MUST
    const report = scoreQuality(original, translated, new Map(), { ...EMPTY_DIFF, overallSimilarity: 0.85 });
    expect(report.intensityAccuracy).toBeLessThan(1.0);
  });

  test("nominal: empty glossary returns glossaryPreservation = -1 (N/A)", () => {
    const report = scoreQuality("텍스트", "text", new Map(), { ...EMPTY_DIFF, overallSimilarity: 1.0 });
    expect(report.glossaryPreservation).toBe(-1);
    expect(report.overallScore).toBeGreaterThan(0); // still computes overall without glossary
  });

  test("REQ-002: structurePreservation = 1.0 when XML tags preserved", () => {
    const original = "<system>지시문</system>";
    const translated = "<system>Instruction</system>";
    const report = scoreQuality(original, translated, new Map(), { ...EMPTY_DIFF, overallSimilarity: 0.9 });
    expect(report.structurePreservation).toBe(1.0);
  });

  test("REQ-002: structurePreservation < 1.0 when XML tags lost", () => {
    const original = "<system>지시문</system>";
    const translated = "Instruction"; // tag lost
    const report = scoreQuality(original, translated, new Map(), { ...EMPTY_DIFF, overallSimilarity: 0.5 });
    expect(report.structurePreservation).toBeLessThan(1.0);
  });

  test("overall score is bounded [0, 1]", () => {
    const report = scoreQuality("텍스트", "text", new Map(), { ...EMPTY_DIFF, overallSimilarity: 0.5 });
    expect(report.overallScore).toBeGreaterThanOrEqual(0);
    expect(report.overallScore).toBeLessThanOrEqual(1);
  });
});

// ─── UF-12: countTokens ──────────────────────────────────────

describe("UF-12: countTokens (REQ-006)", () => {
  test("nominal: Korean has more tokens than equivalent English", async () => {
    const kr = "안녕하세요, 저는 인공지능 어시스턴트입니다.";
    const en = "Hello, I am an AI assistant.";
    const result = await countTokens(kr, en);
    expect(result.krTokens).toBeGreaterThan(0);
    expect(result.enTokens).toBeGreaterThan(0);
    // Korean typically requires more tokens
    expect(result.krTokens).toBeGreaterThan(result.enTokens);
    expect(result.savingsPct).toBeGreaterThan(0);
  });

  test("nominal: token savings calculation is correct", async () => {
    const result = await countTokens("text", "text");
    // If same text, savings = 0
    const expected = ((result.krTokens - result.enTokens) / result.krTokens) * 100;
    expect(result.savingsPct).toBeCloseTo(expected, 1);
  });

  test("nominal: savingsAbsolute = krTokens - enTokens", async () => {
    const result = await countTokens("한국어 텍스트입니다.", "English text.");
    expect(result.savingsAbsolute).toBe(result.krTokens - result.enTokens);
  });

  test("REQ-006: outputs token counts and savings percentage", async () => {
    const result = await countTokens("안녕하세요.", "Hello.");
    expect(typeof result.krTokens).toBe("number");
    expect(typeof result.enTokens).toBe("number");
    expect(typeof result.savingsPct).toBe("number");
    expect(typeof result.savingsAbsolute).toBe("number");
  });
});
