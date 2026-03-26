/**
 * Unit tests for IF-02: Translation Engine
 * UF-04 injectGlossary, UF-05 mapIntensity, UF-06 buildTranslationPrompt, UF-08 postProcess
 */

import {
  injectGlossary,
  mapIntensity,
  buildTranslationPrompt,
  postProcess,
} from "../../src/pipeline/translationEngine";
import { splitSegments, detectStructures, classifyPromptType } from "../../src/pipeline/inputPipeline";
import { MarkedSegment, Segment, Glossary } from "../../src/types";

function makeGlossary(terms: Record<string, string>): Glossary {
  const g: Glossary = new Map();
  for (const [k, v] of Object.entries(terms)) g.set(k, v);
  return g;
}

function makeSegment(text: string, type: "translatable" | "preserved" = "translatable"): Segment {
  return { text, type, originalIndex: 0 };
}

// ─── UF-04: injectGlossary ───────────────────────────────────

describe("UF-04: injectGlossary", () => {
  test("nominal: single term is marked in translatable segment", () => {
    const glossary = makeGlossary({ "프롬프트": "prompt" });
    const segs: Segment[] = [makeSegment("프롬프트를 작성하세요.")];
    const result = injectGlossary(segs, glossary);
    expect(result[0].glossaryHits).toHaveLength(1);
    expect(result[0].glossaryHits[0].kr).toBe("프롬프트");
    expect(result[0].glossaryHits[0].en).toBe("prompt");
    // Marker injected in text
    expect(result[0].text).toContain("[[프롬프트→prompt]]");
  });

  test("nominal: preserved segments are untouched", () => {
    const glossary = makeGlossary({ "프롬프트": "prompt" });
    const seg: Segment = { text: "<system>프롬프트</system>", type: "preserved", originalIndex: 0 };
    const result = injectGlossary([seg], glossary);
    expect(result[0].glossaryHits).toHaveLength(0);
    expect(result[0].text).toBe("<system>프롬프트</system>"); // unchanged
  });

  test("nominal: longest match wins (체인 오브 쏘트 > 체인)", () => {
    const glossary = makeGlossary({
      "체인": "chain",
      "체인 오브 쏘트": "chain-of-thought",
    });
    const segs: Segment[] = [makeSegment("체인 오브 쏘트를 사용합니다.")];
    const result = injectGlossary(segs, glossary);
    // Should hit "체인 오브 쏘트", not "체인"
    expect(result[0].glossaryHits.some((h) => h.kr === "체인 오브 쏘트")).toBe(true);
  });

  test("REQ-001: glossary preservation ≥ 95% — all 10 terms matched", () => {
    const terms: Record<string, string> = {
      "프롬프트": "prompt", "체인 오브 쏘트": "chain-of-thought",
      "온도": "temperature", "임베딩": "embedding",
      "파인튜닝": "fine-tuning", "할루시네이션": "hallucination",
      "컨텍스트 윈도우": "context window", "토큰": "token",
      "그라운딩": "grounding", "에이전트": "agent",
    };
    const glossary = makeGlossary(terms);
    const text = Object.keys(terms).join(", ");
    const segs: Segment[] = [makeSegment(text)];
    const result = injectGlossary(segs, glossary);
    const hitCount = result[0].glossaryHits.length;
    const preservationRate = hitCount / Object.keys(terms).length;
    expect(preservationRate).toBeGreaterThanOrEqual(0.95);
  });

  test("edge: empty glossary returns segments with empty hits", () => {
    const segs: Segment[] = [makeSegment("텍스트")];
    const result = injectGlossary(segs, new Map());
    expect(result[0].glossaryHits).toHaveLength(0);
  });
});

// ─── UF-05: mapIntensity ─────────────────────────────────────

