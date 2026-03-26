/**
 * Unit tests for IF-01: Input Pipeline
 * UF-01 detectStructures, UF-02 splitSegments, UF-03 classifyPromptType
 */

import {
  detectStructures,
  splitSegments,
  verifyRoundTrip,
  classifyPromptType,
} from "../../src/pipeline/inputPipeline";

// ─── UF-01: detectStructures ─────────────────────────────────

describe("UF-01: detectStructures", () => {
  test("nominal: detects XML tags", () => {
    const text = "<system>번역하지 마세요</system>";
    const structs = detectStructures(text);
    expect(structs.some((s) => s.type === "xml" && s.content === "<system>")).toBe(true);
    expect(structs.some((s) => s.type === "xml" && s.content === "</system>")).toBe(true);
  });

  test("nominal: detects fenced code block", () => {
    const text = "설명:\n```python\nprint('hello')\n```\n번역하세요.";
    const structs = detectStructures(text);
    const cb = structs.find((s) => s.type === "code_block");
    expect(cb).toBeDefined();
    expect(cb!.content).toContain("print");
  });

  test("nominal: detects double-brace placeholder", () => {
    const text = "{{user_name}}에게 안녕하세요.";
    const structs = detectStructures(text);
    expect(structs.some((s) => s.type === "placeholder" && s.content === "{{user_name}}")).toBe(true);
  });

  test("nominal: detects URL", () => {
    const text = "참고: https://example.com/docs";
    const structs = detectStructures(text);
    expect(structs.some((s) => s.type === "url")).toBe(true);
  });

  test("nominal: detects inline code", () => {
    const text = "함수 `calculate()`를 호출하세요.";
    const structs = detectStructures(text);
    expect(structs.some((s) => s.type === "code_inline" && s.content === "`calculate()`")).toBe(true);
  });

  test("nominal: detects markdown header", () => {
    const text = "## 지시사항\n아래를 수행하세요.";
    const structs = detectStructures(text);
    expect(structs.some((s) => s.type === "markdown_header")).toBe(true);
  });

  test("edge: empty string returns empty array", () => {
    expect(detectStructures("")).toHaveLength(0);
  });

  test("edge: no structure elements returns empty array", () => {
    const text = "단순한 한국어 텍스트입니다.";
    expect(detectStructures(text)).toHaveLength(0);
  });

  test("edge: overlapping patterns — outer wins (code block over inline code)", () => {
    const text = "```\nsome `inline` code\n```";
    const structs = detectStructures(text);
    // Should have one code_block, not separate code_inline inside it
    const codeBlocks = structs.filter((s) => s.type === "code_block");
    expect(codeBlocks).toHaveLength(1);
    // No code_inline inside the block
    const inlines = structs.filter((s) => s.type === "code_inline");
    expect(inlines).toHaveLength(0);
  });

  test("REQ-002: multiple structure types in one text", () => {
    const text = "<system>너는 어시스턴트다. URL: https://api.openai.com, var={{key}}</system>";
    const structs = detectStructures(text);
    expect(structs.length).toBeGreaterThanOrEqual(1);
  });
});

// ─── UF-02: splitSegments ────────────────────────────────────

describe("UF-02: splitSegments", () => {
  test("nominal: splits text around XML tag", () => {
    const text = "번역 <tag>보존</tag> 번역";
    const structs = detectStructures(text);
    const segs = splitSegments(text, structs);
    expect(segs.some((s) => s.type === "preserved" && s.text.includes("<tag>"))).toBe(true);
    expect(segs.some((s) => s.type === "translatable")).toBe(true);
  });

  test("round-trip: join(segments) === original", () => {
    const texts = [
      "안녕 <system>역할</system> 하세요",
      "```python\ncode\n``` 번역할 텍스트",
      "{{var}} 사용해주세요",
      "단순 텍스트",
      "",
    ];
    for (const text of texts) {
      const structs = detectStructures(text);
      const segs = splitSegments(text, structs);
      expect(segs.map((s) => s.text).join("")).toBe(text);
    }
  });

  test("REQ-002: verifyRoundTrip passes for valid segments", () => {
    const text = "한국어 <system>role</system> 텍스트";
    const structs = detectStructures(text);
    const segs = splitSegments(text, structs);
    expect(() => verifyRoundTrip(text, segs)).not.toThrow();
  });

  test("edge: empty text returns empty array", () => {
    expect(splitSegments("", [])).toHaveLength(0);
  });

  test("edge: all preserved (code block only)", () => {
    const text = "```code block```";
    const structs = detectStructures(text);
    const segs = splitSegments(text, structs);
    expect(segs.every((s) => s.type === "preserved")).toBe(true);
  });

  test("edge: no structures → single translatable segment", () => {
    const text = "번역할 텍스트만 있습니다.";
    const segs = splitSegments(text, []);
    expect(segs).toHaveLength(1);
    expect(segs[0].type).toBe("translatable");
    expect(segs[0].text).toBe(text);
  });
});

// ─── UF-03: classifyPromptType ───────────────────────────────

describe("UF-03: classifyPromptType", () => {
  test("nominal: system prompt detected", () => {
    const text = "너는 친절한 AI 어시스턴트이다. 항상 한국어로 답해.";
    const segs = splitSegments(text, detectStructures(text));
    const { promptType, translationStrategy } = classifyPromptType(text, segs);
    expect(promptType).toBe("system");
    expect(translationStrategy.formality).toBe("formal");
    expect(translationStrategy.preserveImperative).toBe(true);
  });

  test("nominal: user prompt detected (question)", () => {
    const text = "파이썬으로 피보나치 수열을 구현해줘.";
    const segs = splitSegments(text, detectStructures(text));
    const { promptType } = classifyPromptType(text, segs);
    expect(["user", "mixed"]).toContain(promptType);
  });

  test("nominal: <system> tag triggers system classification", () => {
    const text = "<system>너는 도우미다.</system>";
    const structs = detectStructures(text);
    const segs = splitSegments(text, structs);
    const { promptType } = classifyPromptType(text, segs);
    expect(promptType).toBe("system");
  });

  test("edge: empty text defaults to user", () => {
    const { promptType } = classifyPromptType("", []);
    expect(promptType).toBe("user");
  });

  test("edge: short text with no signatures defaults to user", () => {
    const text = "날씨";
    const segs = splitSegments(text, detectStructures(text));
    const { promptType } = classifyPromptType(text, segs);
    expect(promptType).toBe("user");
  });
});
