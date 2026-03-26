# Problem Statement

## Project Name: PromptTranslate — KR→EN Prompt Translation VS Code Extension

## Background
LLM 프롬프트를 영어로 작성하면 한국어 대비 토큰 효율이 높다(동일 의미 기준 약 2~3배 절감).
현재 Austin은 네이버 Papago로 한국어→영어 번역 후, 영어→한국어 역번역으로 크로스체크하는 워크플로를 사용 중이다.

## Core Problem
Papago 등 범용 기계번역은 **LLM 프롬프트 도메인**에 최적화되어 있지 않아 두 가지 핵심 문제가 발생한다:

1. **기술 용어 오역**: "system prompt", "few-shot", "chain-of-thought", "temperature", "grounding" 등 LLM/AI 전문 용어가 일반 의미로 번역됨
2. **뉘앙스/의도 손실**: 프롬프트의 지시 강도(MUST vs SHOULD), 조건문 구조, 역할 부여 패턴 등 프롬프트 고유의 의미 구조가 번역 과정에서 변형됨

## Scope of Impact
- **사용자**: 프롬프트 엔지니어링을 수행하는 개발자/연구원
- **빈도**: 매일 수십 회 이상의 프롬프트 번역 발생
- **영향**: 번역 품질 저하 → LLM 응답 품질 저하 → 재작업 비용 증가

## Design Goals
- 토큰 비용 없이 (로컬 LLM 활용) 프롬프트 특화 번역 수행
- VS Code 내에서 원클릭으로 번역 + 크로스체크 완료
- 기술 용어 보존율 95% 이상, 의도 보존율 90% 이상
