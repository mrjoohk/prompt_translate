# IF Decomposition → UF Candidates

---

## IF-01: Input Pipeline

```
IF-01 Input Pipeline
├── UF-01  Structure Detector     ─ 텍스트에서 XML/MD/코드/변수 구조 요소 탐지
├── UF-02  Segment Splitter       ─ 번역 가능 텍스트와 보존 대상을 분리
└── UF-03  Prompt Type Classifier ─ 시스템/유저 프롬프트 유형 판별 (번역 전략 분기)
```

**Data Flow**: raw text → UF-01(구조 탐지) → UF-02(분할) → UF-03(유형 판별) → segments[]

---

## IF-02: Translation Engine

```
IF-02 Translation Engine
├── UF-04  Glossary Injector        ─ 세그먼트 내 용어 사전 매칭 & 마킹
├── UF-05  Intensity Mapper         ─ 지시 강도 표현 탐지 & 매핑 테이블 적용
├── UF-06  Translation Prompt Builder ─ 로컬 LLM에 보낼 번역 프롬프트 조립
├── UF-07  LLM Translator           ─ LLM 호출 & 응답 파싱
└── UF-08  Post-Processor           ─ 보존 세그먼트 재조립, 포맷 정리
```

**Data Flow**: segments[] → UF-04(용어 마킹) → UF-05(강도 마킹) → UF-06(프롬프트 조립) → UF-07(LLM 호출) → UF-08(재조립) → translated text

---

## IF-03: CrossCheck & Reporting

```
IF-03 CrossCheck & Reporting
├── UF-09  Back Translator     ─ EN→KR 역번역 수행
├── UF-10  Semantic Diff       ─ 원본 vs 역번역 의미 차이 분석
├── UF-11  Quality Scorer      ─ 용어 보존율, 강도 매핑 정확도, 구조 보존율 산출
└── UF-12  Token Counter       ─ KR/EN 토큰 수 비교 및 절감율 계산
```

**Data Flow**: (original, translated) → UF-09(역번역) → UF-10(diff) → UF-11(점수) + UF-12(토큰) → report

---

## IF-04: Glossary Manager

```
IF-04 Glossary Manager
├── UF-13  Glossary Loader     ─ JSON 파일 로드 & 파싱
├── UF-14  Glossary Merger     ─ 글로벌 + 로컬 사전 병합 (우선순위 적용)
└── UF-15  Glossary CRUD       ─ 용어 추가/수정/삭제 인터페이스
```

---

## IF-05: LLM Backend

```
IF-05 LLM Backend
├── UF-16  Ollama Client       ─ Ollama REST API 호출 래퍼
├── UF-17  Model Manager       ─ 사용 가능 모델 목록 조회, 모델 선택
└── UF-18  Health Checker      ─ Ollama 서버 상태 확인 & 연결 검증
```

---

## IF-06: VS Code UI Integration

```
IF-06 VS Code UI
├── UF-19  Command Handler     ─ 커맨드 팔레트 / 단축키 / 컨텍스트 메뉴 등록
├── UF-20  Side Panel Renderer ─ Webview 기반 3단 비교 패널 렌더링
├── UF-21  Status Bar Manager  ─ 번역 진행 상태, Ollama 연결 상태 표시
└── UF-22  Settings Provider   ─ VS Code 설정 UI (모델 선택, 사전 경로 등)
```

---

## Dependency Graph (Simplified)

```
UF-19 (Command) ──→ IF-01 ──→ IF-02 ──→ IF-03 ──→ UF-20 (Panel)
                      ↑          ↑          ↑
                   UF-03       UF-04      UF-09
                              UF-05
                                ↓
                   IF-04 ◄── UF-13,14,15
                   IF-05 ◄── UF-16,17,18
```
