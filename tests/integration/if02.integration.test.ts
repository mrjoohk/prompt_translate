/**
 * Integration Tests — IF-02: Translation Engine
 *
 * Tests the full UF-04 → UF-05 → UF-06 → UF-07 → UF-08 chain
 * through runIF02TranslationEngine().
 *
 * Ollama is mocked via jest.mock() so these tests run without a running Ollama server.
 * The mock simulates a real translation response that preserves [KEEP_N] placeholders
 * and applies expected term/intensity transformations.
 *
 * REQ-001 acceptance criteria (tested here via mock):
 *   - Term preservation ≥ 95% (verified by UF-11 in if03 tests; here we verify structure)
 *   - Intensity mapping (MUST / NEVER / SHOULD present in output)
 *   - Response structure: translatedText non-empty, meta populated
 * REQ-002:
 *   - [KEEP_N] placeholders restored in final output
 */

import { runIF01InputPipeline } from "../../src/if/if01InputPipeline";
import { runIF02TranslationEngine, IF02Error, assertIF02Postcondition } from "../../src/if/if02TranslationEngine";
import { Glossary } from "../../src/types";

// ── Mock Ollama client ─────────────────────────────────────────
// We mock at the module level so UF-07 (llmTranslate) gets a fake Ollama.
jest.mock("../../src/llm/ollamaClient", () => ({
  ollamaGenerate: jest.fn(),
}));

import { ollamaGenerate } from "../../src/llm/ollamaClient";
const mockGenerate = ollamaGenerate as jest.MockedFunction<typeof ollamaGenerate>;

function makeGlossary(terms: Record<string, string>): Glossary {
  const g: Glossary = new Map();
  for (const [k, v] of Object.entries(terms)) g.set(k, v);
  return g;
}

const BASE_CONFIG = {
  ollamaUrl: "http://localhost:11434",
  model: "qwen2.5:7b",
  params: { temperature: 0.1, maxTokens: 4096 },
};

beforeEach(() => {
  mockGenerate.mockReset();
});

describe("IF-02 Integration: runIF02TranslationEngine (mocked Ollama)", () => {

  test("IT-02-1: plain Korean text → non-empty translated text", async () => {
    mockGenerate.mockResolvedValueOnce("Write the prompt carefully.");

    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText: "프롬프트를 신중하게 작성하세요." });

    const out = await runIF02TranslationEngine({
      segments, glossary: new Map(), promptType, translationStrategy, ...BASE_CONFIG,
    });

    expect(out.translatedText).toBeTruthy();
    expect(out.meta.model).toBe("qwen2.5:7b");
    expect(out.pipelineLatencyMs).toBeGreaterThanOrEqual(0);
  });

  test("IT-02-2: REQ-002 — [KEEP_N] placeholder correctly restored in output", async () => {
    // Mock returns translated text WITH placeholder intact
    mockGenerate.mockResolvedValueOnce("[KEEP_0] You MUST respond in JSON. [KEEP_1]");

    const rawText = "<system>규칙</system> 반드시 JSON으로 응답하세요. <user>질문</user>";
    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText });

    const glossary = makeGlossary({});
    const out = await runIF02TranslationEngine({
      segments, glossary, promptType, translationStrategy, ...BASE_CONFIG,
    });

    // Preserved segments should be restored — XML tags back in output
    expect(out.translatedText).toContain("<system>");
    expect(out.translatedText).toContain("<user>");
    // Placeholder should NOT appear in final output
    expect(out.translatedText).not.toContain("[KEEP_0]");
    expect(out.translatedText).not.toContain("[KEEP_1]");
  });

  test("IT-02-3: REQ-001 — glossary term appears in LLM prompt instructions", async () => {
    mockGenerate.mockResolvedValueOnce("Use the prompt and token carefully.");

    const rawText = "프롬프트와 토큰을 신중하게 사용하세요.";
    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText });
    const glossary = makeGlossary({ "프롬프트": "prompt", "토큰": "token" });

    await runIF02TranslationEngine({
      segments, glossary, promptType, translationStrategy, ...BASE_CONFIG,
    });

    // Verify that the LLM was called with a prompt containing term instructions
    const calledPrompt = mockGenerate.mock.calls[0][1].prompt;
    expect(calledPrompt).toContain("prompt");
    expect(calledPrompt).toContain("token");
  });

  test("IT-02-4: REQ-007 — intensity instruction included in LLM prompt", async () => {
    mockGenerate.mockResolvedValueOnce("You MUST respond in JSON format.");

    const rawText = "반드시 JSON 형식으로 응답하세요.";
    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText });

    await runIF02TranslationEngine({
      segments, glossary: new Map(), promptType, translationStrategy, ...BASE_CONFIG,
    });

    const calledPrompt = mockGenerate.mock.calls[0][1].prompt;
    // MUST mapping instruction should be in the prompt
    expect(calledPrompt).toContain("MUST");
  });

  test("IT-02-5: missing [KEEP_N] triggers retry (mock returns correct on retry)", async () => {
    const rawText = "<system>규칙</system> 번역할 내용";
    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText });

    // First call: missing placeholder; second call: correct
    mockGenerate
      .mockResolvedValueOnce("Translated without placeholder") // missing [KEEP_0]
      .mockResolvedValueOnce("[KEEP_0] Translated with placeholder"); // retry succeeds

    const out = await runIF02TranslationEngine({
      segments, glossary: new Map(), promptType, translationStrategy, ...BASE_CONFIG,
    });

    expect(out.meta.retryCount).toBe(1);
    expect(out.translatedText).toContain("<system>"); // placeholder restored
  });

  test("IT-02-6: Ollama error wrapped in IF02Error", async () => {
    mockGenerate.mockRejectedValueOnce(new Error("Connection refused"));

    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText: "테스트" });

    await expect(
      runIF02TranslationEngine({
        segments, glossary: new Map(), promptType, translationStrategy, ...BASE_CONFIG,
      })
    ).rejects.toThrow(IF02Error);
  });

  test("IT-02-7: empty segments throws IF02Error (guard)", async () => {
    await expect(
      runIF02TranslationEngine({
        segments: [], glossary: new Map(),
        promptType: "user",
        translationStrategy: { formality: "direct", preserveImperative: false },
        ...BASE_CONFIG,
      })
    ).rejects.toThrow(IF02Error);
  });

  test("IT-02-8: assertIF02Postcondition warns on slow response", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    assertIF02Postcondition("some translated text", 35_000);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("30 000ms"));
    warnSpy.mockRestore();
  });

  test("IT-02-9: assertIF02Postcondition throws on empty text", () => {
    expect(() => assertIF02Postcondition("", 1000)).toThrow(IF02Error);
  });

  test("IT-02-10: meta includes model name and timing", async () => {
    mockGenerate.mockResolvedValueOnce("Hello world.");
    const { segments, promptType, translationStrategy } =
      runIF01InputPipeline({ rawText: "안녕하세요." });

    const out = await runIF02TranslationEngine({
      segments, glossary: new Map(), promptType, translationStrategy, ...BASE_CONFIG,
    });

    expect(out.meta.model).toBe("qwen2.5:7b");
    expect(out.meta.generationTimeMs).toBeGreaterThanOrEqual(0);
  });
});
