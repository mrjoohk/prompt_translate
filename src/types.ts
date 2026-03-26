/**
 * Shared type definitions for PromptTranslate.
 * All UFs reference these canonical types to guarantee I/O chain continuity.
 */

// ─────────────────────────────────────────
// Translation Direction
// ─────────────────────────────────────────

/** "kr-to-en": Korean → English (default, for prompt authoring)
 *  "en-to-kr": English → Korean (for translating LLM outputs back to Korean) */
export type TranslationDirection = "kr-to-en" | "en-to-kr";

// ─────────────────────────────────────────
// IF-01 types (Input Pipeline)
// ─────────────────────────────────────────

export type StructureType =
  | "xml"
  | "markdown_header"
  | "code_block"
  | "code_inline"
  | "placeholder"
  | "url";

export interface Structure {
  start: number;       // char index in original text
  end: number;         // exclusive char index
  type: StructureType;
  content: string;     // verbatim slice of original text
}

export type SegmentType = "translatable" | "preserved";

export interface Segment {
  text: string;
  type: SegmentType;
  originalIndex: number; // position order in original text
  structureType?: StructureType;
}

export type PromptType = "system" | "user" | "mixed";

export interface TranslationStrategy {
  formality: "formal" | "direct";
  preserveImperative: boolean;
}

// ─────────────────────────────────────────
// IF-02 types (Translation Engine)
// ─────────────────────────────────────────

export interface GlossaryHit {
  kr: string;
  en: string;
  position: number;
}

export interface IntensityMarker {
  kr: string;
  en: string;
  level: 1 | 2 | 3 | 4 | 5;
}

export interface MarkedSegment extends Segment {
  glossaryHits: GlossaryHit[];
  intensityMarkers: IntensityMarker[];
}

export interface PreservedEntry {
  placeholder: string; // e.g. "[KEEP_0]"
  original: string;    // verbatim original content
}

export interface LLMParams {
  temperature: number; // 0~1
  maxTokens: number;
}

export interface TranslationMeta {
  model: string;
  generationTimeMs: number;
  tokenCount: number;
  retryCount: number;
}

export interface TranslationResult {
  translatedText: string;
  meta: TranslationMeta;
}

// ─────────────────────────────────────────
// IF-03 types (CrossCheck & Reporting)
// ─────────────────────────────────────────

export type DiffSeverity = "info" | "warning" | "error";

export interface AlignedPair {
  original: string;
  back: string;
  similarity: number; // 0~1
}

export interface DiffHighlight {
  sentenceIndex: number;
  severity: DiffSeverity;
  originalSentence: string;
  backSentence: string;
  similarity: number;
}

export interface DiffResult {
  alignedPairs: AlignedPair[];
  overallSimilarity: number; // 0~1
  highlights: DiffHighlight[];
}

export interface QualityReport {
  glossaryPreservation: number;  // 0~1 (N/A → -1)
  intensityAccuracy: number;     // 0~1
  structurePreservation: number; // 0~1
  semanticFidelity: number;      // 0~1
  overallScore: number;          // weighted average
}

export interface TokenComparison {
  krTokens: number;
  enTokens: number;
  savingsPct: number;      // percentage points, can be negative
  savingsAbsolute: number; // krTokens - enTokens
}

// ─────────────────────────────────────────
// IF-04 types (Glossary Manager)
// ─────────────────────────────────────────

export interface GlossaryFile {
  _meta?: { description?: string; version?: string; lastUpdated?: string };
  terms: Record<string, string>;        // kr → en
  intensity_map?: Record<string, string>; // kr pattern → RFC2119 keyword
}

export type Glossary = Map<string, string>;

// ─────────────────────────────────────────
// IF-05 types (LLM Backend)
// ─────────────────────────────────────────

export interface OllamaGenerateRequest {
  model: string;
  prompt: string;
  stream: boolean;
  options?: { temperature?: number; num_predict?: number };
}

export interface OllamaGenerateResponse {
  model: string;
  response: string;
  done: boolean;
  eval_count?: number;
}

export interface OllamaModel {
  name: string;
  size: number;
  digest: string;
}

export interface HealthStatus {
  status: "ok" | "error";
  modelLoaded: boolean;
  latencyMs?: number;
  errorMessage?: string;
}

// ─────────────────────────────────────────
// Full pipeline result (for UI)
// ─────────────────────────────────────────

export interface PipelineResult {
  originalText: string;
  translatedText: string;
  backTranslatedText: string;
  diffResult: DiffResult;
  qualityReport: QualityReport;
  tokenComparison: TokenComparison;
  meta: TranslationMeta;
}