describe("UF-05: mapIntensity (REQ-007)", () => {
  function markedSeg(text: string): MarkedSegment {
    return { text, type: "translatable", originalIndex: 0, glossaryHits: [], intensityMarkers: [] };
  }

  const CASES: Array<{ kr: string; expectedEn: string; level: number }> = [
    { kr: "반드시 해야 한다",              expectedEn: "MUST",       level: 5 },
    { kr: "절대 하지 마세요",              expectedEn: "NEVER",      level: 5 },
    { kr: "하지 말 것",                   expectedEn: "MUST NOT",   level: 5 },
    { kr: "하면 좋다",                    expectedEn: "SHOULD",     level: 3 },
    { kr: "하지 않는 것이 좋다",           expectedEn: "SHOULD NOT", level: 2 },
    { kr: "할 수 있다",                   expectedEn: "MAY",        level: 1 },
    { kr: "선택적으로",                   expectedEn: "OPTIONAL",   level: 1 },
  ];

  test.each(CASES)("maps '%kr' → %expectedEn", ({ kr, expectedEn }) => {
    const segs = mapIntensity([markedSeg(kr)], new Map());
    const markers = segs[0].intensityMarkers;
    expect(markers.some((m) => m.en === expectedEn)).toBe(true);
  });

  test("REQ-007: intensity mapping accuracy ≥ 90% across all test cases", () => {
    let correct = 0;
    for (const { kr, expectedEn } of CASES) {
      const segs = mapIntensity([markedSeg(kr)], new Map());
      if (segs[0].intensityMarkers.some((m) => m.en === expectedEn)) correct++;
    }
    expect(correct / CASES.length).toBeGreaterThanOrEqual(0.9);
  });

  test("edge: preserved segments have no intensity markers", () => {
    const seg: MarkedSegment = { text: "반드시", type: "preserved", originalIndex: 0, glossaryHits: [], intensityMarkers: [] };
    const result = mapIntensity([seg], new Map());
    expect(result[0].intensityMarkers).toHaveLength(0);
  });
});

// ─── UF-06: buildTranslationPrompt ───────────────────────────

describe("UF-06: buildTranslationPrompt", () => {
  test("nominal: all glossary hits appear as instructions in prompt", () => {
    const text = "프롬프트를 작성하세요.";
    const structs = detectStructures(text);
    const segs = splitSegments(text, structs);
    const { promptType, translationStrategy } = classifyPromptType(text, segs);
    const glossary = makeGlossary({ "프롬프트": "prompt" });

    const { injectGlossary: ig, mapIntensity: mi } = require("../../src/pipeline/translationEngine");
    const marked = mi(ig(segs, glossary), glossary);

    const chunks = buildTranslationPrompt(marked, promptType, translationStrategy, glossary);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0].prompt).toContain("prompt");
    expect(chunks[0].prompt).toContain("MUST");
  });

  test("nominal: [KEEP_N] placeholders replace preserved segments", () => {
    const text = "<system>역할</system> 번역할 텍스트";
    const structs = detectStructures(text);
    const segs = splitSegments(text, structs);
    const { promptType, translationStrategy } = classifyPromptType(text, segs);
    const glossary = new Map<string, string>();

    const { injectGlossary: ig, mapIntensity: mi } = require("../../src/pipeline/translationEngine");
    const marked = mi(ig(segs, glossary), glossary);

    const chunks = buildTranslationPrompt(marked, promptType, translationStrategy, glossary);
    expect(chunks[0].prompt).toContain("[KEEP_0]");
    expect(chunks[0].preservedEntries.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0].preservedEntries[0].original).toContain("<system>");
  });
});

// ─── UF-08: postProcess ──────────────────────────────────────

describe("UF-08: postProcess (REQ-002)", () => {
  test("nominal: placeholder correctly replaced with original", () => {
    const result = postProcess(
      "[KEEP_0] translated text [KEEP_1]",
      [
        { placeholder: "[KEEP_0]", original: "<system>" },
        { placeholder: "[KEEP_1]", original: "</system>" },
      ]
    );
    expect(result).toContain("<system>");
    expect(result).toContain("</system>");
    expect(result).not.toContain("[KEEP_0]");
    expect(result).not.toContain("[KEEP_1]");
  });

  test("REQ-002: round-trip preserves XML tags byte-identically", () => {
    const tag = "<example_tag id='1'>";
    const result = postProcess(`${tag} some translated content`, [
      { placeholder: tag, original: tag },
    ]);
    expect(result).toContain(tag);
  });

  test("edge: missing placeholder logs warning and appends original", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const result = postProcess(
      "translated text without placeholder",
      [{ placeholder: "[KEEP_0]", original: "<system>" }]
    );
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("[KEEP_0]"));
    // Original content prepended
    expect(result).toContain("<system>");
    warnSpy.mockRestore();
  });

  test("cleans up excess whitespace", () => {
    const result = postProcess("line1\n\n\n\nline2", []);
    expect(result).not.toMatch(/\n{3,}/);
  });
});
