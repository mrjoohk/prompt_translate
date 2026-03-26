/**
 * IF-02: Translation Engine
 * UF-04  Glossary Injector
 * UF-05  Intensity Mapper
 * UF-06  Translation Prompt Builder
 * UF-07  LLM Translator
 * UF-08  Post-Processor
 */

import {
  Segment,
  MarkedSegment,
  GlossaryHit,
  IntensityMarker,
  PreservedEntry,
  PromptType,
  TranslationStrategy,
  LLMParams,
  TranslationResult,
  Glossary,
  TranslationDirection,
} from "../types";
import { ollamaGenerate } from "../llm/ollamaClient";
import { extractTerms, extractIntensityMap } from "../glossary/loader";

// ─────────────────────────────────────────────────────────────
// UF-04: Glossary Injector
// ─────────────────────────────────────────────────────────────

/**
 * UF-04 — Mark glossary term matches in translatable segments.
 *
 * Uses longest-match-first to avoid partial matches.
 * Marks matched terms inline as `[[kr→en]]` to signal the LLM.
 *
 * @param segments   Output of UF-02 splitSegments().
 * @param glossary   Merged glossary map (KR → EN). Pass empty Map to skip.
 * @returns          MarkedSegment[] with glossaryHits populated.
 *
 * @example
 * // glossary has { "프롬프트": "prompt" }
 * injectGlossary([{text:"프롬프트를 작성", type:"translatable", ...}], glossary)
 * // → [{..., glossaryHits:[{kr:"프롬프트", en:"prompt", position:0}]}]
 */
export function injectGlossary(
  segments: Segment[],
  glossary: Glossary
): MarkedSegment[] {
  const terms = extractTerms(glossary);
  // Sort keys by length descending for longest-match-first
  const sortedKeys = [...terms.keys()].sort((a, b) => b.length - a.length);

  return segments.map((seg): MarkedSegment => {
    const marked: MarkedSegment = {
      ...seg,
      glossaryHits: [],
      intensityMarkers: [],
    };

    if (seg.type !== "translatable" || sortedKeys.length === 0) {
      return marked;
    }

    let text = seg.text;
    const hits: GlossaryHit[] = [];

    for (const kr of sortedKeys) {
      const en = terms.get(kr)!;
      const idx = text.indexOf(kr);
      if (idx !== -1) {
        hits.push({ kr, en, position: idx });
        // Replace in text with a marker so subsequent terms don't double-match
        text = text.replace(kr, `[[${kr}→${en}]]`);
      }
    }

    marked.glossaryHits = hits;
    // Store the marker-injected text so UF-06 can use it directly
    marked.text = text;
    return marked;
  });
}

// ─────────────────────────────────────────────────────────────
// UF-05: Intensity Mapper
// ─────────────────────────────────────────────────────────────

/** RFC 2119 intensity levels */
const BUILTIN_INTENSITY: Array<{ pattern: RegExp; en: string; level: 1 | 2 | 3 | 4 | 5 }> = [
  { pattern: /반드시\s*~?해야\s*(한다|합니다|함)/g,         en: "MUST",       level: 5 },
  { pattern: /반드시/g,                                      en: "MUST",       level: 5 },
  { pattern: /꼭\s*~?해야/g,                                 en: "MUST",       level: 5 },
  { pattern: /필수적으로/g,                                  en: "MUST",       level: 5 },
  { pattern: /절대\s*~?하지\s*(마|말)/g,                     en: "NEVER",      level: 5 },
  { pattern: /~?하지\s*말\s*것/g,                            en: "MUST NOT",   level: 5 },
  { pattern: /~?하면\s*안\s*(된다|됩니다)/g,                  en: "MUST NOT",   level: 5 },
  { pattern: /금지/g,                                        en: "MUST NOT",   level: 5 },
  { pattern: /~?하지\s*않을\s*수\s*없다/g,                   en: "MUST",       level: 5 }, // double negative
  { pattern: /항상/g,                                        en: "ALWAYS",     level: 5 },
  { pattern: /매번/g,                                        en: "ALWAYS",     level: 5 },
  { pattern: /결코/g,                                        en: "NEVER",      level: 5 },
  { pattern: /~?하면\s*좋다/g,                               en: "SHOULD",     level: 3 },
  { pattern: /권장/g,                                        en: "SHOULD",     level: 3 },
  { pattern: /가급적/g,                                      en: "SHOULD",     level: 3 },
  { pattern: /~?하지\s*않는\s*것이\s*좋다/g,                 en: "SHOULD NOT", level: 2 },
  { pattern: /피하는\s*것이\s*좋다/g,                        en: "SHOULD NOT", level: 2 },
  { pattern: /~?할\s*수\s*있다/g,                            en: "MAY",        level: 1 },
  { pattern: /선택적으로/g,                                  en: "OPTIONAL",   level: 1 },
];

