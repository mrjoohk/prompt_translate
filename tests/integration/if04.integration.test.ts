/**
 * Integration Tests — IF-04: Glossary Manager
 *
 * Tests the full UF-13 → UF-14 → UF-15 chain.
 * No mocking — uses temp files.
 *
 * REQ-004 acceptance criteria:
 *   - New term added via upsert is immediately reflected in next load
 *   - Local glossary overrides global for same KR key
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  runIF04GlossaryManager,
  if04UpsertTerm,
  if04DeleteTerm,
  if04ListTerms,
  if04UpsertAndReload,
  assertIF04Postcondition,
  IF04Error,
} from "../../src/if/if04GlossaryManager";
import { extractTerms, extractIntensityMap } from "../../src/glossary/loader";

function writeTmp(data: object): string {
  const p = path.join(os.tmpdir(), `if04-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(p, JSON.stringify(data));
  return p;
}

afterEach(() => {
  // Clean up temp files created during each test
});

describe("IF-04 Integration: runIF04GlossaryManager", () => {

  test("IT-04-1: loads global glossary and returns correct term count", () => {
    const p = writeTmp({
      terms: { "프롬프트": "prompt", "토큰": "token", "온도": "temperature" },
      intensity_map: { "반드시": "MUST" },
    });
    const out = runIF04GlossaryManager({ globalPath: p, localPath: "" });

    expect(out.termCount).toBe(3);
    expect(out.intensityCount).toBe(1);
    expect(out.glossary.get("프롬프트")).toBe("prompt");
    assertIF04Postcondition(out);
    fs.unlinkSync(p);
  });

  test("IT-04-2: REQ-004 — local overrides global for same KR key", () => {
    const globalPath = writeTmp({ terms: { "온도": "temperature" } });
    const localPath  = writeTmp({ terms: { "온도": "temp_value" } });

    const out = runIF04GlossaryManager({ globalPath, localPath });
    expect(out.glossary.get("온도")).toBe("temp_value"); // local wins

    fs.unlinkSync(globalPath);
    fs.unlinkSync(localPath);
  });

  test("IT-04-3: local adds unique keys not in global", () => {
    const globalPath = writeTmp({ terms: { "프롬프트": "prompt" } });
    const localPath  = writeTmp({ terms: { "토큰": "token" } });

    const out = runIF04GlossaryManager({ globalPath, localPath });
    expect(out.glossary.get("프롬프트")).toBe("prompt");
    expect(out.glossary.get("토큰")).toBe("token");

    fs.unlinkSync(globalPath);
    fs.unlinkSync(localPath);
  });

  test("IT-04-4: both paths empty → empty glossary (no throw)", () => {
    const out = runIF04GlossaryManager({ globalPath: "", localPath: "" });
    expect(out.termCount).toBe(0);
    expect(out.intensityCount).toBe(0);
    assertIF04Postcondition(out);
  });

  test("IT-04-5: intensity_map entries correctly separated from terms", () => {
    const p = writeTmp({
      terms: { "프롬프트": "prompt" },
      intensity_map: { "반드시": "MUST", "하지 말 것": "MUST NOT" },
    });
    const out = runIF04GlossaryManager({ globalPath: p, localPath: "" });

    const terms = extractTerms(out.glossary);
    const intensity = extractIntensityMap(out.glossary);

    expect(terms.has("프롬프트")).toBe(true);
    expect(terms.has("반드시")).toBe(false);
    expect(intensity.get("반드시")).toBe("MUST");
    expect(intensity.get("하지 말 것")).toBe("MUST NOT");
    fs.unlinkSync(p);
  });
});

describe("IF-04 Integration: CRUD operations (UF-15)", () => {

  test("IT-04-6: REQ-004 — upsert + reload reflects new term immediately", () => {
    const globalPath = writeTmp({ terms: { "프롬프트": "prompt" } });
    const localPath  = path.join(os.tmpdir(), `if04-local-${Date.now()}.json`);

    if04UpsertTerm({ filePath: localPath, kr: "새 용어", en: "new term" });
    const out = runIF04GlossaryManager({ globalPath, localPath });

    expect(out.glossary.get("새 용어")).toBe("new term");
    expect(out.glossary.get("프롬프트")).toBe("prompt"); // global still present

    fs.unlinkSync(globalPath);
    fs.unlinkSync(localPath);
  });

  test("IT-04-7: if04UpsertAndReload convenience wrapper", () => {
    const globalPath = writeTmp({ terms: { "온도": "temperature" } });
    const localPath  = path.join(os.tmpdir(), `if04-local2-${Date.now()}.json`);

    const out = if04UpsertAndReload(
      { filePath: localPath, kr: "임베딩", en: "embedding" },
      globalPath
    );

    expect(out.glossary.get("임베딩")).toBe("embedding");
    expect(out.glossary.get("온도")).toBe("temperature");

    fs.unlinkSync(globalPath);
    fs.unlinkSync(localPath);
  });

  test("IT-04-8: deleteTerm removes a term from file", () => {
    const localPath = writeTmp({ terms: { "용어A": "termA", "용어B": "termB" } });

    const deleted = if04DeleteTerm(localPath, "용어A");
    expect(deleted).toBe(true);

    const list = if04ListTerms(localPath);
    expect(list.find(t => t.kr === "용어A")).toBeUndefined();
    expect(list.find(t => t.kr === "용어B")).toBeDefined();

    fs.unlinkSync(localPath);
  });

  test("IT-04-9: listTerms returns both terms and intensity entries", () => {
    const p = writeTmp({
      terms: { "프롬프트": "prompt" },
      intensity_map: { "반드시": "MUST" },
    });
    const list = if04ListTerms(p);
    const regular = list.filter(t => !t.isIntensity);
    const intensity = list.filter(t => t.isIntensity);

    expect(regular).toHaveLength(1);
    expect(intensity).toHaveLength(1);
    expect(intensity[0].kr).toBe("반드시");
    expect(intensity[0].en).toBe("MUST");

    fs.unlinkSync(p);
  });

  test("IT-04-10: IF04Error thrown for invalid glossary file", () => {
    expect(() =>
      runIF04GlossaryManager({ globalPath: "/nonexistent/path.json", localPath: "" })
    ).toThrow(IF04Error);
  });
});
