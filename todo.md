# 테스트 실패 TODO

## 1. `OllamaModel`에 `modifiedAt` 필드 누락
**실패 파일**: `tests/integration/pipeline.integration.test.ts:80`, `tests/integration/if05.integration.test.ts:61`
**원인**: 테스트 픽스처가 `{ name, size, digest, modifiedAt }` 형태로 `OllamaModel` 객체를 생성하지만, `src/types.ts:155-159`의 인터페이스에는 `modifiedAt` 필드가 없음.
**수정 위치**: `src/types.ts` — `OllamaModel` 인터페이스에 `modifiedAt: string` 추가.

---

## 2. `TranslationMeta`에 `promptType` 필드 누락
**실패 파일**: `tests/integration/pipeline.integration.test.ts:286`
**원인**: 테스트가 `result.meta.promptType`을 string으로 기대하지만, `src/types.ts:72-77`의 `TranslationMeta` 인터페이스에 `promptType` 필드가 없음. 파이프라인에서 IF-01이 결정한 `promptType`을 최종 메타 객체로 전달하는 코드도 없음.
**수정 위치**:
- `src/types.ts` — `TranslationMeta`에 `promptType: PromptType` 추가.
- `src/if/pipeline.ts` (또는 오케스트레이터) — IF-01 출력의 `promptType`을 `meta`에 포함하도록 수정.

---

## 3. `TokenComparison` 테스트 픽스처에 `savingsAbsolute` 필드 누락
**실패 파일**: `tests/integration/if03.integration.test.ts:175`, `:211`, `:212`
**원인**: 테스트가 `{ krTokens, enTokens, savingsPct }` 만으로 `TokenComparison` 객체를 수동 생성하는데, `src/types.ts:118-123`에는 `savingsAbsolute: number`가 필수 필드로 선언되어 있어 TypeScript 타입 오류 발생. 실제 `countTokens()` 구현은 이 필드를 올바르게 반환하고 있으므로, 소스 버그가 아닌 테스트 픽스처 누락 문제임.
**수정 위치**: `tests/integration/if03.integration.test.ts` — 3곳의 `TokenComparison` 리터럴에 `savingsAbsolute: krTokens - enTokens` 추가.

---

## 4. `writeTempGlossary`의 파일명 충돌 (glossary 병합 테스트 실패)
**실패 파일**: `tests/unit/glossary.test.ts:96`
**원인**: `writeTempGlossary`가 파일명에 `Date.now()`를 사용하는데, 동일 테스트 내에서 연속 호출 시 밀리초 정밀도 충돌로 `globalPath === localPath`가 되는 경우 발생. 두 번째 `writeFileSync`가 첫 번째 파일을 덮어써서 `"프롬프트": "prompt"` 항목이 사라짐. 결과적으로 `merged.get("프롬프트")`가 `undefined` 반환.
**수정 위치**: `tests/unit/glossary.test.ts:14` — `Date.now()` 대신 `Date.now() + Math.random()` 또는 카운터 변수를 써서 파일명이 겹치지 않도록 수정.

---

## 5. IT-02-2: XML 태그 단위 분리로 인한 플레이스홀더 수 불일치 → `trim()` 오류
**실패 파일**: `tests/integration/if02.integration.test.ts:74` (IT-02-2)
**원인**: `detectStructures`의 XML 패턴(`/<\/?[a-zA-Z]...>/g`)이 태그 쌍 전체가 아닌 **개별 태그**를 각각 매칭함. 입력 `"<system>규칙</system> 반드시 JSON으로 응답하세요. <user>질문</user>"`는 `[KEEP_0]=<system>`, `[KEEP_1]=</system>`, `[KEEP_2]=<user>`, `[KEEP_3]=</user>` 4개의 보존 항목을 생성함. 반면 테스트 mock은 `"[KEEP_0] You MUST respond in JSON. [KEEP_1]"`만 반환하므로 `[KEEP_2]`, `[KEEP_3]`이 없음. `findMissingKeeps`가 누락을 감지해 재시도를 트리거하지만, 두 번째 `ollamaGenerate` 호출에는 mock 값이 없어 `undefined`가 반환됨 → `undefined.trim()` 에러 발생.
**수정 방향**: 테스트 mock 값을 4개의 플레이스홀더를 모두 포함하도록 변경 (`"[KEEP_0]규칙[KEEP_1] You MUST respond in JSON. [KEEP_2]질문[KEEP_3]"`) 하고 재시도 대비 두 번째 mock 값도 추가. 또는 XML 태그를 쓰지 않는 더 단순한 입력으로 테스트 의도를 재작성.

---

## 6. IT-02-5: `console.warn` — `[KEEP_1]`이 mock 출력에 없음 (테스트는 통과하나 경고 발생)
**실패 파일**: `tests/integration/if02.integration.test.ts:130` (IT-02-5, warn만 발생, 실패 아님)
**원인**: 5번과 동일 원인. `"<system>규칙</system> 번역할 내용"` 입력이 `[KEEP_0]=<system>`, `[KEEP_1]=</system>` 2개 항목을 생성하는데, 재시도 mock `"[KEEP_0] Translated with placeholder"`에는 `[KEEP_1]`이 없음. `postProcess`의 폴백 로직(누락 시 원본 앞에 붙임)으로 테스트 어서션(`retryCount=1`, `toContain("<system>")`)은 통과하지만 경고가 남음.
**수정 방향**: IT-02-5 재시도 mock을 `"[KEEP_0] Translated with placeholder [KEEP_1]"`로 업데이트해 경고 제거.
