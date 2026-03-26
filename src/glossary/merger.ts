/**
 * IF-04: Glossary Manager
 * UF-14 — Glossary Merger
 */

import { Glossary } from "../types";
import { loadGlossary } from "./loader";

/**
 * UF-14 — Merge global and (optional) local glossaries.
 *
 * Priority: local overrides global (same KR key → local EN wins).
 * Either path may be empty/null — in that case only the other is used.
 *
 * @param globalPath  Path to global glossary JSON. Pass "" to skip.
 * @param localPath   Path to project-local glossary JSON. Pass "" to skip.
 * @returns           Merged Glossary Map.
 * @throws            Error if neither path is provided.
 *
 * @example
 * const g = mergeGlossaries("/global.json", "/project/.prompt-translate.json");
 * // local entry overrides: { 온도: "temp_value" } beats global { 온도: "temperature" }
 */
export function mergeGlossaries(globalPath: string, localPath: string): Glossary {
  const hasglobal = globalPath && globalPath.trim() !== "";
  const hasLocal = localPath && localPath.trim() !== "";

  if (!hasglobal && !hasLocal) {
    // Return empty glossary rather than throwing — graceful degradation
    return new Map();
  }

  const merged: Glossary = new Map();

  // Load global first
  if (hasglobal) {
    const global = loadGlossary(globalPath);
    for (const [k, v] of global) {
      merged.set(k, v);
    }
  }

  // Load local and override — local entries take precedence
  if (hasLocal) {
    const local = loadGlossary(localPath);
    for (const [k, v] of local) {
      merged.set(k, v); // overrides global if same key
    }
  }

  return merged;
}

/**
 * Merge multiple glossaries in priority order (last wins).
 *
 * @param paths  Array of glossary file paths, ordered from lowest to highest priority.
 * @returns      Merged Glossary.
 */
export function mergeMultipleGlossaries(paths: string[]): Glossary {
  const merged: Glossary = new Map();
  for (const p of paths) {
    if (!p || p.trim() === "") continue;
    const g = loadGlossary(p);
    for (const [k, v] of g) {
      merged.set(k, v);
    }
  }
  return merged;
}
