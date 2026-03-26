/**
 * Integration Tests — IF-01: Input Pipeline
 *
 * Tests the full UF-01 → UF-02 → UF-03 chain through runIF01InputPipeline().
 * No mocking — all UFs are exercised with real inputs.
 *
 * REQ-002 acceptance criteria:
 *   - XML tag preservation rate 100%
 *   - Placeholder preservation
 *   - Code block preservation
 */

import {
  runIF01InputPipeline,
  assertIF01Postcondition,
  IF01Error,
} from "../../src/if/if01InputPipeline";

describe("IF-01 Integration: runIF01InputPipeline", () => {

  // ── Happy path ────────────────────────────────────────────

  test("IT-01-1: plain Korean text → single translatable segment", () => {
    const rawText = "안녕하세요. 오늘 날씨가 좋습니다.";
    const out = runIF01InputPipeline({ rawText });

    expect(out.segments).toHaveLength(1);
    expect(out.segments[0].type).toBe("translatable");
    expect(out.promptType).toBe("user");
    expect(out.translationStrategy.formality).toBe("direct");
    assertIF01Postcondition(rawText, out);
  });

  test("IT-01-2: system prompt with XML tags → correct classification + preserved tags", () => {
    const rawText = "<system>너는 친절한 AI 어시스턴트이다.\n항상 한국어로 답해.</system>";
    const out = runIF01InputPipeline({ rawText });

    // REQ-002: XML tags must be "preserved"
    const preserved = out.segments.filter(s => s.type === "preserved");
    expect(preserved.some(s => s.text.includes("<system>"))).toBe(true);
    expect(preserved.some(s => s.text.includes("</system>"))).toBe(true);

    // UF-03: system prompt detected
    expect(out.promptType).toBe("system");
    expect(out.translationStrategy.formality).toBe("formal");
    expect(out.translationStrategy.preserveImperative).toBe(true);

    assertIF01Postcondition(rawText, out);
  });

  test("IT-01-3: REQ-002 — double-brace placeholder preserved", () => {
    const rawText = "{{user_name}}에게 안녕하세요. 질문을 입력해주세요.";
    const out = runIF01InputPipeline({ rawText });

    const preserved = out.segments.filter(s => s.type === "preserved");
    expect(preserved.some(s => s.text === "{{user_name}}")).toBe(true);

    assertIF01Postcondition(rawText, out);
  });

  test("IT-01-4: REQ-002 — fenced code block preserved", () => {
    const rawText = "다음 코드를 실행하세요:\n```python\nprint('hello')\n```\n결과를 보여줘.";
    const out = runIF01InputPipeline({ rawText });

    const codeBlock = out.segments.find(s => s.structureType === "code_block");
    expect(codeBlock).toBeDefined();
    expect(codeBlock!.type).toBe("preserved");
    expect(codeBlock!.text).toContain("print");

    assertIF01Postcondition(rawText, out);
  });

  test("IT-01-5: mixed prompt (system + user patterns) → 'mixed' or 'system'", () => {
    const rawText = "너는 데이터 분석가이다. 아래 데이터를 분석해줘?";
    const out = runIF01InputPipeline({ rawText });

    expect(["system", "mixed"]).toContain(out.promptType);
    assertIF01Postcondition(rawText, out);
  });

  test("IT-01-6: translatableCharCount is correct", () => {
    const rawText = "번역할 텍스트 <tag>보존</tag> 더 번역할 텍스트";
    const out = runIF01InputPipeline({ rawText });

    const expectedCount = out.segments
      .filter(s => s.type === "translatable")
      .reduce((acc, s) => acc + s.text.length, 0);
    expect(out.translatableCharCount).toBe(expectedCount);
    assertIF01Postcondition(rawText, out);
  });

  test("IT-01-7: complex prompt with multiple structure types", () => {
    const rawText = [
      "## 지시사항",
      "너는 전문 번역가이다.",
      "<rule>한국어만 사용할 것</rule>",
      "참고: https://example.com",
      "변수: {{input}}을 처리해.",
      "```python\nresult = process()\n```",
    ].join("\n");

    const out = runIF01InputPipeline({ rawText });

    // All structures should be preserved
    const preservedTypes = new Set(
      out.segments.filter(s => s.type === "preserved").map(s => s.structureType)
    );
    expect(preservedTypes.has("xml")).toBe(true);
    expect(preservedTypes.has("url")).toBe(true);
    expect(preservedTypes.has("placeholder")).toBe(true);
    expect(preservedTypes.has("code_block")).toBe(true);

    assertIF01Postcondition(rawText, out);
  });

  // ── Round-trip (REQ-002 core) ─────────────────────────────

  test("IT-01-8: round-trip reconstruction is byte-identical for 10 varied inputs", () => {
    const inputs = [
      "단순 텍스트",
      "<system>역할</system> 텍스트",
      "```code```",
      "{{var}} 사용",
      "# 헤더\n내용",
      "URL: https://example.com",
      "`인라인 코드` 있음",
      "반드시 JSON 형식으로 응답하세요.",
      "너는 AI이다. 절대 개인정보를 요청하지 말 것.",
      "<system>규칙</system> {{user}} 요청: `do()`",
    ];

    for (const text of inputs) {
      const out = runIF01InputPipeline({ rawText: text });
      const reconstructed = out.segments.map(s => s.text).join("");
      expect(reconstructed).toBe(text);
    }
  });

  // ── Edge Cases & Error Handling ───────────────────────────

  test("IT-01-9: empty rawText throws IF01Error", () => {
    expect(() => runIF01InputPipeline({ rawText: "" })).toThrow(IF01Error);
  });

  test("IT-01-10: whitespace-only rawText throws IF01Error", () => {
    expect(() => runIF01InputPipeline({ rawText: "   \n\t" })).toThrow(IF01Error);
  });

  test("IT-01-11: structures array empty for plain text — no false positives", () => {
    const rawText = "일반 텍스트입니다. 특수 구조 없음.";
    const out = runIF01InputPipeline({ rawText });
    expect(out.structures).toHaveLength(0);
    expect(out.segments).toHaveLength(1);
    expect(out.segments[0].type).toBe("translatable");
  });
});
