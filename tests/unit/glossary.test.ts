/**
 * Unit tests for IF-04: Glossary Manager
 * UF-13 loadGlossary, UF-14 mergeGlossaries, UF-15 CRUD
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { loadGlossary, extractTerms, extractIntensityMap } from "../../src/glossary/loader";
import { mergeGlossaries } from "../../src/glossary/merger";
import { upsertTerm, deleteTerm, listTerms } from "../../src/glossary/crud";

function writeTempGlossary(data: object): string {
  const p = path.join(os.tmpdir(), `test-glossary-${Date.now()}.json`);
  fs.writeFileSync(p, JSON.stringify(data), "utf-8");
  return p;
}

// ─── UF-13: loadGlossary ─────────────────────────────────────

describe("UF-13: loadGlossary", () => {
  test("nominal: loads terms correctly", () => {
    const p = writeTempGlossary({
      terms: { "프롬프트": "prompt", "토큰": "token" },
      intensity_map: { "반드시": "MUST" },
    });
    const g = loadGlossary(p);
    expect(g.get("프롬프트")).toBe("prompt");
    expect(g.get("토큰")).toBe("token");
    expect(g.get("@intensity:반드시")).toBe("MUST");
    fs.unlinkSync(p);
  });

  test("nominal: extractTerms excludes intensity entries", () => {
    const p = writeTempGlossary({
      terms: { "프롬프트": "prompt" },
      intensity_map: { "반드시": "MUST" },
    });
    const g = loadGlossary(p);
    const terms = extractTerms(g);
    expect(terms.has("프롬프트")).toBe(true);
    expect(terms.has("@intensity:반드시")).toBe(false);
    fs.unlinkSync(p);
  });

  test("nominal: extractIntensityMap returns only intensity entries", () => {
    const p = writeTempGlossary({
      terms: { "프롬프트": "prompt" },
      intensity_map: { "반드시": "MUST" },
    });
    const g = loadGlossary(p);
    const intensity = extractIntensityMap(g);
    expect(intensity.get("반드시")).toBe("MUST");
    expect(intensity.has("프롬프트")).toBe(false);
    fs.unlinkSync(p);
  });

  test("edge: file not found throws Error", () => {
    expect(() => loadGlossary("/nonexistent/path/glossary.json")).toThrow("not found");
  });

  test("edge: invalid JSON throws Error", () => {
    const p = path.join(os.tmpdir(), `bad-json-${Date.now()}.json`);
    fs.writeFileSync(p, "not valid json");
    expect(() => loadGlossary(p)).toThrow("invalid JSON");
    fs.unlinkSync(p);
  });

  test("edge: empty filePath throws Error", () => {
    expect(() => loadGlossary("")).toThrow("empty");
  });

  test("edge: missing terms field throws Error", () => {
    const p = writeTempGlossary({ intensity_map: {} });
    expect(() => loadGlossary(p)).toThrow('"terms"');
    fs.unlinkSync(p);
  });
});

// ─── UF-14: mergeGlossaries ──────────────────────────────────

describe("UF-14: mergeGlossaries (REQ-004)", () => {
  test("REQ-004: local overrides global for same key", () => {
    const globalPath = writeTempGlossary({ terms: { "온도": "temperature" } });
    const localPath = writeTempGlossary({ terms: { "온도": "temp_value" } });
    const merged = mergeGlossaries(globalPath, localPath);
    expect(merged.get("온도")).toBe("temp_value"); // local wins
    fs.unlinkSync(globalPath);
    fs.unlinkSync(localPath);
  });

  test("nominal: unique keys from both are merged", () => {
    const globalPath = writeTempGlossary({ terms: { "프롬프트": "prompt" } });
    const localPath = writeTempGlossary({ terms: { "토큰": "token" } });
    const merged = mergeGlossaries(globalPath, localPath);
    expect(merged.get("프롬프트")).toBe("prompt");
    expect(merged.get("토큰")).toBe("token");
    fs.unlinkSync(globalPath);
    fs.unlinkSync(localPath);
  });

  test("nominal: global only (empty local) works", () => {
    const globalPath = writeTempGlossary({ terms: { "프롬프트": "prompt" } });
    const merged = mergeGlossaries(globalPath, "");
    expect(merged.get("프롬프트")).toBe("prompt");
    fs.unlinkSync(globalPath);
  });

  test("edge: both empty returns empty Map", () => {
    const merged = mergeGlossaries("", "");
    expect(merged.size).toBe(0);
  });
});

// ─── UF-15: CRUD ─────────────────────────────────────────────

describe("UF-15: Glossary CRUD", () => {
  test("REQ-004: upsert adds new term, immediately readable", () => {
    const p = path.join(os.tmpdir(), `crud-test-${Date.now()}.json`);
    upsertTerm(p, "새 용어", "new term");
    const loaded = loadGlossary(p);
    expect(loaded.get("새 용어")).toBe("new term");
    fs.unlinkSync(p);
  });

  test("nominal: upsert updates existing term", () => {
    const p = writeTempGlossary({ terms: { "프롬프트": "prompt" } });
    upsertTerm(p, "프롬프트", "prompt_v2");
    const loaded = loadGlossary(p);
    expect(loaded.get("프롬프트")).toBe("prompt_v2");
    fs.unlinkSync(p);
  });

  test("nominal: deleteTerm removes an existing term", () => {
    const p = writeTempGlossary({ terms: { "프롬프트": "prompt" } });
    const deleted = deleteTerm(p, "프롬프트");
    expect(deleted).toBe(true);
    const loaded = loadGlossary(p);
    expect(loaded.has("프롬프트")).toBe(false);
    fs.unlinkSync(p);
  });

  test("edge: deleteTerm returns false for non-existent key", () => {
    const p = writeTempGlossary({ terms: {} });
    expect(deleteTerm(p, "없는키")).toBe(false);
    fs.unlinkSync(p);
  });

  test("nominal: listTerms returns all terms", () => {
    const p = writeTempGlossary({
      terms: { "프롬프트": "prompt", "토큰": "token" },
      intensity_map: { "반드시": "MUST" },
    });
    const list = listTerms(p);
    expect(list.filter((t) => !t.isIntensity)).toHaveLength(2);
    expect(list.filter((t) => t.isIntensity)).toHaveLength(1);
    fs.unlinkSync(p);
  });

  test("edge: upsert with empty kr throws Error", () => {
    const p = path.join(os.tmpdir(), `crud-err-${Date.now()}.json`);
    expect(() => upsertTerm(p, "", "value")).toThrow();
  });
});