/**
 * UF-05 — Detect and annotate instruction intensity expressions in segments.
 *
 * @param segments  MarkedSegments from UF-04.
 * @param glossary  Merged glossary (intensity_map entries are also checked).
 * @returns         Segments with `intensityMarkers` populated.
 */
export function mapIntensity(
  segments: MarkedSegment[],
  glossary: Glossary
): MarkedSegment[] {
  const customIntensity = extractIntensityMap(glossary);

  return segments.map((seg): MarkedSegment => {
    if (seg.type !== "translatable") return { ...seg };

    const markers: IntensityMarker[] = [];
    const text = seg.text;

    // Check built-in patterns
    for (const { pattern, en, level } of BUILTIN_INTENSITY) {
      pattern.lastIndex = 0;
      if (pattern.test(text)) {
        pattern.lastIndex = 0;
        const m = pattern.exec(text);
        if (m) {
          markers.push({ kr: m[0], en, level });
        }
      }
    }

    // Check custom intensity patterns from glossary
    for (const [kr, en] of customIntensity) {
      if (text.includes(kr)) {
        markers.push({ kr, en, level: 3 }); // default level 3 for custom entries
      }
    }

    return { ...seg, intensityMarkers: markers };
  });
}

// ─────────────────────────────────────────────────────────────
// UF-06: Translation Prompt Builder
// ─────────────────────────────────────────────────────────────

const CHUNK_TOKEN_LIMIT = 1500; // approximate chars before chunking

/**
 * UF-06 — Assemble the LLM translation prompt from marked segments.
 *
 * Preserved segments are replaced with [KEEP_N] placeholders.
 * Returns prompt string(s) — array if text was chunked.
 *
 * @param markedSegments  Output of UF-04 + UF-05.
 * @param promptType      "system" | "user" | "mixed"
 * @param strategy        Translation strategy from UF-03.
 * @param glossary        Merged glossary for explicit term instructions.
 * @returns               { prompt: string, preservedEntries: PreservedEntry[] }[]
 *                        One entry per chunk.
 */
export function buildTranslationPrompt(
  markedSegments: MarkedSegment[],
  _promptType: PromptType,
  strategy: TranslationStrategy,
  glossary: Glossary,
  direction: TranslationDirection = "kr-to-en"
): Array<{ prompt: string; preservedEntries: PreservedEntry[] }> {
  // Separate translatable text and collect preserved entries
  const preservedEntries: PreservedEntry[] = [];
  let keepCounter = 0;
  let sourceText = "";

  for (const seg of markedSegments) {
    if (seg.type === "preserved") {
      const ph = `[KEEP_${keepCounter++}]`;
      preservedEntries.push({ placeholder: ph, original: seg.text });
      sourceText += ph;
    } else {
      sourceText += seg.text;
    }
  }

  const chunks = chunkText(sourceText, CHUNK_TOKEN_LIMIT);

  if (direction === "en-to-kr") {
    const systemInstruction = `You are an expert translator specializing in AI and LLM content.
Your task: translate the English text below into natural Korean.

CRITICAL RULES:
1. Preserve ALL [KEEP_N] placeholders EXACTLY as-is. Do NOT translate or remove them.
2. Use natural, idiomatic Korean appropriate for AI/LLM contexts.
3. Preserve Markdown formatting (headers, bullet points, code fences).
4. Preserve all code snippets, URLs, and technical identifiers unchanged.

OUTPUT: Provide ONLY the translated Korean text. No explanations, no preamble.`;

    return chunks.map((chunk) => ({
      prompt: `${systemInstruction}\n\nENGLISH TEXT TO TRANSLATE:\n${chunk}`,
      preservedEntries,
    }));
  }

  // ── KR→EN (default) ──────────────────────────────────────
  const terms = extractTerms(glossary);
  const glossaryLines: string[] = [];
  for (const [kr, en] of terms) {
    glossaryLines.push(`  - "${kr}" → "${en}"`);
  }

  const intensityLines = [
    '  - "반드시" → MUST',
    '  - "~하지 말 것" / "절대 ~하지 마" → NEVER / MUST NOT',
    '  - "~하면 좋다" / "권장" → SHOULD',
    '  - "~할 수 있다" / "선택적" → MAY / OPTIONAL',
    '  - "~하지 않는 것이 좋다" → SHOULD NOT',
  ];

  const formalityNote =
    strategy.formality === "formal"
      ? "Use formal, imperative English appropriate for system prompts."
      : "Use direct, natural English appropriate for user instructions.";

  const systemInstruction = `You are an expert LLM prompt translation specialist.
Your task: translate the Korean text below into English for use as an LLM prompt.

CRITICAL RULES:
1. Preserve ALL [KEEP_N] placeholders EXACTLY as-is. Do NOT translate or remove them.
2. Preserve ALL [[kr→en]] markers by replacing them with the "en" part only.
3. ${formalityNote}
4. Preserve Markdown formatting (headers, bullet points, code fences).
5. OUTPUT MUST BE IN ENGLISH ONLY. Do NOT output any Chinese, Japanese, or other non-English characters. If the source contains Chinese characters, translate them into English.

REQUIRED TERM MAPPINGS (use these exact English terms):
${glossaryLines.length > 0 ? glossaryLines.join("\n") : "  (none)"}

INSTRUCTION INTENSITY MAPPINGS (apply these RFC 2119 keywords):
${intensityLines.join("\n")}

OUTPUT: Provide ONLY the translated English text. No explanations, no preamble.`;

  return chunks.map((chunk) => ({
    prompt: `${systemInstruction}\n\nKOREAN TEXT TO TRANSLATE:\n${chunk}`,
    preservedEntries,
  }));
}

