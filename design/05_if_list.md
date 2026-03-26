# Integration Function (IF) List

## System Boundary

```
┌─────────────────────────────────────────────────────────┐
│                    VS Code Extension                     │
│                                                         │
│  ┌──────────┐   ┌──────────────┐   ┌────────────────┐  │
│  │ IF-01    │──→│ IF-02        │──→│ IF-03          │  │
│  │ Input    │   │ Translation  │   │ CrossCheck     │  │
│  │ Pipeline │   │ Engine       │   │ & Reporting    │  │
│  └──────────┘   └──────────────┘   └────────────────┘  │
│       ↕               ↕                   ↕             │
│  ┌──────────┐   ┌──────────────┐   ┌────────────────┐  │
│  │ IF-04    │   │ IF-05        │   │ IF-06          │  │
│  │ Glossary │   │ LLM Backend  │   │ VS Code UI     │  │
│  │ Manager  │   │ (Ollama)     │   │ Integration    │  │
│  └──────────┘   └──────────────┘   └────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

---

## IF-01: Input Pipeline
- **Goal**: 원본 한국어 프롬프트를 수신하고, 번역 가능한 단위로 전처리
- **Inputs**: raw Korean prompt text (string, UTF-8, 1~10000 tokens)
- **Outputs**: preprocessed segments (array of {text: string, type: "translatable" | "preserved", original_index: number})
- **Constraints**: 구조 요소(XML, Markdown, 코드블록, 플레이스홀더)는 "preserved"로 분류
- **Linked REQs**: REQ-002 (구조 보존)

---

## IF-02: Translation Engine
- **Goal**: 전처리된 세그먼트를 프롬프트 도메인에 특화된 방식으로 KR→EN 번역
- **Inputs**: preprocessed segments (from IF-01), glossary (from IF-04)
- **Outputs**: translated segments (array of {text: string, type: string, original_index: number})
- **Constraints**: 로컬 LLM만 사용, ≤30초/500토큰, 용어 사전 강제 적용
- **Linked REQs**: REQ-001 (프롬프트 특화 번역), REQ-007 (강도 매핑)

---

## IF-03: CrossCheck & Reporting
- **Goal**: 번역 결과의 품질을 자동 역번역 + 의미 비교로 검증하고 리포트 생성
- **Inputs**: original Korean text, translated English text, glossary
- **Outputs**: crosscheck report {back_translated: string, diff_highlights: array, glossary_score: float, intensity_score: float, token_comparison: {kr: int, en: int, savings_pct: float}}
- **Constraints**: 역번역도 로컬 LLM 사용
- **Linked REQs**: REQ-003 (크로스체크), REQ-006 (토큰 카운트)

---

## IF-04: Glossary Manager
- **Goal**: 기술 용어 사전을 로드, 관리, 검색하고 번역 시 강제 적용
- **Inputs**: glossary file path(s), user CRUD operations
- **Outputs**: resolved glossary (Map<string, string>), 글로벌+로컬 병합 결과
- **Constraints**: JSON 형식, 프로젝트 로컬 > 글로벌 우선순위
- **Linked REQs**: REQ-004 (커스텀 용어 사전), REQ-007 (강도 매핑)

---

## IF-05: LLM Backend (Ollama)
- **Goal**: Ollama API를 통해 로컬 LLM에 번역/역번역 요청 전달 및 응답 수신
- **Inputs**: prompt string, model name, generation parameters
- **Outputs**: generated text string
- **Constraints**: Ollama REST API (localhost:11434), 타임아웃 60초
- **Linked REQs**: (모든 REQ의 인프라 의존)

---

## IF-06: VS Code UI Integration
- **Goal**: VS Code 에디터와 통합하여 커맨드, 사이드 패널, 상태바 등 UI 제공
- **Inputs**: user actions (command palette, keybinding, context menu)
- **Outputs**: rendered translation results (side panel with 3-way comparison), status bar indicators
- **Constraints**: VS Code Extension API v1.80+, Webview API for side panel
- **Linked REQs**: REQ-005 (VS Code 통합)
