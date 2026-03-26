# Requirements

---

## REQ-001: 프롬프트 특화 KR→EN 번역
- **ID**: REQ-001
- **Context**: 범용 번역기는 LLM 프롬프트의 기술 용어와 지시 구조를 올바르게 번역하지 못함
- **Inputs**: 한국어 프롬프트 텍스트 (string, UTF-8, 1~10000 토큰)
- **Outputs**: 영어 프롬프트 텍스트 (string, UTF-8)
- **Constraints**: 로컬 LLM만 사용 (외부 API 호출 금지), 응답 ≤ 30초 (500토큰 기준)
- **Acceptance Criteria**:
  - Given 기술 용어가 포함된 한국어 프롬프트, When 번역 실행, Then 용어 사전에 등록된 기술 용어의 95% 이상이 정확히 보존됨
  - Given 지시 강도 표현이 포함된 프롬프트, When 번역 실행, Then "반드시"→MUST, "~하지 말 것"→NEVER 등 강도 매핑 정확도 90% 이상
- **Tests**: unit (용어 보존율), integration (전체 파이프라인 번역 품질)
- **Evidence**: glossary_preservation_test.json, intensity_mapping_test.json

---

## REQ-002: 구조 보존 (Structure Preservation)
- **ID**: REQ-002
- **Context**: 프롬프트에는 XML 태그, Markdown, 변수 플레이스홀더 등 번역하면 안 되는 구조 요소가 포함됨
- **Inputs**: 구조 요소가 포함된 한국어 프롬프트
- **Outputs**: 구조 요소가 원본과 동일하게 보존된 영어 프롬프트
- **Constraints**: 구조 요소 내부 텍스트는 번역하지 않음
- **Acceptance Criteria**:
  - Given XML 태그가 포함된 프롬프트, When 번역 실행, Then 모든 XML 태그가 원본과 동일하게 출력됨 (태그 보존율 100%)
  - Given `{{variable}}` 플레이스홀더가 포함된 프롬프트, When 번역 실행, Then 모든 플레이스홀더가 변형 없이 보존됨
  - Given 코드블록이 포함된 프롬프트, When 번역 실행, Then 코드블록 내용이 번역되지 않고 그대로 유지됨
- **Tests**: unit (태그 보존), unit (플레이스홀더 보존), unit (코드블록 보존)
- **Evidence**: structure_preservation_test.json

---

## REQ-003: 자동 역번역 크로스체크
- **ID**: REQ-003
- **Context**: 현재 수동으로 역번역 후 눈으로 비교하는 비효율적 워크플로
- **Inputs**: 원본 한국어 프롬프트 + 번역된 영어 프롬프트
- **Outputs**: 역번역된 한국어 텍스트 + 의미 차이 리포트
- **Constraints**: 역번역도 로컬 LLM 사용
- **Acceptance Criteria**:
  - Given 번역 완료된 프롬프트, When 크로스체크 실행, Then 원본과 역번역 텍스트가 나란히 표시됨
  - Given 의미 차이가 있는 번역, When 크로스체크 실행, Then 차이 구간이 하이라이트로 표시되고 용어 보존율 점수가 산출됨
- **Tests**: integration (크로스체크 파이프라인), unit (diff 하이라이트 정확도)
- **Evidence**: crosscheck_demo.json

---

## REQ-004: 커스텀 용어 사전
- **ID**: REQ-004
- **Context**: LLM/AI 용어는 빠르게 변하므로 사용자가 직접 관리할 수 있어야 함
- **Inputs**: 용어 쌍 (KR term ↔ EN term) + 선택적 설명
- **Outputs**: 업데이트된 용어 사전 파일
- **Constraints**: JSON 또는 YAML 형식, 프로젝트별/글로벌 용어 사전 분리 가능
- **Acceptance Criteria**:
  - Given 사용자가 새 용어를 추가, When 다음 번역 실행, Then 해당 용어가 즉시 반영됨
  - Given 프로젝트 폴더에 로컬 용어 사전 존재, When 번역 실행, Then 글로벌 사전 위에 로컬 사전이 오버라이드 적용됨
- **Tests**: unit (사전 로딩), unit (오버라이드 우선순위)
- **Evidence**: glossary_override_test.json

---

## REQ-005: VS Code 통합
- **ID**: REQ-005
- **Context**: 프롬프트 작성 환경인 VS Code에서 컨텍스트 전환 없이 번역 수행
- **Inputs**: VS Code 에디터에서 선택한 텍스트 또는 전체 파일
- **Outputs**: 번역 결과를 사이드 패널, 새 탭, 또는 인라인으로 표시
- **Constraints**: VS Code Extension API 호환 (v1.80+)
- **Acceptance Criteria**:
  - Given 텍스트 선택 후 커맨드 팔레트에서 "Translate Prompt" 실행, When 번역 완료, Then 결과가 사이드 패널에 원본/번역/역번역 3단 비교로 표시됨
  - Given 키보드 단축키(Ctrl+Shift+T) 입력, When 텍스트가 선택되어 있으면, Then 즉시 번역 시작
- **Tests**: e2e (VS Code 내 번역 워크플로)
- **Evidence**: vscode_integration_demo.gif

---

## REQ-006: 토큰 카운트 비교
- **ID**: REQ-006
- **Context**: 번역의 목적이 토큰 절약이므로 실제 절감량을 확인할 수 있어야 함
- **Inputs**: 원본 한국어 텍스트 + 번역된 영어 텍스트
- **Outputs**: 토큰 수 비교 (KR tokens vs EN tokens, 절감율 %)
- **Constraints**: tiktoken 또는 동등한 토크나이저 사용
- **Acceptance Criteria**:
  - Given 번역 완료, When 토큰 카운트 표시, Then 한국어/영어 토큰 수와 절감율(%)이 정확히 표시됨
- **Tests**: unit (토큰 카운트 정확도)
- **Evidence**: token_count_test.json

---

## REQ-007: 지시 강도 매핑 (Instruction Intensity Mapping)
- **ID**: REQ-007
- **Context**: 프롬프트에서 지시 강도는 LLM 행동에 직접 영향을 미침. "반드시" vs "가능하면"이 번역에서 뒤바뀌면 치명적
- **Inputs**: 지시 강도 표현이 포함된 한국어 텍스트
- **Outputs**: 강도가 정확히 매핑된 영어 텍스트
- **Constraints**: 사전 정의된 강도 매핑 테이블 사용
- **Acceptance Criteria**:
  - Given 아래 매핑 테이블의 한국어 표현, When 번역 실행, Then 대응하는 영어 표현으로 번역됨:
    | KR | EN |
    |---|---|
    | 반드시 ~해야 한다 | MUST |
    | ~하지 말 것 / 절대 ~하지 마 | NEVER / MUST NOT |
    | ~하면 좋다 / 권장 | SHOULD |
    | ~할 수 있다 / 선택적 | MAY / OPTIONAL |
    | ~하지 않는 것이 좋다 | SHOULD NOT |
- **Tests**: unit (각 강도 레벨 매핑 테스트)
- **Evidence**: intensity_mapping_test.json
