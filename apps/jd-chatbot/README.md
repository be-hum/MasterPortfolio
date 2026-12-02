# JD Chatbot (Standalone Consumer App)

MasterPortfolio가 AWS S3(`users/<user_id>/master-record.json`)에 동기화한 Master Record를 기반으로, Amazon Bedrock Converse API(Prompt Caching 포함)를 호출해 채용 공고(JD) 분석, STAR 경험 매칭, 자소서 초안 및 압박 면접 질문을 제공하는 독립 CLI · 웹 UI 애플리케이션입니다.

## 설정

```bash
cp .env.example .env
# MP_API_BASE_URL, MP_API_KEY, MP_USER_ID 값을 입력
```

## 실행

```bash
npm run build

# 1. 대화형 CLI 실행
node dist/src/cli.js
node dist/src/cli.js --jd ./sample-jd.txt --mode reasoning --once

# 2. 독립 웹 UI 실행 (http://127.0.0.1:4328)
node dist/src/cli.js --ui
```

## 테스트

```bash
npm run typecheck && npm run build && npm test
```