function chunkText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  // Split on double newlines to respect paragraph boundaries
  const paragraphs = text.split(/\n\n+/);
  let current = "";
  for (const para of paragraphs) {
    if (current.length + para.length + 2 > maxChars && current.length > 0) {
      chunks.push(current.trimEnd());
      current = "";
    }
    current += (current ? "\n\n" : "") + para;
  }
  if (current) chunks.push(current.trimEnd());
  return chunks;
}

// ─────────────────────────────────────────────────────────────
// UF-07: LLM Translator
// ─────────────────────────────────────────────────────────────

/**
 * UF-07 — Send translation prompt to Ollama and parse the result.
 *
 * Verifies [KEEP_N] placeholders are preserved; retries once if missing.
 *
 * @param baseUrl    Ollama server URL.
 * @param prompt     Output of UF-06 buildTranslationPrompt().
 * @param model      Model name.
 * @param params     Generation parameters.
 * @param expectedKeepCount  Number of [KEEP_N] placeholders expected in output.
 * @returns          TranslationResult with translated text and metadata.
 */
export async function llmTranslate(
  baseUrl: string,
  prompt: string,
  model: string,
  params: LLMParams,
  expectedKeepCount: number
): Promise<TranslationResult> {
  const start = Date.now();
  let retryCount = 0;

  const tryTranslate = async (): Promise<string> => {
    return ollamaGenerate(
      baseUrl,
      {
        model,
        prompt,
        stream: false,
        options: {
          temperature: params.temperature,
          num_predict: params.maxTokens,
        },
      }
    );
  };

  let translated = await tryTranslate();

  // Verify all [KEEP_N] placeholders survived
  const missingKeeps = findMissingKeeps(translated, expectedKeepCount);
  if (missingKeeps.length > 0) {
    retryCount = 1;
    const retryPrompt =
      prompt +
      `\n\n[RETRY NOTE]: Your previous response was missing these placeholders: ${missingKeeps.join(", ")}. Include them verbatim.`;
    translated = await ollamaGenerate(baseUrl, {
      model,
      prompt: retryPrompt,
      stream: false,
      options: { temperature: 0, num_predict: params.maxTokens },
    });
  }

  const generationTimeMs = Date.now() - start;

  return {
    translatedText: translated.trim(),
    meta: {
      model,
      generationTimeMs,
      tokenCount: estimateTokenCount(translated),
      retryCount,
    },
  };
}

function findMissingKeeps(text: string, expectedCount: number): string[] {
  const missing: string[] = [];
  for (let i = 0; i < expectedCount; i++) {
    const ph = `[KEEP_${i}]`;
    if (!text.includes(ph)) missing.push(ph);
  }
  return missing;
}

