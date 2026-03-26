/**
 * IF-01: Input Pipeline
 * UF-01  Structure Detector
 * UF-02  Segment Splitter
 * UF-03  Prompt Type Classifier
 */

import {
  Structure,
  StructureType,
  Segment,
  PromptType,
  TranslationStrategy,
} from "../types";

// ─────────────────────────────────────────────────────────────
// UF-01: Structure Detector
// ─────────────────────────────────────────────────────────────

/** Ordered pattern definitions: earlier entries have higher priority. */
const STRUCTURE_PATTERNS: Array<{ type: StructureType; pattern: RegExp }> = [
  // Fenced code blocks (```...```) — multiline, greedy
  {
    type: "code_block",
    pattern: /```[\s\S]*?```/g,
  },
  // XML / HTML tags (opening, closing, self-closing)
  {
    type: "xml",
    pattern: /<\/?[a-zA-Z][a-zA-Z0-9_\-.:]*(?:\s[^>]*)?\/?>/g,
  },
  // Double-brace placeholders: {{variable}}
  {
    type: "placeholder",
    pattern: /\{\{[^}]+\}\}/g,
  },
  // Single-brace placeholders: {variable}
  {
    type: "placeholder",
    pattern: /\{[a-zA-Z_][a-zA-Z0-9_]*\}/g,
  },
  // Markdown headers: lines starting with #
  {
    type: "markdown_header",
    pattern: /^#{1,6} .+$/gm,
  },
  // Inline code: `code`
  {
    type: "code_inline",
    pattern: /`[^`\n]+`/g,
  },
  // URLs
  {
    type: "url",
    pattern: /https?:\/\/[^\s<>"]+/g,
  },
];

/**
 * UF-01 — Detect structure elements in a prompt that must NOT be translated.
 *
 * @param text  Raw Korean (or mixed) prompt text. UTF-8 string, 1–10000 tokens.
 * @returns     Sorted array of non-overlapping Structure spans, outermost match wins.
 *
 * @example
 * detectStructures("<system>번역하지 마세요</system>")
 * // → [{start:0, end:24, type:"xml", content:"<system>"}]
 */
export function detectStructures(text: string): Structure[] {
  if (!text || text.length === 0) return [];

  const candidates: Structure[] = [];

  for (const { type, pattern } of STRUCTURE_PATTERNS) {
    // Reset lastIndex to prevent stale state across calls
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        type,
        content: m[0],
      });
    }
  }

  // Sort by start position; on tie, prefer longer (outermost) span
  candidates.sort((a, b) => a.start - b.start || b.end - a.end - (a.end - a.start));

  // Remove overlapping spans: keep earliest/longest, skip anything inside it
  const result: Structure[] = [];
  let cursor = 0;
  for (const s of candidates) {
    if (s.start >= cursor) {
      result.push(s);
      cursor = s.end;
    }
    // If s.start < cursor → overlapping, skip
  }

  return result;
}

// ─────────────────────────────────────────────────────────────
// UF-02: Segment Splitter
// ─────────────────────────────────────────────────────────────

/**
 * UF-02 — Split text into translatable and preserved segments.
 *
 * @param text        Original prompt text.
 * @param structures  Output of detectStructures(). Must be sorted by start.
 * @returns           Ordered segments; round-trip: join(segments.map(s=>s.text)) === text.
 *
 * @example
 * splitSegments("번역 <tag>보존</tag> 번역", structures)
 * // → [{text:"번역 ", type:"translatable"}, {text:"<tag>보존</tag>", type:"preserved"}, ...]
 */
export function splitSegments(text: string, structures: Structure[]): Segment[] {
  if (!text) return [];

  const segments: Segment[] = [];
  let cursor = 0;
  let idx = 0;

  for (const struct of structures) {
    // Text before this structure → translatable
    if (struct.start > cursor) {
      segments.push({
        text: text.slice(cursor, struct.start),
        type: "translatable",
        originalIndex: idx++,
      });
    }
    // Structure itself → preserved
    segments.push({
      text: text.slice(struct.start, struct.end),
      type: "preserved",
      originalIndex: idx++,
      structureType: struct.type,
    });
    cursor = struct.end;
  }

  // Trailing text after last structure
  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      type: "translatable",
      originalIndex: idx++,
    });
  }

  // Merge adjacent segments of the same type (but never merge preserved+translatable)
  return mergeAdjacentSegments(segments);
}

function mergeAdjacentSegments(segments: Segment[]): Segment[] {
  if (segments.length === 0) return [];
  const merged: Segment[] = [segments[0]];
  for (let i = 1; i < segments.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = segments[i];
    // Only merge translatable segments
    if (prev.type === "translatable" && cur.type === "translatable") {
      prev.text += cur.text;
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

/**
 * Round-trip verification helper — reconstructed text must equal original.
 * @throws Error if segments do not reconstruct the original text.
 */
export function verifyRoundTrip(original: string, segments: Segment[]): void {
  const reconstructed = segments.map((s) => s.text).join("");
  if (reconstructed !== original) {
    throw new Error(
      `Round-trip FAILED: original(${original.length}) ≠ reconstructed(${reconstructed.length})`
    );
  }
}

// ─────────────────────────────────────────────────────────────
// UF-03: Prompt Type Classifier
// ─────────────────────────────────────────────────────────────

/** System-prompt signature patterns (Korean) */
const SYSTEM_SIGNATURES: RegExp[] = [
  /^너는\s+.*(이다|입니다|야|이야)/m,
  /^당신은\s+.*(이다|입니다)/m,
  /^역할\s*[：:]/m,
  /^<system>/im,
  /^##\s*(역할|지시|지침|규칙|페르소나)/m,
  /^(당신|너)의\s*(역할|목적|임무)/m,
];

/** User-prompt signature patterns */
const USER_SIGNATURES: RegExp[] = [
  /[?\?]/,         // question mark
  /해\s*줘|해줘/,   // casual request
  /알려줘|설명해/,
  /작성해|만들어/,
];

/**
 * UF-03 — Classify prompt type and derive translation strategy.
 *
 * @param text      Raw prompt text.
 * @param segments  Segments from UF-02 (used to check for <system> tag).
 * @returns         { promptType, translationStrategy }
 *
 * @example
 * classifyPromptType("너는 친절한 어시스턴트이다.", segments)
 * // → { promptType: "system", translationStrategy: { formality: "formal", preserveImperative: true } }
 */
export function classifyPromptType(
  text: string,
  segments: Segment[]
): { promptType: PromptType; translationStrategy: TranslationStrategy } {
  if (!text || text.trim().length === 0) {
    return {
      promptType: "user",
      translationStrategy: { formality: "direct", preserveImperative: false },
    };
  }

  const hasSystemTag = segments.some(
    (s) => s.type === "preserved" && /^<system>/i.test(s.text)
  );
  const systemScore = SYSTEM_SIGNATURES.filter((re) => re.test(text)).length + (hasSystemTag ? 2 : 0);
  const userScore = USER_SIGNATURES.filter((re) => re.test(text)).length;

  let promptType: PromptType;
  if (systemScore >= 1 && userScore === 0) {
    promptType = "system";
  } else if (systemScore === 0 && userScore >= 1) {
    promptType = "user";
  } else if (systemScore >= 1 && userScore >= 1) {
    promptType = "mixed";
  } else {
    // No signatures → default to "user"
    promptType = "user";
  }

  const translationStrategy: TranslationStrategy = {
    formality: promptType === "system" ? "formal" : "direct",
    preserveImperative: promptType === "system" || promptType === "mixed",
  };

  return { promptType, translationStrategy };
}
