/**
 * IF-04: Glossary Manager — Integration Module
 *
 * Public entry-point for glossary loading and management.
 * Orchestrates: UF-13 (load) → UF-14 (merge) + UF-15 (CRUD)
 *
 * REQ links: REQ-004 (Custom Glossary)
 *            REQ-007 (Instruction Intensity Mapping)
 *
 * Acceptance Criteria:
 *   - AC-1: New term added via upsert is reflected in next translation  (REQ-004)
 *   - AC-2: Local glossary entries override global for same KR key  (REQ-004)
 *   - AC-3: intensity_map entries correctly extracted  (REQ-007)
 */

import { Glossary } from "../types";
import { loadGlossary, extractTerms, extractIntensityMap } from "../glossary/loader";
import { mergeGlossaries, mergeMultipleGlossaries } from "../glossary/merger";
import { upsertTerm, deleteTerm, listTerms } from "../glossary/crud";

// ─── Public types ────────────────────────────────────────────

export interface IF04Input {
  /** Path to global (user-level) glossary JSON. Pass "" to skip. */
  globalPath: string;
  /** Path to project-local glossary JSON. Pass "" to skip. */
  localPath: string;
}

export interface IF04Output {
  /** Merged glossary Map (global + local, local wins on collision). */
  glossary: Glossary;
  /** Number of regular terms loaded. */
  termCount: number;
  /** Number of intensity-map entries loaded. */
  intensityCount: number;
}

export interface GlossaryCrudParams {
  filePath: string;
  kr: string;
  en: string;
  isIntensity?: boolean;
}

// ─── Integration Error ───────────────────────────────────────

export class IF04Error extends Error {
  constructor(message: string) {
    super(`[IF-04] ${message}`);
    this.name = "IF04Error";
  }
}

// ─── Entry Point — Load & Merge ──────────────────────────────

/**
 * runIF04GlossaryManager — Load and merge global + local glossaries.
 *
 * Integrates: UF-13 (loadGlossary × 2) → UF-14 (mergeGlossaries)
 *
 * @param input  { globalPath, localPath }
 * @returns      IF04Output with merged Glossary and stats
 *
 * @example
 * const { glossary } = runIF04GlossaryManager({
 *   globalPath: "/home/user/.vscode/pt/default.json",
 *   localPath: "./.prompt-translate.json",
 * });
 * glossary.get("프롬프트")  // → "prompt"
 */
export function runIF04GlossaryManager(input: IF04Input): IF04Output {
  const { globalPath, localPath } = input;

  let glossary: Glossary;
  try {
    glossary = mergeGlossaries(globalPath, localPath);
  } catch (e) {
    throw new IF04Error(`Glossary load/merge failed: ${(e as Error).message}`);
  }

  // Postcondition stats
  const termCount = extractTerms(glossary).size;
  const intensityCount = extractIntensityMap(glossary).size;

  return { glossary, termCount, intensityCount };
}

// ─── CRUD operations (UF-15) ─────────────────────────────────

/**
 * IF-04 add/update a term.
 * Immediately persists to the specified glossary file (UF-15: upsertTerm).
 *
 * @throws IF04Error if filePath, kr, or en are empty
 */
export function if04UpsertTerm(params: GlossaryCrudParams): void {
  const { filePath, kr, en, isIntensity = false } = params;
  if (!filePath) throw new IF04Error("filePath is required for upsert");
  try {
    upsertTerm(filePath, kr, en, isIntensity);
  } catch (e) {
    throw new IF04Error(`upsertTerm failed: ${(e as Error).message}`);
  }
}

/**
 * IF-04 delete a term.
 * @returns true if the term existed and was deleted.
 */
export function if04DeleteTerm(
  filePath: string,
  kr: string,
  isIntensity = false
): boolean {
  if (!filePath) throw new IF04Error("filePath is required for delete");
  return deleteTerm(filePath, kr, isIntensity);
}

/**
 * IF-04 list all terms in a glossary file.
 */
export function if04ListTerms(
  filePath: string
): Array<{ kr: string; en: string; isIntensity: boolean }> {
  return listTerms(filePath);
}

/**
 * IF-04 reload glossary after CRUD mutation.
 * Convenience wrapper: upsert → reload merged glossary.
 */
export function if04UpsertAndReload(
  params: GlossaryCrudParams,
  globalPath: string
): IF04Output {
  if04UpsertTerm(params);
  return runIF04GlossaryManager({ globalPath, localPath: params.filePath });
}

// ─── Postcondition assertion ─────────────────────────────────

export function assertIF04Postcondition(output: IF04Output): void {
  if (!output.glossary) {
    throw new IF04Error("Postcondition FAIL: glossary is null/undefined");
  }
  if (output.termCount < 0 || output.intensityCount < 0) {
    throw new IF04Error("Postcondition FAIL: negative term counts");
  }
}