function estimateTokenCount(text: string): number {
  // Rough estimate: ~4 chars per token for English
  return Math.ceil(text.length / 4);
}

// ─────────────────────────────────────────────────────────────
// UF-08: Post-Processor
// ─────────────────────────────────────────────────────────────

/**
 * UF-08 — Restore preserved segments and clean up the translated text.
 *
 * @param translatedText     Raw LLM output.
 * @param preservedEntries   Placeholder → original content mapping from UF-06.
 * @returns                  Final clean English prompt text.
 *
 * @example
 * postProcess("[KEEP_0] translated text", [{placeholder:"[KEEP_0]", original:"<system>"}])
 * // → "<system> translated text"
 */
// Matches CJK Unified Ideographs (Chinese/Japanese kanji) but NOT Korean Hangul
const CJK_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g;

export function postProcess(
  translatedText: string,
  preservedEntries: PreservedEntry[],
  direction: TranslationDirection = "kr-to-en"
): string {
  let result = translatedText;

  for (const { placeholder, original } of preservedEntries) {
    if (result.includes(placeholder)) {
      result = result.split(placeholder).join(original);
    } else {
      // Placeholder was lost during translation — append warning comment
      console.warn(`postProcess: placeholder ${placeholder} missing in output`);
      // Attempt to append at a sensible location
      result = `${original}\n${result}`;
    }
  }

  // Strip any un-resolved glossary injection markers [[kr→en]] → keep only the 'en' part
  // (LLM sometimes keeps the marker intact instead of following rule #2)
  result = result.replace(/\[\[.+?→(.+?)\]\]/g, "$1");

  // For KR→EN: warn if Chinese characters leaked into the English output
  if (direction === "kr-to-en") {
    const cjkMatches = result.match(CJK_REGEX);
    if (cjkMatches && cjkMatches.length > 0) {
      console.warn(`postProcess: Chinese/CJK characters detected in EN output: ${[...new Set(cjkMatches)].join("")}`);
      result = result + "\n\n⚠️ Warning: The output may contain untranslated Chinese characters. Please review the highlighted text.";
    }
  }

  // Clean up extra whitespace while preserving intentional blank lines
  result = result
    .replace(/\n{3,}/g, "\n\n")   // max 2 consecutive newlines
    .replace(/[ \t]+\n/g, "\n")   // trailing spaces on lines
    .trim();

  return result;
}

// ─────────────────────────────────────────────────────────────
// Orchestrator: run the full IF-02 pipeline
// ─────────────────────────────────────────────────────────────

/**
 * Run the complete IF-02 Translation Engine pipeline (UF-04 → UF-08).
 */
export async function runTranslationEngine(
  segments: Segment[],
  glossary: Glossary,
  promptType: PromptType,
  strategy: TranslationStrategy,
  baseUrl: string,
  model: string,
  params: LLMParams,
  direction: TranslationDirection = "kr-to-en"
): Promise<TranslationResult> {
  // UF-04 and UF-05 are Korean-specific; skip for EN→KR input
  const markedAfterGlossary = direction === "kr-to-en"
    ? injectGlossary(segments, glossary)
    : segments.map((s): MarkedSegment => ({ ...s, glossaryHits: [], intensityMarkers: [] }));
  const markedAfterIntensity = direction === "kr-to-en"
    ? mapIntensity(markedAfterGlossary, glossary)
    : markedAfterGlossary;
  // UF-06
  const chunks = buildTranslationPrompt(markedAfterIntensity, promptType, strategy, glossary, direction);

  // UF-07 + UF-08 per chunk
  const resultParts: string[] = [];
  let totalMeta = { model, generationTimeMs: 0, tokenCount: 0, retryCount: 0 };

  for (const { prompt, preservedEntries } of chunks) {
    const keepCount = preservedEntries.length;
    const res = await llmTranslate(baseUrl, prompt, model, params, keepCount);
    // UF-08
    const final = postProcess(res.translatedText, preservedEntries, direction);
    resultParts.push(final);
    totalMeta.generationTimeMs += res.meta.generationTimeMs;
    totalMeta.tokenCount += res.meta.tokenCount;
    totalMeta.retryCount += res.meta.retryCount;
  }

  return {
    translatedText: resultParts.join("\n\n"),
    meta: totalMeta,
  };
}
