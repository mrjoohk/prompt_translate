/**
 * IF-04: Glossary Manager
 * UF-15 — Glossary CRUD
 */

import * as fs from "fs";
import * as path from "path";
import { GlossaryFile } from "../types";

function readGlossaryFile(filePath: string): GlossaryFile {
  if (!fs.existsSync(filePath)) {
    return { terms: {}, intensity_map: {} };
  }
  const raw = fs.readFileSync(filePath, "utf-8");
  return JSON.parse(raw) as GlossaryFile;
}

function writeGlossaryFile(filePath: string, data: GlossaryFile): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

/**
 * UF-15 — Add or update a term in a glossary file.
 *
 * @param filePath  Target glossary JSON path (created if absent).
 * @param kr        Korean term key.
 * @param en        English translation value.
 * @param isIntensity  If true, writes to `intensity_map` instead of `terms`.
 */
export function upsertTerm(
  filePath: string,
  kr: string,
  en: string,
  isIntensity = false
): void {
  if (!kr || !en) throw new Error("upsertTerm: kr and en must not be empty");
  const data = readGlossaryFile(filePath);
  if (isIntensity) {
    data.intensity_map = data.intensity_map ?? {};
    data.intensity_map[kr.trim()] = en.trim();
  } else {
    data.terms[kr.trim()] = en.trim();
  }
  writeGlossaryFile(filePath, data);
}

/**
 * UF-15 — Delete a term from a glossary file.
 *
 * @param filePath  Target glossary JSON path.
 * @param kr        Korean term key to remove.
 * @param isIntensity  If true, deletes from `intensity_map`.
 * @returns         true if the key existed and was deleted, false if not found.
 */
export function deleteTerm(
  filePath: string,
  kr: string,
  isIntensity = false
): boolean {
  if (!fs.existsSync(filePath)) return false;
  const data = readGlossaryFile(filePath);
  const map = isIntensity ? (data.intensity_map ?? {}) : data.terms;
  const key = kr.trim();
  if (!(key in map)) return false;
  delete map[key];
  writeGlossaryFile(filePath, data);
  return true;
}

/**
 * UF-15 — List all terms in a glossary file.
 *
 * @param filePath  Glossary JSON path.
 * @returns         Array of { kr, en, isIntensity } objects.
 */
export function listTerms(
  filePath: string
): Array<{ kr: string; en: string; isIntensity: boolean }> {
  if (!fs.existsSync(filePath)) return [];
  const data = readGlossaryFile(filePath);
  const results: Array<{ kr: string; en: string; isIntensity: boolean }> = [];
  for (const [k, v] of Object.entries(data.terms)) {
    results.push({ kr: k, en: v, isIntensity: false });
  }
  for (const [k, v] of Object.entries(data.intensity_map ?? {})) {
    results.push({ kr: k, en: v, isIntensity: true });
  }
  return results;
}
