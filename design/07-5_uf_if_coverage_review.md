# UF → IF Coverage Review

## Coverage Matrix

| REQ | IF | Required Capability | Covering UFs | Status |
|-----|-----|---------------------|--------------|--------|
| REQ-001 | IF-02 | 프롬프트 특화 KR→EN 번역 | UF-04, UF-05, UF-06, UF-07 | PASS |
| REQ-002 | IF-01 | 구조 보존 | UF-01, UF-02, UF-08 | PASS |
| REQ-003 | IF-03 | 자동 역번역 크로스체크 | UF-09, UF-10 | PASS |
| REQ-004 | IF-04 | 커스텀 용어 사전 | UF-13, UF-14, UF-15 | PASS |
| REQ-005 | IF-06 | VS Code 통합 | UF-19, UF-20, UF-21, UF-22 | PASS |
| REQ-006 | IF-03 | 토큰 카운트 비교 | UF-12 | PASS |
| REQ-007 | IF-02 | 지시 강도 매핑 | UF-05 | PASS |

## I/O Chain Continuity Check

```
UF-19 (user action)
  → UF-01 (text → structures)
  → UF-02 (text + structures → segments[])
  → UF-03 (text + segments → prompt_type + strategy)
  → UF-13/14 (file paths → merged glossary)     [parallel]
  → UF-04 (segments + glossary → marked_segments)
  → UF-05 (marked_segments → marked_segments + intensity)
  → UF-06 (marked_segments + type + strategy → llm_prompt)
  → UF-16 (prompt → response)                    [via UF-07]
  → UF-08 (translated + preserved → final_text)
  → UF-09 (english → back_korean)                [via UF-16]
  → UF-10 (original + back → diff_result)
  → UF-11 (all inputs → quality_report)
  → UF-12 (kr_text + en_text → token_comparison)
  → UF-20 (all results → rendered panel)
  → UF-21 (pipeline state → status bar update)
```

**Type/Shape 연속성**: 모든 인접 UF 간 output→input 타입이 일치함. ✅

## Gap Analysis
- **UNCOVERED**: 없음. 모든 REQ의 Acceptance Criteria가 최소 1개 UF에 의해 커버됨.

## Redundancy Analysis
- **UF-07과 UF-09**: 둘 다 LLM 호출을 수행하지만, UF-07은 KR→EN 번역, UF-09는 EN→KR 역번역으로 방향이 다름. 내부적으로 UF-16(Ollama Client)을 공유하므로 코드 중복 없음. → NOT REDUNDANT
- **UF-06**: Translation Prompt Builder는 KR→EN 전용. UF-09의 역번역 프롬프트는 별도 조립 필요 → UF-09 내부에 간소화된 프롬프트 빌더 포함으로 결정. → ACCEPTABLE

## Decision
모든 커버리지 PASS, 갭 없음, 중복 없음. Stage 8로 진행.
