# JD Chatbot (Standalone Consumer App)

MasterPortfolio가 AWS S3(`users/<user_id>/master-record.json`)에 동기화한 Master Record를 기반으로, **Amazon Bedrock Converse API**(Prompt Caching 포함)를 호출해 아래 결과를 제공하는 독립 CLI · 웹 UI 애플리케이션입니다.

1. 채용 공고(JD) **핵심 요구 역량 추출**
2. Master Record 내 **매칭 경험 및 STAR 근거 제시**
3. **맞춤형 자기소개서 초안 및 압박 면접 예상 질문** 생성 (멀티턴 후속 질의 지원)

## 설정 (선택)

별도 설정이나 로그인 없이도 기본 AWS API 엔드포인트와 PC별 자동 생성 익명 `user_id`로 바로 동작합니다.
직접 배포한 AWS 환경을 쓰려면 `.env`로 덮어쓸 수 있습니다:

```bash
cp .env.example .env
# MP_API_BASE_URL, MP_API_KEY, MP_USER_ID, AWS_REGION 값을 입력
```

- `fast` 모드(기본): 경량 모델(`BEDROCK_MODEL_ID`, 기본 `us.amazon.nova-lite-v1:0`)
- `reasoning` 모드: 추론용 모델(`BEDROCK_REASONING_MODEL_ID`, 기본 `us.anthropic.claude-sonnet-4-6`)
- 로컬 S3 동기화 키(`MP_S3_BUCKET`, `MP_ENCRYPTION_KEY`)는 필요하지 않습니다.

## 빌드 및 실행

```bash
npm run typecheck && npm run build

# 1. 대화형 CLI 실행 (다회성 질의 시 Bedrock Prompt Caching 자동 적중)
node dist/src/cli.js

# 단발성·파일 입력 실행
node dist/src/cli.js --jd ./sample-jd.txt --mode reasoning --once
node dist/src/cli.js --jd-text "AWS 서버리스 백엔드 엔지니어 채용" --once

# 2. 독립 웹 UI 실행 (http://127.0.0.1:4328)
npm start
# 또는: node dist/src/cli.js --ui --port 4328
```

전역 링크(`npm link`)로 설치한 경우 어느 디렉터리에서나 `jd-chat`, `jd-chat --ui`로 실행할 수 있으며, 실행 위치에 `.env`가 없으면 패키지 루트의 `.env`를 자동으로 읽습니다.

## 테스트

```bash
npm test
```
