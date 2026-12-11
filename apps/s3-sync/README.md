# S3 Sync (Standalone Producer Add-on)

MasterPortfolio가 로컬에 생성한 `master-record.json`을 AWS API Gateway + Lambda(`POST /sync/presigned-url`)를 통해 Amazon S3(`users/<user_id>/master-record.json`)에 업로드/다운로드하는 **선택적 독립 모듈**입니다.

MasterPortfolio 본체(`mp`)는 AWS 계정 없이도 100% 로컬에서 동작하며, S3 동기화가 필요한 경우에만 이 모듈을 사용합니다.

## 설정 (선택)

별도 설정이나 로그인 없이도 기본 AWS API 엔드포인트와 PC별 자동 생성 익명 `user_id`로 바로 동작합니다.
직접 배포한 AWS 환경을 쓰려면 `.env`로 덮어쓸 수 있습니다:

```bash
cp .env.example .env
# MP_API_BASE_URL, MP_API_KEY, MP_USER_ID, AWS_REGION, (선택) MP_ENCRYPTION_KEY 입력
```

- `MP_ENCRYPTION_KEY`를 설정하면 업로드 전 앱 단계 `AES-256-GCM`(AAD=`master-record:v1:<user_id>`) 암호화를 적용하고, 다운로드 시 자동으로 복호화합니다.

## 빌드 및 실행

```bash
npm run typecheck && npm run build

# 기본 결과 폴더(master-record.json) 업로드
node dist/src/cli.js

# 파일 직접 지정 업로드 / 다른 사용자 지정
node dist/src/cli.js --file ~/Documents/MasterPortfolio/master-record.json
node dist/src/cli.js --user other-user

# S3에서 최신 master-record.json 내려받기
node dist/src/cli.js --pull --output ./master-record.json
```

전역 링크(`npm link`) 설치 시 어느 디렉터리에서나 `mp-sync` 명령으로 실행할 수 있습니다.

## 테스트

```bash
npm test
```
