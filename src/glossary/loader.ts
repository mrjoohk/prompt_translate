/**
 * IF-04: Glossary Manager
 * UF-13 — Glossary Loader
 */

import * as fs from "fs";
import * as path from "path";
import { GlossaryFile, Glossary } from "../types";

/**
 * UF-13 — Load and parse a glossary JSON file into a flat KR→EN Map.
 *
 * Merges `terms` and `intensity_map` into a single Map.
 * `intensity_map` keys are prefixed with "@intensity:" to avoid collision.
 *
 * @param filePath  Absolute path to a glossary JSON file.
 * @returns         Flat Map<string, string> of KR term → EN term.
 * @throws          Error if file does not exist or is malformed JSON.
 *
 * @example
 * const g = loadGlossary("/home/user/.vscode/prompt-translate/default.json");
 * g.get("프롬프트") // → "prompt"
 */
export function loadGlossary(filePath: string): Glossary {
  if (!filePath || filePath.trim() === "") {
    throw new Error("loadGlossary: filePath must not be empty");
  }

  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`loadGlossary: file not found: ${resolved}`);
  }

  let raw: string;
  try {
    raw = fs.readFileSync(resolved, "utf-8");
  } catch (e) {
    throw new Error(`loadGlossary: cannot read file: ${(e as Error).message}`);
  }

  let parsed: GlossaryFile;
  try {
    parsed = JSON.parse(raw) as GlossaryFile;
  } catch (e) {
    throw new Error(`loadGlossary: invalid JSON in ${resolved}: ${(e as Error).message}`);
  }

  if (!parsed.terms || typeof parsed.terms !== "object") {
    throw new Error(`loadGlossary: missing "terms" object in ${resolved}`);
  }

  const glossary: Glossary = new Map();

  for (const [kr, en] of Object.entries(parsed.terms)) {
    if (typeof kr === "string" && typeof en === "string") {
      glossary.set(kr.trim(), en.trim());
    }
  }

  if (parsed.intensity_map) {
    for (const [kr, en] of Object.entries(parsed.intensity_map)) {
      if (typeof kr === "string" && typeof en === "string") {
        // Store intensity entries with a prefix so they don't conflict with regular terms
        glossary.set(`@intensity:${kr.trim()}`, en.trim());
      }
    }
  }

  return glossary;
}

/**
 * Extract only intensity-map entries from a loaded glossary.
 * Returns a plain Map without the "@intensity:" prefix.
 */
export function extractIntensityMap(glossary: Glossary): Map<string, string> {
  const intensity = new Map<string, string>();
  const prefix = "@intensity:";
  for (const [k, v] of glossary) {
    if (k.startsWith(prefix)) {
      intensity.set(k.slice(prefix.length), v);
    }
  }
  return intensity;
}

/**
 * Extract only regular (non-intensity) term entries from a loaded glossary.
 */
export function extractTerms(glossary: Glossary): Map<string, string> {
  const terms = new Map<string, string>();
  for (const [k, v] of glossary) {
    if (!k.startsWith("@intensity:")) {
      terms.set(k, v);
    }
  }
  return terms;
}
