# Assumptions and Constraints

## Constraints

### C1 — Zero API Cost
번역 파이프라인은 외부 유료 API를 호출하지 않아야 한다.
Ollama 등 로컬 LLM 인퍼런스만 허용.

### C2 — VS Code Extension
VS Code Marketplace 배포 가능한 Extension 형태.
Node.js/TypeScript 기반, VS Code Extension API 사용.

### C3 — Latency
단일 프롬프트 번역(500토큰 기준) 응답 시간 ≤ 30초 (로컬 7B 모델 기준).
사용자 체감상 "기다릴 만한" 수준.

### C4 — Offline Capable
인터넷 연결 없이도 핵심 번역 기능 동작 가능해야 함.
(용어 사전, 로컬 LLM은 사전 다운로드 전제)

### C5 — Language Pair
KR→EN 번역이 주 기능. EN→KR 역번역은 크로스체크용.

## Boundary Conditions

### B1 — 입력 길이
- 최소: 1문장 (약 10토큰)
- 최대: 10,000토큰 (긴 시스템 프롬프트)
- 10,000토큰 초과 시 자동 분할 또는 경고

### B2 — 프롬프트 구조 요소
번역 대상이 아닌 보존 대상:
- XML/HTML 태그
- Markdown 문법 기호
- 코드 블록 내용
- 변수 플레이스홀더 (`{{...}}`, `{...}`)
- URL, 파일 경로

### B3 — 모델 크기
- 최소: 3B 파라미터 (저사양 환경)
- 권장: 7B~14B 파라미터
- 최대: 사용자 하드웨어에 따라 제한 없음

## Assumptions

### A1 — Ollama 사전 설치
사용자가 Ollama를 이미 설치했거나, 확장이 설치를 안내할 수 있다.

### A2 — 프롬프트 도메인 특화
입력이 항상 "LLM 프롬프트"임을 전제로 번역 전략을 최적화한다.
일반 문서 번역 품질은 보장하지 않는다.

### A3 — 용어 사전 업데이트
LLM/AI 분야의 용어는 빠르게 변하므로, 사용자가 용어 사전을 직접 추가/수정할 수 있어야 한다.

### A4 — 한국어 입력 품질
입력 한국어 프롬프트가 문법적으로 완전하다고 가정.
구어체/줄임말은 번역 품질 저하 가능 (이는 사용자에게 안내).
