# Verification & Evidence Planning

---

## 1. Unit Tests

### UT-01: Structure Detection (UF-01)
| Test Case | Input | Expected Output |
|-----------|-------|-----------------|
| XML 태그 | `<system>지시문</system>` | type:"xml", content:`<system>`, `</system>` |
| 코드블록 | ` ```python\nprint("hi")\n``` ` | type:"code_block" |
| 플레이스홀더 | `{{user_name}}에게` | type:"placeholder", content:`{{user_name}}` |
| URL | `참고: https://example.com` | type:"url" |
| 중첩 태그 | `<a><b>text</b></a>` | 최외부 매치 |
| **Pass Criteria**: 정확도 ≥ 95% (50 test cases)

### UT-02: Segment Splitting (UF-02)
| Test Case | Expected |
|-----------|----------|
| Round-trip: split → rejoin = original | byte-identical match |
| 전체 보존 텍스트 | segments[0].type = "preserved" |
| 전체 번역 텍스트 | segments[0].type = "translatable" |
| **Pass Criteria**: Round-trip 100% 일치

### UT-03: Glossary Injection (UF-04)
| Test Case | Glossary | Input | Expected |
|-----------|----------|-------|----------|
| 단일 용어 | {프롬프트: prompt} | "프롬프트를 작성" | hit: {kr:"프롬프트", en:"prompt"} |
| 복합 용어 | {체인 오브 쏘트: chain-of-thought} | "체인 오브 쏘트를 사용" | longest match |
| **Pass Criteria**: 매칭 정확도 ≥ 95%

### UT-04: Intensity Mapping (UF-05)
| Input Pattern | Expected Mapping | Level |
|---------------|------------------|-------|
| "반드시 ~해야 한다" | MUST | 5 |
| "~하지 말 것" | NEVER / MUST NOT | 5 |
| "~하면 좋다" | SHOULD | 3 |
| "~할 수 있다" | MAY | 1 |
| "~하지 않는 것이 좋다" | SHOULD NOT | 2 |
| **Pass Criteria**: 매핑 정확도 ≥ 90%

### UT-05: Token Counter (UF-12)
| Input (KR) | Expected KR Tokens | Expected EN Tokens |
|------------|--------------------|--------------------|
| "안녕하세요" | ~3-4 (cl100k) | "Hello" ~1 |
| **Pass Criteria**: tiktoken 기준값과 ±0 일치

---

## 2. Integration Tests

### IT-01: Full Translation Pipeline (IF-01 → IF-02)
- **Input**: 기술 용어 5개 + 강도 표현 3개 + XML 태그 2개가 포함된 한국어 프롬프트 (300토큰)
- **Expected**: 영어 번역 결과에서 용어 5/5 보존, 강도 3/3 매핑, 태그 2/2 보존
- **Pass Criteria**: 용어 보존 ≥ 4/5, 강도 매핑 ≥ 2/3, 태그 보존 = 2/2

### IT-02: CrossCheck Pipeline (IF-02 → IF-03)
- **Input**: IT-01의 번역 결과
- **Expected**: 역번역 + diff + quality score가 정상 생성됨
- **Pass Criteria**: quality_report의 모든 필드가 null이 아닌 유효한 값

### IT-03: Glossary Override (IF-04 → IF-02)
- **Input**: 글로벌 사전 {온도: temperature}, 로컬 사전 {온도: temp_value}
- **Expected**: 로컬 사전의 "temp_value"가 적용됨
- **Pass Criteria**: 번역 결과에 "temp_value" 포함

---

## 3. E2E Tests

### E2E-01: VS Code Workflow
1. VS Code에서 한국어 프롬프트 파일 열기
2. 텍스트 선택 → "Translate Prompt" 명령 실행
3. 사이드 패널에 원본/번역/역번역 3단 표시 확인
4. 토큰 카운트 & 품질 점수 표시 확인
- **Pass Criteria**: 전체 워크플로가 에러 없이 완료, 30초 이내

### E2E-02: Ollama 미설치 상태
1. Ollama가 설치되지 않은 환경에서 확장 실행
2. "Translate Prompt" 명령 실행
3. 안내 메시지 표시 확인
- **Pass Criteria**: 적절한 에러 메시지 + 설치 안내 링크 표시

---

## 4. Golden Dataset (Benchmark)

총 20개의 한국어 프롬프트로 구성된 벤치마크 세트를 구축:

| Category | Count | Description |
|----------|-------|-------------|
| 시스템 프롬프트 (짧은) | 5 | 100토큰 이내, 역할 부여형 |
| 시스템 프롬프트 (긴) | 5 | 500~2000토큰, 복합 지시 |
| 유저 프롬프트 (단순) | 5 | 질문형, 50토큰 이내 |
| 유저 프롬프트 (복합) | 5 | 조건 + 예시 포함, 200토큰 이상 |

각 프롬프트에 대해 **전문가가 작성한 참조 번역(reference translation)**을 첨부하여 자동 품질 평가의 기준으로 사용.

---

## 5. Evidence Pack Structure

```
evidence_pack/
├── unit_tests/
│   ├── structure_detection.json
│   ├── segment_splitting.json
│   ├── glossary_injection.json
│   ├── intensity_mapping.json
│   └── token_counter.json
├── integration_tests/
│   ├── full_pipeline.json
│   ├── crosscheck_pipeline.json
│   └── glossary_override.json
├── e2e_tests/
│   ├── vscode_workflow.json
│   └── ollama_missing.json
├── benchmark/
│   ├── golden_dataset.json
│   └── benchmark_results.json
└── metadata.json   # run_id, commit_sha, model_version, timestamp
```

---

## 6. Regression Thresholds

| Metric | Baseline | Regression Threshold |
|--------|----------|---------------------|
| 용어 보존율 | 95% | < 90% → FAIL |
| 강도 매핑 정확도 | 90% | < 85% → FAIL |
| 구조 보존율 | 100% | < 98% → FAIL |
| 의미 충실도 | 0.85 | < 0.75 → FAIL |
| 평균 응답 시간 (500토큰) | 15초 | > 30초 → FAIL |
| 토큰 절감율 | 50% | < 30% → WARNING |
