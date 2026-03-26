# Architecture Overview — PromptTranslate

## Tech Stack

| Layer | Technology | Reason |
|-------|-----------|--------|
| Extension Runtime | TypeScript + VS Code Extension API | VS Code 네이티브 |
| UI (Side Panel) | Webview (HTML/CSS/JS) | 3단 비교 UI 렌더링 |
| LLM Backend | Ollama REST API (localhost:11434) | 무료 로컬 추론 |
| Tokenizer | js-tiktoken (npm) | 브라우저/Node 호환 토큰 카운터 |
| Glossary | JSON files | 단순, 편집 용이 |

## Recommended Ollama Models

| Model | Size | VRAM | 번역 품질 | Speed |
|-------|------|------|-----------|-------|
| qwen2.5:7b | 4.4GB | 6GB | ★★★★☆ | ★★★★☆ |
| qwen2.5:14b | 8.9GB | 12GB | ★★★★★ | ★★★☆☆ |
| gemma2:9b | 5.4GB | 8GB | ★★★★☆ | ★★★★☆ |
| llama3.1:8b | 4.7GB | 6GB | ★★★☆☆ | ★★★★★ |

**권장**: qwen2.5:7b (한국어 이해력 우수, 적당한 크기)

## Data Flow (전체 파이프라인)

```
[User selects Korean text in VS Code]
         │
         ▼
┌─ IF-01: Input Pipeline ──────────────────────────┐
│  UF-01 Structure Detector                        │
│    → 정규식으로 XML/MD/코드/변수 위치 탐지        │
│  UF-02 Segment Splitter                          │
│    → translatable / preserved 분리               │
│  UF-03 Prompt Type Classifier                    │
│    → system / user / mixed 판별                  │
└──────────────────────────────────────────────────┘
         │ segments[], prompt_type, strategy
         ▼
┌─ IF-04: Glossary Manager (병렬 로딩) ────────────┐
│  UF-13 Glossary Loader → JSON 파싱               │
│  UF-14 Glossary Merger → global + local 병합     │
└──────────────────────────────────────────────────┘
         │ merged glossary
         ▼
┌─ IF-02: Translation Engine ──────────────────────┐
│  UF-04 Glossary Injector                         │
│    → 용어 매칭 & [[term→translation]] 마킹       │
│  UF-05 Intensity Mapper                          │
│    → "반드시"→MUST 등 강도 마킹                   │
│  UF-06 Translation Prompt Builder                │
│    → "You are a prompt translation specialist..." │
│    → 용어/강도 지시 삽입                          │
│    → [KEEP_N] 플레이스홀더로 보존 영역 처리       │
│  UF-07 LLM Translator                            │
│    → Ollama /api/generate 호출                   │
│  UF-08 Post-Processor                            │
│    → [KEEP_N] → 원본 구조 요소 복원               │
└──────────────────────────────────────────────────┘
         │ translated English prompt
         ▼
┌─ IF-03: CrossCheck & Reporting ──────────────────┐
│  UF-09 Back Translator (EN→KR via Ollama)        │
│  UF-10 Semantic Diff (문장별 유사도 비교)         │
│  UF-11 Quality Scorer                            │
│    → 용어 보존율 / 강도 정확도 / 구조 보존율      │
│    → 의미 충실도 / 종합 점수                      │
│  UF-12 Token Counter (tiktoken)                  │
│    → KR vs EN 토큰 수, 절감율%                   │
└──────────────────────────────────────────────────┘
         │ crosscheck report
         ▼
┌─ IF-06: VS Code UI ─────────────────────────────┐
│  UF-20 Side Panel Renderer                       │
│    ┌───────────┬───────────┬───────────┐         │
│    │  원본(KR)  │  번역(EN)  │ 역번역(KR) │         │
│    │           │           │           │         │
│    │ 차이 구간  │ 용어 하이  │ 차이 구간  │         │
│    │ 하이라이트 │ 라이트    │ 하이라이트 │         │
│    └───────────┴───────────┴───────────┘         │
│    ┌──────────────────────────────────┐          │
│    │ 📊 Quality Score: 92/100         │          │
│    │ 📝 용어 보존: 95% | 강도: 90%     │          │
│    │ 🔢 KR: 450tok → EN: 210tok (-53%)│          │
│    └──────────────────────────────────┘          │
│  UF-21 Status Bar: "PromptTranslate ✓ Ollama OK" │
└──────────────────────────────────────────────────┘
```

## File Structure (VS Code Extension)

```
prompt-translate/
├── package.json              # Extension manifest
├── tsconfig.json
├── src/
│   ├── extension.ts          # Entry point (UF-19)
│   ├── pipeline/
│   │   ├── inputPipeline.ts  # UF-01, UF-02, UF-03
│   │   ├── translationEngine.ts # UF-04~08
│   │   └── crossCheck.ts     # UF-09~12
│   ├── glossary/
│   │   ├── loader.ts         # UF-13
│   │   ├── merger.ts         # UF-14
│   │   └── crud.ts           # UF-15
│   ├── llm/
│   │   ├── ollamaClient.ts   # UF-16
│   │   ├── modelManager.ts   # UF-17
│   │   └── healthCheck.ts    # UF-18
│   ├── ui/
│   │   ├── sidePanel.ts      # UF-20
│   │   ├── statusBar.ts      # UF-21
│   │   └── settings.ts       # UF-22
│   └── webview/
│       ├── panel.html         # 3-way diff UI
│       ├── panel.css
│       └── panel.js
├── glossaries/
│   └── default.json          # 기본 용어 사전
├── test/
│   ├── unit/
│   ├── integration/
│   └── e2e/
└── .vscode/
    └── launch.json
```

## 핵심 설계 결정 (Key Design Decisions)

### 1. 왜 Papago 대신 로컬 LLM인가?
Papago는 범용 번역기로, 번역 프롬프트를 커스터마이즈할 수 없다. 로컬 LLM은 "너는 프롬프트 번역 전문가다"라는 시스템 프롬프트와 함께 용어 사전 강제, 강도 매핑 지시 등을 주입할 수 있어 프롬프트 도메인에 특화된 번역이 가능하다.

### 2. 왜 구조 보존을 전처리 단계에서 하는가?
LLM에게 "XML 태그를 번역하지 마"라고 지시하는 것보다, 애초에 구조 요소를 추출해서 플레이스홀더로 교체한 후 번역시키는 것이 훨씬 안정적이다. LLM이 태그를 변형하거나 삭제하는 사고를 원천 차단한다.

### 3. 왜 의미 차이 분석에 LLM을 사용하는가?
문자열 diff만으로는 "동의어 사용", "어순 변경" 등의 의미적 동등성을 판별할 수 없다. 로컬 LLM에게 "이 두 문장이 같은 의미인가?"를 물어보는 것이 가장 정확하다. 비용은 로컬이므로 0원.
