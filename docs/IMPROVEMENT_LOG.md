# 개선 진단 및 반복 로그

## 2026-12-06 · 아이랑픽 스타일 웹앱 등록(PWA 설치) 버튼 + 새 내역 추가 시 Web Push 발송 (브랜치 feature/pwa-install-and-new-entry-push)

- 범위: feature 브랜치 PR + Cloudflare Pages 브랜치 미리보기 검증(master 병합은 검수 후 진행).
- 웹앱 등록(PWA 설치) 버튼: 아이랑픽(`airangpick`) 스타일을 참고해 헤더 오른쪽 상단에 `앱으로 쓰기` 버튼(`#install-trigger`)과 설치 안내 모달(`#install-dialog`)을 추가했다. `beforeinstallprompt` 지원 환경에서는 원탭 설치 버튼을, iOS Safari·비-Safari iOS·삼성 인터넷·Android Chrome·카카오톡/인스타/네이버 인앱 브라우저·macOS Safari·데스크톱에서는 기기별 맞춤 단계 안내와 주소 복사 행을 표시한다. standalone 실행 중이거나 `appinstalled` 이후에는 자동으로 숨기며, 설정 탭 버튼도 같은 모달로 연결했다.
- 새 내역 추가 시 푸시 알림: 무빌드 정적 앱 구조를 유지하면서 Cloudflare Pages Functions(`functions/_lib/webpush.js`, `functions/api/push/config.js`, `functions/api/push/notify.js`)를 추가했다. 외부 패키지 없이 순수 WebCrypto로 RFC 8291(`aes128gcm`) 암호화와 RFC 8292(VAPID ES256) 서명을 구현했고, 기존 Supabase `push_subscriptions` 테이블(RLS)을 사용자 본인의 Supabase JWT로 검증·조회해 발송한다. 만료 구독(404/410)은 본인 JWT로 자동 정리한다.
- VAPID 키 전환 및 재구독: 새 VAPID 키쌍을 생성해 `ggbook`·`beginner-budget` 두 Cloudflare Pages 프로젝트(production/preview)의 시크릿으로 등록했다(개인키는 저장소/로그 미노출). `js/push.js`는 `/api/push/config`에서 공개키를 확인하고, 기존 브라우저 구독의 `applicationServerKey`가 새 공개키와 다르면(`subscriptionMatchesKey`) 불일치를 감지해 로그인·권한 허용 상태에서 자동 재구독하거나 `폰 푸시 다시 켜기`로 안전하게 교체한다.
- 발송 연결: 직접 거래 입력(`handleTransactionSubmit`), 반복지출 확정(`handleRecurringConfirmSubmit`), 휴대폰 알림 거래 반영(`js/phone-review-ui.js`), 푸시 컨트롤의 `테스트 알림` 버튼에서 `/api/push/notify`를 호출한다. 푸시 실패가 거래 저장을 막지 않도록 비동기 분리했다.
- 검증: `node --check` 전체 JS, `node tests/run-tests.cjs`(102개), `node tests/push.test.cjs`, `node tests/webpush-functions.test.mjs`(RFC 8291 암복호화·RFC 8292 서명 검증·403/401/503/410 정리), `@block65/webcrypto-web-push` 상호 운용 교차검증, `wrangler pages dev` 로컬 Functions 스모크, 헤드리스 Chromium(`tests/push-browser.cjs`, `tests/notifications-browser.cjs`) 320/360px·모달·SW·콘솔 에러 0건을 확인했다.

## 2026-11-02 · 폰 푸시 버튼 위치 개선 — 패널 상단 + 설정 탭 (브랜치 feature/push-button-placement)

- 범위: PR까지만. 머지·배포는 사용자 승인 후 별도 단계. 기존에는 '폰 푸시 켜기'가 알림 패널의 알림 목록 맨 아래에만 있어, 폰에서 목록을 끝까지 스크롤해야 찾을 수 있었다.
- 위치 변경: 알림 패널에서는 푸시 컨트롤을 패널 제목/모두 읽음 헤딩 바로 아래, 알림 목록보다 위로 옮겼다. 설정 탭에는 '폰 푸시 알림' 섹션(휴대폰 알림 연결 다음)을 신설해 같은 컨트롤을 뒀다.
- 다중 인스턴스 동기화: 고정 id(#push-status·#push-toggle)를 없애고 컨트롤 루트에 data-push-control, 상태 문구에 data-push-status, 버튼에 data-push-toggle를 달았다. js/push.js의 render()가 모든 인스턴스를 한 번에 다시 그리고, init()은 모든 버튼에 같은 클릭 핸들러를 붙인다 — 한 곳에서 켜기/끄기를 누르면 다른 곳 표시도 즉시 함께 바뀐다. 순수 로직(describePushState 등 BudgetPush API)과 켜기/끄기 동작(권한 요청→구독→upsert, 해지+행 삭제, 미지원 시 안내+비활성)은 기존과 동일하다.
- 캐시버스터: css와 push.js를 20261102-pushplace로 올렸다.
- 검증: 위치·개수·동기화 렌더링을 단언하는 마크업 테스트를 먼저 실패시킨 뒤 구현했다. node --check 전체 js 통과, node tests/run-tests.cjs 100개 통과, CDP 헤드리스 크롬 스모크(tests/push-browser.cjs)로 두 위치 표시·패널 내 목록보다 위·360px 가로 넘침 없음·콘솔 에러 없음을 확인했다. 별도 프로브로 설정 탭 버튼 클릭 시 두 인스턴스의 상태 문구·버튼 비활성이 함께 바뀌는 것도 확인했다(헤드리스에서는 권한이 거부되어 두 곳 모두 권한 안내로 동기화됨). 실제 구독 켜기/끄기 완료는 실기기·로그인 상태에서 확인한다.

## 2026-11-01 · 알림 2차 — 진짜 폰 푸시(Web Push) (브랜치 feature/web-push)

- 범위: PR까지만. 머지·배포·크론 등록은 사용자 승인 후 별도 단계. 앱이 닫혀 있어도 도착하는 Web Push를 붙였다: PWA 매니페스트+서비스워커, 알림 패널의 폰 푸시 켜기/끄기, 구독 저장 테이블+발송자 RPC, VM 발송 스크립트(repo 밖 ~/workspace/push-sender/).
- 서비스워커(sw.js): push 이벤트에서 알림 표시, notificationclick에서 앱 열기/포커스만 담당한다. fetch는 캐시하지 않고 네트워크로 그대로 통과시켜 배포 캐시 사고를 막는다. 매니페스트는 이름 '처음 가계부'·standalone·테마색 #2457d6(기존 CSS primary), 아이콘은 '처음' 글자 PNG 192/512를 단순 생성했다.
- 구독 저장(docs/supabase-push-subscriptions.sql, 사용자가 SQL Editor에서 1회 실행·멱등): push_subscriptions(endpoint 유니크·p256dh·auth·user_id·user_agent·생성/수정 시각)에 RLS를 켜고 본인 행만 관리하는 정책과 authenticated GRANT(identity 시퀀스 usage·select 포함)를 같은 파일에 넣었다. 발송자 조회는 보안 정의자 RPC list_push_subscriptions가 담당한다 — 기기 토큰(receive_phone_event)과 같은 패턴으로, 발송 비밀값 원문을 받아 SHA-256 해시가 push_sender_keys의 저장 해시와 일치할 때만 구독 목록을 반환한다. 해시만 SQL 파일에 있고 원본은 VM 발송 스크립트의 .env에만 있다. anon에는 테이블 직접 조회 없이 두 RPC의 execute만 부여했다. 신규 알림 조회용 list_new_phone_events(워터마크 이후 production 행)도 같은 비밀값 검사로 함께 둔다.
- 앱 UI(js/push.js): 알림 패널 하단에 상태 문구와 켜기/끄기 버튼. 켜기는 권한 요청 → pushManager.subscribe(userVisibleOnly, VAPID 공개키) → 로그인 세션으로 push_subscriptions에 endpoint 기준 upsert, 끄기는 구독 해지+행 삭제. 순수 부분(subscriptionToRow·urlBase64ToUint8Array·describePushState·isMissingTableError)은 BudgetPush로 분리해 테스트한다. VAPID 공개키는 클라이언트 상수(노출 무방), 개인키는 repo에 없다. 테이블이 없거나(SQL 미실행) 권한이 거부되면 짧은 안내 문구로 알린다.
- 발송 스크립트(~/workspace/push-sender/, repo 밖): web-push 패키지로 발송한다. --send는 전체 구독 1회 발송, --check-new는 워터마크(state.json) 이후 phone_inbox 신규 행 중 의미 있는 건만 골라 보낸다. 선별·문구 변환은 순수 함수(push-message.mjs)로 분리했고 기준은 phone-review 분류를 보수적으로 따랐다: 카드 승인·캐시백/입금·쿠팡 주문처럼 금액이 확실한 거래성 알림만, 취소·환불·거절·연결시험·플러스박스/이체(내 돈 이동)·금액 없는 안내·화면 캡처는 제외. 만료 구독(404/410)은 삭제하지 않고 결과만 보고한다. dry-run은 발송·워터마크 전진 모두 하지 않는다.
- 검증: TDD로 순수 로직 테스트를 먼저 실패시킨 뒤 구현했다(tests/push.test.cjs, push-sender/test/). node --check 전체 js 통과, node tests/run-tests.cjs 100개 통과(신규 2개 포함), CDP 헤드리스 크롬 스모크(tests/push-browser.cjs)로 매니페스트·SW 등록·푸시 버튼/상태 문구·360px·콘솔 에러 없음을 확인했다. 발송 스크립트는 RPC 호출이 Supabase에 닿는 것까지 확인했다(SQL 미실행 상태라 '함수 없음' 오류가 정상 반환됨). 실제 권한 팝업·실구독·실기기 수신은 헤드리스에서 완료할 수 없어, 배포+SQL 실행+폰 구독 뒤에 확인한다.

## 2026-11-01 · 앱 안 알림 1차 — 종 아이콘·알림 리스트·오늘의 리포트 카드 (브랜치 feature/in-app-notifications)

- 사용자 요구: 새 사용이 생기면 앱에서 알리고, 아침 텔레그램 리포트와 같은 내용을 홈 첫 화면에서 한눈에 보고 싶다. 앱이 닫혀 있을 때 오는 진짜 폰 푸시(Web Push)는 2차 범위로 분리했다(이번 PR에 없음).
- 알림 종: .site-header 오른쪽 위(로그아웃 옆)에 종 버튼 + 안 읽은 개수 배지를 뒀다. 누르면 알림 패널이 열리고 최신순 리스트, 빈 상태 문구, '모두 읽음', Esc 닫기·항목 클릭 시 관련 탭(분류/내역/홈 리포트 카드) 이동을 제공한다. 모든 DOM은 textContent로만 만든다.
- 알림 항목은 전부 클라이언트에서 기존 데이터로 다시 계산한다(신규 백엔드·테이블 없음). 순수 로직은 js/notifications.js의 buildNotifications/buildDailyReport로 분리했다: (1) 최근 7일 거래 알림(상호·금액·카테고리·날짜, 최대 20건), (2) 분류 대기 N건 알림 — phone-review-ui의 render가 이미 계산하는 main/notice 개수를 BudgetNotifications.setPending으로 전달하는 한 줄 훅만 추가했다, (3) 오늘 날짜 기준 아침 리포트 알림 1건. id는 거래 id/날짜/대기 건수 기반으로 안정적으로 부여해 재로드해도 같은 알림이 새로 생기지 않고, 입력 기준 중복 제거를 한다.
- 읽음 상태 저장 방식 결정: repo 규칙은 "브라우저 localStorage에는 가계부 데이터를 저장하지 않는다"이다. 알림 자체는 매번 클라우드 데이터에서 재계산하고, localStorage에는 읽은 알림의 id 목록(UI 상태)만 저장한다 — 금액·메모·날짜 같은 가계부 내용은 저장하지 않으며, 현재 목록에 없는 id는 pruneSeenIds로 버려 크기를 유지한다. 첫 실행에서는 거래 목록이 처음 채워진 시점의 기존 거래를 기준선으로 읽음 처리해, 기능 배포 직후 과거 거래가 전부 새 알림으로 폭증하지 않게 했다(로그인 전 빈 상태에서는 기준선 확정을 미룬다).
- 앱이 열려 있을 때 배너: 60초 간격으로 document.hidden이면 건너뛰고 phone-review 새로고침(BudgetPhoneReviewUI.open)을 재사용해 분류 대기를 갱신한다. 거래는 기존 'budget:phone-recorded' → 클라우드 재로드 → app render 경로로 들어오며, notifications.update가 이전 스냅샷과 비교해 새 거래 id나 분류 대기 증가가 있을 때만 aria-live 배너로 한 번 알린다.
- 홈 '오늘의 리포트' 카드: 홈 상단에 카드 1개를 추가했다. 숫자는 매일 07:50 텔레그램 브리핑과 같아야 하므로 기존 BudgetTransactions.summarize(기간 필터·카테고리·장소 상위 5+기타·쿠팡/쿠팡이츠 분리·쿠팡 전체와 비중·어제 내역)를 재사용하고, 브리핑 기준에 맞춰 사용률은 소수 1자리로, 카테고리는 지출 카테고리 전체(0원 포함, 큰 순)로 확장했다. 기간은 조회 월이 아니라 오늘 기준 현재 예산 기간(월 시작일 적용)이다.
- 배선은 최소 침습으로 했다: app.js render()에 BudgetNotifications.update(state) 한 줄, phone-review-ui render()에 setPending 한 줄. index.html 캐시버스터는 css·phone-review-ui·app을 20261101-notifications로 올리고 notifications.js를 같은 버전으로 추가했다.
- 검증: 순수 로직 테스트를 먼저 실패시킨 뒤 구현했다(tests/notifications.test.cjs). node --check 전체 js 통과, node tests/run-tests.cjs 98개 통과(신규 3개 포함), CDP 헤드리스 크롬 스모크(tests/notifications-browser.cjs)로 로그인 없는 범위에서 종 버튼·패널 열기·모두 읽음·seen id만 저장됨·리포트 카드 기간 표시·360px 가로 넘침 없음·콘솔 에러 없음을 확인했다. 로그인 상태의 실제 데이터 스모크는 자격증명이 필요한 범위라 이번 작업에서 하지 못했다.

## 2026-10-26 · 알림 원문 개인정보 가리기 중단 (브랜치 fix/remove-text-redaction)

- 사용자 지시: 알림 원문의 개인정보 가리기(잔액·계좌/카드번호를 '[잔액 숨김]'·'[번호 숨김]'으로 바꾸는 처리)를 하지 않는다. 본인 가계부에서 원문을 그대로 보는 쪽을 택했다.
- 폰/웹: js/phone-import.js의 redactText를 원문 그대로 반환하도록 바꾸고(호출부 호환 유지), tasker/capture.js의 쿠팡이츠 화면 가리기를 제거했다. js/phone-review.js 분류 초안은 잔액을 가리는 대신 파싱용 복사본에서 잔액 금액 표현만 빼도록 바꿔 메모·금액 해석은 기존과 같다. 잔액은 지금까지처럼 balance_amount로도 별도 저장된다.
- 서버: receive_phone_event의 본문 가리기 regexp_replace 4줄을 세 SQL 파일(supabase-phone-import·supabase-phone-decisions·supabase-coupang-order)에서 제거했다. 운영 DB에는 supabase-phone-decisions.sql(최신 정의)을 다시 실행해야 반영된다.
- 적용 조건: 폰은 Tasker 프로젝트 재가져오기, 웹은 이 변경 배포, 서버는 SQL 재실행이 모두 끝나야 새로 들어오는 알림부터 원문이 그대로 저장된다. 이미 저장된 과거 알림은 가려진 상태 그대로 남는다(원본 복구 불가).
- 검증: phone-import 테스트를 '가리지 않음' 기준으로 갱신하고 전체 회귀와 Tasker·전화 스위트를 실행한다.

## 2026-10-24 · 캐시백 알림 잔액 추출 실패 수정 (브랜치 fix/cashback-balance-extract)

- 증상: '모두 다 캐시백' 입금 알림은 폰 푸시에 잔액이 있는데도 앱 원문이 '[잔액 숨김]'으로만 남고 잔액(balance_amount)이 저장되지 않았다. 결제 알림은 '출금가능액' 표기라 저장 본문에서 복구됐지만, '잔액' 표기 알림(캐시백·플러스박스)은 복구가 안 돼 잔액 체인 검증에서 빠졌다.
- 원인: js/phone-import.js의 extractBalance가 '잔액' 매칭이 정확히 1개일 때만 추출했는데, Tasker 캡처 본문은 알림 문장이 중복돼 같은 잔액이 2번 들어온다. 중복이면 값이 같아도 null을 반환해 잔액이 누락됐다.
- 수정: 매칭된 잔액들을 값 기준으로 중복 제거해 서로 다른 값이 1개일 때만 추출하도록 바꿨다. 값이 서로 다르면 기존처럼 추출하지 않는다. 저장 본문의 잔액 가리기(redactText)는 그대로 유지한다 — 잔액은 별도 balance_amount 필드로만 이동한다.
- Tasker 산출물 재생성: tasker/build-project.cjs로 prj.xml 4종과 가이드 html을 다시 만들었다. 폰 적용은 사용자가 설치 페이지에서 프로젝트를 다시 가져와야 한다. 이미 저장된 과거 알림의 잔액은 복구할 수 없다.
- 함께 정리: tasker-project 테스트의 진단 URL 기대값이 구 주소(suho-j.github.io)로 남아 있던 것을 현재 운영 주소(ggbook)로 맞췄다. 이 단언은 이번 수정 전에도 실패하던 상태였다.
- 검증: 중복 본문 회귀 테스트를 먼저 실패시킨 뒤 수정. 전체 회귀 95개와 tasker·phone-import 스위트 30개가 모두 통과했다.

## 2026-10-23 · 운영 주소를 짧은 Pages 주소(ggbook)로 이전 판정 (브랜치 fix/ggbook-production)

- 주소 단축을 위해 Cloudflare Pages 프로젝트를 새로 만들어 운영 주소를 https://ggbook.pages.dev 로 옮긴다. js/cloud.js의 운영 판정에 `https://ggbook.pages.dev` + `/`·`/index.html`를 canonical로 추가하고, 이전 주소(beginner-budget.pages.dev, github.io)는 이전 기간 동안 운영 판정을 유지한다. 해시 서브도메인은 계속 preview_v2.
- tasker/status-report.js·build-project.cjs의 diagnose 주소를 ggbook으로 바꾸고 빌드 스크립트로 artifacts/tasker-guide를 재생성했다. 가이드 템플릿의 '웹 가계부 열기' 링크와 README.txt의 가이드 주소도 같은 호스트로 맞췄다.
- docs/README.md(환경별 격리 설명·운영 행)와 docs/TASKER_SETUP.md의 운영 주소를 ggbook으로 갱신했다. index.html의 cloud.js 캐시버스터를 20261023-ggbook으로 올렸다.
- 검증: 환경 라우팅 테스트에 ggbook 운영 2건(`/`, `/index.html`)·해시 서브도메인 preview·잘못된 경로 preview·유사 도메인 preview 케이스를 먼저 추가해 실패를 확인한 뒤 구현했다.

## 2026-10-23 · 운영 주소를 Cloudflare Pages로 이전 판정 (브랜치 fix/pages-dev-production)

- 운영 배포가 Cloudflare Pages(https://beginner-budget.pages.dev, master 자동 배포)로 바뀌어, js/cloud.js의 운영 판정에 pages.dev를 추가했다. origin이 정확히 `https://beginner-budget.pages.dev`이고 pathname이 `/` 또는 `/index.html`일 때만 운영이며, 해시 서브도메인(`*.beginner-budget.pages.dev`) 등 프리뷰 배포는 계속 preview_v2로 간다. 기존 github.io 운영 조건은 이전 기간 동안 유지한다.
- tasker/status-report.js·build-project.cjs의 diagnose 주소를 pages.dev로 바꾸고 빌드 스크립트로 artifacts/tasker-guide를 재생성했다. 가이드 템플릿의 '웹 가계부 열기' 링크와 README.txt의 가이드 주소도 같은 호스트로 맞췄다.
- docs/README.md(환경별 격리 설명·운영 행)와 docs/TASKER_SETUP.md의 운영 주소를 pages.dev로 갱신했다. index.html의 cloud.js 캐시버스터를 20261023-pages-dev로 올렸다.
- 검증: 환경 라우팅 테스트에 pages.dev 운영 2건(`/`, `/index.html`)·해시 서브도메인 preview·pages.dev 잘못된 경로 preview·유사 도메인 preview 케이스를 먼저 추가해 실패를 확인한 뒤 구현해 전체 95개 회귀가 통과했다.
- 범위 밖(후속 단계): receive_phone_event anon 실행 권한·collect.mjs·자동화 크론 주소는 건드리지 않았다. 크론 주소 교체는 이 변경 배포 후 검증이 끝나면 별도로 한다.

## 2026-10-22 · 홈 요약을 브리핑 카드 레이아웃으로 개편 (브랜치 feature/home-card-layout)

- 홈 '이번 달 요약'을 아침 브리핑 카드와 같은 구성으로 바꿨다. 맨 위에 잔액(예산 남은 금액, 강조)·사용(지출 합계)·총예산(월 예산) hero 3박스를 두고, 그 아래에 기존 예산 사용률 미터를 유지했다. 수입 합계와 '수입 − 지출' 카드는 지우지 않고 hero 아래 보조 카드 줄로 옮겼다.
- '카테고리별 지출'은 카테고리명·막대(가장 많이 쓴 카테고리 대비 상대 너비)·금액 행으로 바꿨다. 색상은 앱 기존 CSS 변수와 카드 스타일을 그대로 쓰고 브리핑 이미지의 색은 복제하지 않았다.
- '장소별 지출' 섹션을 새로 넣었다. transactions에 merchantBreakdownFor를 추가했다: 지출만 대상, 장소 키는 메모 정규화(쿠팡이츠 포함 시 '쿠팡이츠', 쿠팡 포함 시 '쿠팡', 빈 메모는 '메모 없음'), 상위 5곳 + 나머지는 '기타' 하나로 합산. summarize는 coupangTotal(쿠팡+쿠팡이츠)과 coupangRate(총지출 대비 %, 소수 1자리)도 제공해 섹션 아래에 강조 줄로 표시한다.
- '어제 사용 내역' 섹션을 새로 넣었다. summarize의 yesterdayExpenses(today 기준 어제 날짜의 지출 전체, 최신순)를 항목명 — 금액 · 카테고리로 보여주고, 없으면 '어제 사용 내역이 없어요'를 표시한다.
- 검증: TDD로 merchant 정규화·상위 5+기타 합산, summarize의 신규 필드, 홈 카드 마크업, renderSummary 렌더를 검증하는 테스트 4개를 먼저 실패시킨 뒤 구현해 전체 95개 회귀와 cashflow·fixed-cost·phone·tasker 별도 스위트가 모두 통과했다. 헤드리스 크롬 렌더에서 새 섹션과 오류 없음을 확인했다.


## 2026-10-22 · 항목별 예산 관리를 없애고 월 총예산만 관리 (브랜치 feature/total-budget-only)

- 예산은 월 총예산(200만원) 하나로만 관리한다. 카테고리는 예산을 배정하지 않고 카테고리별 사용액만 본다. 사용자 결정에 따른 구조 단순화다.
- 홈의 '카테고리별 남은 예산' 블록과 설정의 '항목별 잔액' 섹션(항목별 예산 입력 폼·예산 옮겨 쓰기 폼)을 제거했다. '카테고리별 지출' 블록은 그대로 둔다. 안내 문구는 "카테고리별 사용액" 기준으로 바꿨다.
- transactions에서 setCategoryBudgets·transferCategoryBudget·categoryBudgetAvailability와 summarize의 categoryBudgetStatus를 제거했다. summarize는 categoryBreakdown(카테고리별 사용액)만 제공한다. 분류 탭의 카테고리 라벨에도 예산 잔액을 붙이지 않는다.
- 저장 데이터의 categoryBudgets 정규화와 클라우드 동기화는 기존 데이터 호환을 위해 그대로 뒀다. 남아 있는 과거 카테고리 예산 값은 화면에 표시되지 않을 뿐 삭제되지 않는다.
- 검증: TDD로 관련 테스트를 새 스펙으로 교체(제거된 API 부재, summarize의 categoryBreakdown 제공·categoryBudgetStatus 부재)한 뒤 전체 91개 회귀와 폰 관련 테스트 25개가 통과했다.

## 2026-10-21 · 쿠팡 웹 주문 상세를 수신함에 연결 (브랜치 feature/coupang-order-import)

- 쿠팡 웹(www.coupang.com) 주문 상세를 새 수신 종류 coupang_order로 받는다. 주문번호를 이벤트 ID로, 주문 결제일시를 수신 시각으로 써서 같은 주문을 다시 수집해도 중복 카드가 생기지 않는다. docs/supabase-coupang-order.sql을 기존 폰 SQL 다음에 한 번 실행해야 하며, 아직 운영 Supabase에는 실행하지 않았다.
- 기기 토큰을 기기별로 분리했다(A안). phone_devices 기본키가 (사용자, 환경, 토큰 해시)가 되어 연결 설정을 새로 만들어도 다른 기기의 토큰이 무효가 되지 않는다. 해시를 지정하면 그 기기만, 지정하지 않으면 환경 전체를 해제한다. 웹 연결 화면의 "이전 연결키는 사용할 수 없어요" 문구와 해제 범위 표시는 후속으로 맞출 예정이다.
- 주문 연결(link_phone_order)이 coupang_order도 받는다. 취소·환불 주문은 서버에서도 연결을 거부한다. 검토 초안은 쿠팡 주문을 카드 결제 금액 우선·생활비 기본·기존 결제 연결 제안으로 채우고, 취소·환불이면 제외를 제안한다. 금액 라벨은 '카드 결제 금액'처럼 띄어 쓴 표기도 읽는다.
- 수집기 프로토타입은 저장소 밖 coupang-ledger/collector에 있다. 주문 JSON을 수신 페이로드로 바꾸고 공용 검증으로 확인한 뒤 기본은 출력만 하고, 환경변수가 있을 때만 전송한다. 종결 상태(배송완료·구매확정·취소·환불) 주문만 대상으로 한다.
- 검증: 기존 97개 회귀, 폰·Tasker 테스트 48개, 격리 PostgreSQL 테스트 4종(기존 3종 + 쿠팡 신규)이 통과했다. 실제 쿠팡 주문 수집과 운영 서버 반영은 아직 하지 않았다.

## 2026-10-21 · 현금흐름의 고정비 점검

- 고정 납부 항목에 납부일·결제수단·점검 상태·목표 월 금액·메모를 추가했다. 고정비만 보기는 수입 등 다른 항목을 숨기기만 하며 저장과 계산에 유지한다.
- 유지·검토 중은 절감액에 합산하지 않고, 절감 예정만 월 예상 절감액과 12개월 유지 시 절감액에 합산한다. 절감 후 추가 저축 가능액은 별도 예상으로 표시하며 현재 계획·실제 거래에는 미리 적용하지 않는다.
- 선택 메타데이터를 기존 월별 계획에 저장하며 클라우드 충돌 보호·백업·월별 분리·이전 달 복사를 유지한다. 개인 재무 데이터와 임의의 적정 보험료 기준은 포함하지 않았다.
- 모델 검증, 기존 현금흐름 테스트, 기존 97개 회귀 테스트 및 Chromium의 저장 성공/실패·상태별 예상액·고정비 필터·월 복사·360/1280px·로그아웃 스모크를 통과했다. 브라우저 저장 검증은 모의 클라우드로 수행했다.

## 2026-10-17 · 분류할 것 전용 탭

- 미처리 카드 결제 후보를 분류 탭에 모으고 남은 건수 배지를 표시한다. 로그인·탭 열기·화면 복귀 시 자동 조회하고 탭이 보일 때 30초마다 확인한다. 최근 미처리 알림 최대 100건 기준이다.
- 한 개의 명확한 금액, 결제일 또는 수신일, 설명을 미리 채운다. 수신일을 썼으면 명시한다. 분류 버튼 한 번으로 기존 수신함 기록 RPC를 호출하며 같은 날짜·금액이 있거나 정보가 부족하면 상세 확인으로 보낸다.
- 지출 후보가 아닌 이동·시험·주문 자료는 접힌 보관 영역으로 분리한다. 수정 중 자동 갱신은 멈추고 실패 시 입력을 유지한다. 기록은 기존 내역 탭에서 수정할 수 있다.
- Tasker 설정·프로젝트 재설치는 필요 없다. 쿠팡/쿠팡이츠 앱 자동 조작이나 잠금 해제 자동화는 이 변경에 포함되지 않는다.

## 2026-10-17 · 수정판만 남은 휴대폰의 자동수집 복원

- 사용자는 기존 프로젝트를 지운 뒤 수정판 3만 가져와 자동수집 프로필이 없어졌다. 같은 이름의 가져오기가 막혀 덮어쓰기가 가능하다는 안내를 그대로 수행할 수 없음을 확인했다.
- 기존 수정판의 이름·ID와 겹치지 않는 가계부 자동수집 복원을 추가했다. 프로필 3개와 수집·주문 화면·재전송 연결 작업만 포함하고 기존 BB 보내기를 사용한다. 연결 설정과 대기열을 초기화하지 않는다.
- 00:29:32 KST 새 연결 시험의 운영 서버 수신을 확인했다. 복원 파일의 실제 Android 가져오기와 새 결제 알림 수집은 미확인이다.

## 2026-10-17 · 재발급 키와 미전송 알림의 연결 복구

- 사용자 폰은 미전송 알림 때문에 연결 변경을 막았지만 서버는 키 재발급 때 이미 이전 키를 무효화했다. 이전 연결로 먼저 보내라는 안내로는 복구할 수 없는 경로를 테스트로 재현했다.
- 같은 서버의 기존 대기열에 한해 사용자가 같은 계정·가계부임을 확인하면 원문·ID를 유지해 재전송한다. 이전 대기열은 폰에 한 개의 복구 백업으로 남긴다. 취소·다른 서버·혼합 연결·손상 데이터·진행 중 전송·도중 상태 변경에는 쓰지 않는다.
- 수정 파일에 BB 연결 복구를 추가했다. 기존 BB 시작·알림 프로필은 수정 파일에서 교체하지 않는다. 전체 설치의 BB 시작에도 같은 복구 로직을 반영했다.
- Tasker/알림 27개, 기존 가계부 97개, Chrome 설치·진단·복구 페이지 800/360/320px 검증 통과. 격리 PostgreSQL에서 재발급 키로 원래 ID를 재전송하면 중복 수신되지 않고 이전 키는 차단됨을 확인했다. 실제 폰에서 복구 실행·남은 알림 전송은 별도 확인이 필요하다.

## 2026-10-16 · Tasker 실기기 진단 후 변수 전달 수정

- 사용자 폰에서 기본 오류 화면이 열렸고, URL 찾아보기의 패키지/앱이름에 `%` 경고가 표시됐다. 브라우저 열기 자체는 확인했지만 그 화면만으로 JavaScriptlet 예외나 서버 연결 실패를 확정할 수 없었다.
- Auto Exit 때 주입된 JS 지역 변수가 다시 반영되는 실행 경계를 모델링하자 초기 진단 URL 유지와 재전송의 이전 값 유지가 재현됐다. 기존 setLocal 모형은 이 반영 단계를 누락했다. 상태 URL·송신 준비·응답 확인 값을 최상위 JS 바인딩으로 내보내도록 바꿨다.
- 기본 브라우저 액션은 잘못된 빈 App 객체를 없애고 URL만 지정한다. 기존 연결키와 프로필을 유지하며 BB 연결 확인·BB 보내기만 교체할 수정 묶음을 추가했다.
- 수정 후 알림·Tasker 테스트 24개와 기존 가계부 97개, XML 참조·문법·diff 검사 및 Chrome의 수정/진단/설치 페이지 다운로드·320/360/800px·오류 분기를 통과했다. 서버 읽기 전용 확인에서는 연결 시험 1건만 수신된 상태다.
- 이 항목은 재현과 수정 내용이다. 실제 Android에서 수정 작업 교체 후 진단 값 전달·케이뱅크 수신이 해결됐는지는 사용자 폰 결과로 확인해야 한다. 새 테스트 모델을 실기기 증거로 주장하지 않는다.

## 2026-10-16 · Tasker 상태창 진단

- `BB 상태` 실행이 끝나도 팝업이 보이지 않는 사용자 보고에 대응해 상태 표시를 브라우저 화면으로 바꿨다. 팝업이 안 뜬 원인이나 케이뱅크 알림 누락 원인을 확정한 것은 아니다.
- 기존 사용자를 위한 별도 `가계부 연결 진단` 프로젝트와 `BB 연결 확인` 작업을 추가했다. 연결키·대기열·프로필을 수정하지 않고 연결 시험 기록·미전송 개수·마지막 처리 상태만 읽는다. 비밀키와 알림 본문은 화면 주소에 넣지 않는다.
- JavaScriptlet 실패 시에도 기본 오류 URL을 여는 네이티브 액션을 둔다. 코드 실패·설정 손상·전송 대기·수집 오류를 구분해 다음 확인을 안내한다.
- TDD에서 기존 팝업 의존, 별도 진단 빌더 미구현, 손상된 설정의 정상 판정 실패를 확인한 뒤 수정했다. Tasker·알림 테스트 21개와 기존 가계부 97개, 표준 XML 파싱 및 Chrome의 320/360/800px 화면·다운로드·오류 분기·키보드 검증을 통과했다.
- 현재 서버에는 실제 폰의 연결 시험 1건이 있고 케이뱅크 실알림은 아직 없다. 새 진단 작업의 Android 가져오기·브라우저 열기와 실제 알림 수집은 폰에서 확인해야 한다. 이번 변경은 DB와 실제 거래를 수정하지 않는다.

## 2026-10-16 · Tasker 일괄 가져오기

- 작업과 프로필을 직접 만들던 과정을 설치 버튼 한 번으로 가져오는 프로젝트로 묶었다. 스크립트는 XML 안에 포함하고 개인 연결키는 포함하지 않는다.
- BB 시작에서 연결 설정을 붙여 넣으면 지출이 아닌 시험 이벤트를 전송한다. 동일한 시험 ID의 서버 성공 응답 전에는 새 알림 수집을 시작하지 않는다.
- 이전 연결의 미전송 알림은 새 연결로 보내지 않으며, 전송 실패 시 대기열을 보존한다. 쿠팡이츠 화면 수집은 앱 패키지와 사용자 확인을 모두 요구한다.
- 별도 갤럭시 안내를 가져오기·권한·연결·시험·선택 화면 수집의 5단계로 줄였다.
- TDD의 모듈 미구현 실패 후 Tasker/알림 테스트 18개와 기존 가계부 97개가 통과했다. XML 파싱·참조·소스 카탈로그 인수 및 링크 압축 왕복을 확인했다.
- 서버 SQL·웹 운영 반영, 실제 Android Tasker 가져오기·알림·화면 추출은 아직 미검증이다. 프로젝트 파일 생성은 실기기 연결 완료를 뜻하지 않는다.

## 2026-08-28 · 휴가비 카테고리

- 공식 지출 카테고리에 `휴가비`를 추가해 거래 입력·수정, 필터, 항목별 예산, 예산 이동, 반복지출에서 동일한 검증 규칙으로 사용한다.
- `휴가비` 거래가 상태 정규화 과정에서 유지되는 회귀 테스트를 추가했다.
- JavaScript 문법 검사와 전체 자동 테스트 `97 tests passed`를 확인했다.

## 2026-08-17 · 항목 간 예산 이동

### 사용자 기능

- 설정 탭에 `어디에서 → 어디로 → 얼마를` 순서의 예산 이동 폼을 추가하고 기본값을 `비상금 → 생활비`로 두었다.
- 총예산과 거래를 바꾸지 않고 선택 예산기간의 두 항목 예산만 재배분한다.
- 출발 항목의 설정 예산에서 해당 기간 실제 지출을 뺀 금액까지만 허용하며, 같은 항목·미설정 출발 예산·잘못된 금액·DB 정수 상한 초과를 막는다.
- 명시적 라벨, live region, 첫 오류 포커스, 360px 한 열과 560px 이상 세 열 배치를 적용했다.

### 저장 안전성과 검증

- 새 DB 객체나 거래 이력을 만들지 않고 기존 settings `category_budgets.__monthly_budgets` 매핑을 사용한다.
- 기존 `BudgetCloud.saveSettings`의 `updated_at` CAS를 사용해 원격 저장 성공 뒤에만 로컬 상태와 화면을 바꾼다. 실패 시 예산과 입력 금액을 유지한다.
- TDD에서 정상 이동, 기간 내 지출 차감, 안전 경계, 마크업, UI 안내, 반응형 스타일, 저장 성공 전 로컬 미반영과 실패 롤백의 RED를 각각 확인했다.
- 2026-08-17 작업 트리에서 `node tests/run-tests.cjs`가 `96 tests passed`로 끝났다.
- 로컬 브라우저에서 설정 카드와 `비상금 → 생활비` 기본값, 360px 1열·1024px 3열, 가로 넘침 없음, 콘솔 error/warn 0건을 확인했다. 로그인 자격증명이 없는 로컬 미리보기였으므로 실제 Supabase 저장과 새로고침 후 유지 검증은 별도 게이트다.
- 이 항목은 운영 배포 전 검증 기록이다. 실제 배포 완료 여부는 `master` source commit, Pages workflow, 공개 URL 기능 표식을 함께 확인해 판정한다.

## 2026-08-12 · V2 반복지출과 예정 내역

### 구현 기준과 상태

- 문서 수정 직전 확인한 마지막 기능 구현 SHA: `20eddaf476edfc1cb9ceaaaf9ffa953e3a0f1e94`
- 개발 브랜치: `guardian/budget-preview-v2`
- 상태 계약: version 2, `recurringExpenseTemplates`, 결정적 반복 거래 ID
- V2 저장 대상: `preview_v2_budget_settings`, `preview_v2_transactions`, `replace_preview_v2_budget_state`
- V1 `/v1/`과 V2 `/v2/`는 병렬 격리하고 운영과 V1 객체·데이터·파일은 수정하지 않는다.

### 사용자 기능

- 설정 탭에 반복지출 템플릿 등록·수정·삭제를 추가했다. 템플릿은 이름, 지출 카테고리, 예상 금액, 매월 결제일을 가지며 별도의 다섯 번째 탭을 만들지 않았다. 화면의 이름은 저장 JSON에서 `memo` 필드이므로 QA marker는 템플릿 `memo`에 넣는다.
- 홈 탭에서 선택한 예산 기간의 반복지출을 `지남`, `오늘`, `예정`, `기록됨` 상태와 예상 합계로 볼 수 있게 했다.
- 예정 항목을 지출로 기록하기 전 사용일·실제 금액·카테고리·메모를 바꿀 수 있게 했다. 미확정 금액은 실제 합계에 포함하지 않는다.
- 31일 설정은 짧은 달의 마지막 날에 표시하되 설정값은 31로 유지한다.
- 확정 거래 수정은 기록 상태를 유지하고, 거래 삭제는 예정 항목을 다시 보이게 한다. 템플릿 변경은 이미 확정된 거래를 바꾸지 않는다.

### 데이터·동시성 안전성

- 템플릿은 settings `category_budgets.__recurring_expense_templates` 예약 키에 저장하고 일반 카테고리 예산에서 제외한다.
- 템플릿 CRUD는 설정 `updated_at` CAS를 사용하는 원격 우선 저장이다.
- 반복 거래 ID는 원래 예정 월을 사용한 `tx-recurring-<templateId>-<YYYY-MM>`으로 결정한다.
- 확정은 순수 insert이며 upsert하지 않는다. 정확한 `23505`에만 재다운로드해 이미 기록된 행을 확인한다.
- V2 transactions PK를 `(user_id, id)`로 두어 다른 사용자가 같은 결정적 ID를 가질 수 있고, 같은 사용자 중복만 막는다.
- V2 SQL은 잘못된 PK·FK·CHECK, rogue RLS policy, 전역 unique를 적용 전에 거부하고 운영→V2 일회 seed와 `production_snapshot_v2` marker를 제공한다.
- 실제 Supabase 적용은 서로 다른 QA A/B가 `auth.users`에 각각 정확히 한 행 존재해야 시작하는 hard gate다. 둘째 사용자가 없으면 writer 중단·setup·DML을 시작하지 않는다.
- live RLS·단일 세션 CAS는 rollback-only로 검증하고, 교차 세션 stale·duplicate는 marker disposable fixture만 commit한 뒤 user-scoped exact ID로 정리한다. 동시성 barrier는 새 영속 객체 없이 advisory lock과 `application_name`·`pg_locks` 관찰을 사용한다.
- live seed↔RPC 경합은 marker/data 파괴 없이는 만들 수 없어 실행하지 않는다. `NOT EXECUTED LIVE — destructive reset required`로 남기고 격리 PostgreSQL 17 증거만 참조한다.
- JSON 백업은 version 2와 템플릿을 포함하며 V1/버전 누락 백업은 빈 템플릿으로 승격하고 미래 버전과 손상 배열은 거부한다.

### 자동 검증과 대기 중인 근거

- 마지막 기능 구현 SHA를 기준으로 작성한 문서 동기화 작업 트리에서 `node tests/run-tests.cjs`가 정확히 `87 tests passed`로 끝났다.
- 같은 작업 트리에서 여섯 JavaScript 문법 검사, 8개 대상 파일의 strict UTF-8 읽기, Markdown 상대 링크, 변경 범위·cache-buster, `git diff --check`가 통과했다.
- PostgreSQL 17 격리 런타임: **PASS — Task 13**, 검증 SHA `10cd05693449cf154f3559ca3bb27928d613eb7d`, 두 session exit code 0, 잔여 컨테이너 0
- 실제 Supabase V2 SQL 적용, 두 사용자 RLS·인증 저장, committed-concurrency runner, QA 정리: **PENDING — Task 14**
- 배포 산출물 생성과 공개 `/v2/`: **PENDING — Tasks 15~16**
- 공개 URL의 source SHA, 데스크톱·360×800·키보드·포커스·live region·콘솔 QA: **PENDING**

따라서 이 항목은 기능 코드와 자동 검증 계약을 기록한 것이며 DB 런타임, 인증 저장, 공개 배포 완료를 주장하지 않는다. 최종 공개 산출물이 생기면 `/v2/version.json`의 `sourceCommit`을 배포 source SHA의 기준으로 삼는다. QA는 실행별 `QA-V2-RECURRING-<yyyyMMdd-HHmmss>` 접두사와 생성 즉시 기록한 exact 템플릿·거래 ID로 정리하며, 브라우저 전체 월과 V2 DB 양쪽 0건 및 운영·V1 count/hash 불변까지 확인한다.

## V1 당시 현황

- 형태: 빌드 없는 정적 HTML/CSS/JavaScript 앱
- 저장: Supabase Auth + RLS, 브라우저 `localStorage`에 가계부 데이터 저장 안 함
- 운영 저장 대상: `budget_settings`, `transactions`, `replace_budget_state`
- V1 로컬·미리보기 저장 대상: `preview_budget_settings`, `preview_transactions`, `replace_preview_budget_state`
- 개발 브랜치: `guardian/budget-preview-v1`
- V1 앱·SQL 검증 소스: `eaad4ba`
- 운영 `origin/master`: `0d487df` 유지
- 예정 V1 주소: `https://suho-j.github.io/beginner-budget-preview/v1/`
- 배포 방식: 버전 폴더와 소스 SHA 매니페스트를 둔 별도 미리보기 Pages

## 2026-08-12 · V1 월별 탭, 거래 수정, 캘린더

### 사용자 기능

- 홈·내역·캘린더·설정 네 탭과 공통 예산 월 탐색을 추가했다.
- 이전 달·이번 달·다음 달의 예산과 거래를 같은 기준으로 볼 수 있게 했다.
- 월·유형·검색어·카테고리 하나를 조합하는 내역 필터를 추가했다.
- 과거 거래의 날짜, 유형, 카테고리, 금액, 메모 수정과 다른 예산 월 이동 안내를 추가했다.
- 예산 기간 경계를 따르는 캘린더와 날짜별 수입·지출 합계, 건수, 상세 내역을 추가했다.
- 로그아웃하면 메모리의 금융 데이터와 필터를 지우고 쓰기를 잠그도록 했다.

### 데이터 안전성

- 일반 거래 추가는 한 행 insert, 수정·삭제는 기존 행 값까지 비교하는 원격 우선 변경으로 전환했다.
- 예산 설정은 DB의 `updated_at` 버전을 비교해 다른 브라우저의 선행 변경을 감지한다.
- JSON 가져오기·전체 초기화·샘플 교체는 설정 버전과 전체 거래 스냅샷을 비교하는 원자적 `replace_budget_state` RPC로 통합했다.
- 충돌이나 네트워크 오류 때 로컬 상태를 확정하지 않고 클라우드 다시 불러오기를 안내한다.
- 거래 ID를 안전한 ASCII 형식으로 제한하고, 비표준 ID를 `old_id`에서 `'tx-migrated-' || md5(user_id::text || ':' || id)`로 결정적으로 바꾸는 적용 전 매핑·보정·제약 SQL을 추가했다.
- 정확한 `suho-j.github.io/beginner-budget/`만 운영으로 라우팅하고, `file://`·로컬·LAN IP·알 수 없는 호스트·잘못된 경로는 모두 fail-closed로 preview 테이블·RPC를 사용한다.
- `docs/supabase-preview-setup.sql`은 `READ COMMITTED`에서 최신 marker를 확인한 뒤 운영·preview 모두 transactions→settings 순으로 잠그고, DB 충돌 guard, 두 복사, canonical 양방향 비교, `production_snapshot_v1` marker를 한 트랜잭션으로 실행한다. marker 이후 재실행은 seed를 건너뛰어 preview 편집·삭제·추가를 보존한다.
- preview 전용 RLS·authenticated 최소 권한·단조 설정 버전 트리거·5인자 전체 상태 CAS를 추가했다.

### 접근성·모바일

- `tablist`·`tab`·`tabpanel`, 키보드 방향키와 Home/End 이동을 구현했다.
- 수정 창의 초기 포커스, Escape·취소 후 포커스 복원, 전역 live region을 보강했다.
- 360px에서 네 탭과 44px 캘린더 날짜 버튼이 가로 스크롤 없이 들어오도록 조정했다.
- 로컬·미리보기 환경에서만 `개발 화면 · 운영 데이터 복사본`과 운영 미반영 안내를 표시한다.

### 자동 검증 근거

2026-08-12, 앱·SQL 소스 `eaad4ba`에서 다음 결과를 확인했다.

- `node --check`: storage, transactions, cloud, ui, app, 테스트 실행기 모두 통과
- `node tests/run-tests.cjs`: `60 tests passed`
- `git diff --check`와 `git diff --check origin/master..HEAD`: 통과
- `origin/master`가 개발 소스의 조상임을 확인했고 운영 브랜치는 `0d487df` 그대로다.

미리보기 격리 변경에서는 환경별 download/save/insert/update/delete/upload 대상, 운영 객체 비변경, snapshot seed, RLS·권한·트리거·5인자 CAS·오버로드 제거 구조까지 포함해 `65 tests passed`를 확인했다. fail-closed 환경 경계, 충돌 시 전체 rollback, 일회 marker·재실행 불변, 운영 쓰기 중단·canonical 비교 runbook을 보강한 당시 마지막 V1 자동 검증은 `67 tests passed`였다. 기존 `eaad4ba`의 60개 테스트 근거와 로컬 UI 스모크 근거는 그대로 보존한다.

동시성·데이터 안전 관련 주요 커밋:

- `62e5a0e`: 교차 브라우저 충돌 감지와 예산월 경계 보강
- `f9f7706`: 전체 교체 동시성 잠금 보강
- `805a908`: 샘플 충돌 방지와 설정 버전 DB 관리
- `f5d722e`: 샘플 저장을 전체 상태 충돌 검사로 통합
- `d74f3f2`: 거래 ID 계약을 안전한 ASCII 규칙으로 통일
- `eaad4ba`: 레거시 거래 ID 매핑을 결정적으로 변경

### 로컬 비로그인 브라우저 검증 근거

2026-08-12 `http://127.0.0.1:8765/`에서 운영 데이터를 쓰지 않는 범위를 확인했다.

- HTTP 200, `<title>처음 가계부</title>`, 비로그인 DOM 로드를 확인했다.
- 콘솔 warning·error는 0건이었다.
- 클릭과 `ArrowRight`로 탭 선택·패널 전환이 일치했다.
- 이전 달 이동은 `2026-08` → `2026-07`이었고 예산 기간 라벨이 맞았다.
- 카테고리 `생활비`와 검색어 `QA-V1`의 내역 결과는 `0건`이었다.
- 캘린더 `2026-07-15`는 `aria-pressed="true"`였고 상세 `2026-07-15 · 0건`과 빈 내역 안내가 맞았다.
- 9개 클라우드 쓰기 컨트롤은 모두 비활성화됐고 보이는 로그인 버튼은 활성화됐다.
- 360×800의 `scrollWidth`는 345로 뷰포트 360 이내였고 활성 날짜 버튼은 `44×68px`이었다.
- 데스크톱과 360×800 스크린샷을 눈으로 확인했을 때 레이아웃이 일관됐다.
- 로그인 세션·비밀번호를 사용하지 않았고 운영 데이터 변경은 0건이었다.

### V1 당시 남아 있던 런타임 근거

- `docs/supabase-preview-setup.sql`은 저장소에만 있으며 Supabase에 아직 적용하지 않았다.
- preview 두 테이블·RLS·권한·트리거·RPC와 운영→preview 일회성 복사의 실제 DB 검증이 남아 있다.
- 미리보기 인증 상태의 클라우드 다운로드, 거래 추가·수정·삭제, 예산 저장·복원, 수정 창 포커스 검증이 남아 있다.
- 미리보기 복사본에서 불변 접두사 `<marker> = QA-V1-<timestamp>`와 생성 직후 기록한 QA ID를 사용한 추가·수정·필터·캘린더·삭제, 모든 월과 `preview_transactions`의 0건 확인, 미리보기 예산 원복 검증이 남아 있다.
- 공개 `/beginner-budget-preview/v1/` 배포, 소스 SHA 매니페스트 확인, 공개 URL 재검증이 남아 있다.
- `docs/supabase-setup.sql` 운영 적용과 운영 승격은 사용자가 미리보기 URL을 선택한 뒤까지 대기한다.

따라서 당시 결과는 **코드·자동 테스트와 이전 로컬 비로그인 UI 스모크 근거 확보**였으며, 미리보기 인증 저장 흐름, DB 격리 SQL 런타임, 공개 미리보기 검증 완료를 뜻하지 않았다.

### 최초 seed와 최종 운영 승격 하드 게이트

최초 미리보기 seed는 writer의 다중 요청 중간 상태를 복사하지 않도록 **짧은 운영 쓰기 중단 창**에서만 수행한다. 운영·미리보기·로컬 로그인 탭을 모두 닫고 API를 포함한 모든 쓰기를 중단한 뒤 `READ COMMITTED` seed와 canonical settings·canonical transactions 전체 행/값 양방향 비교를 끝낸다. 그 뒤에만 세 환경의 쓰기를 재개하며, marker 삭제를 통한 명시적 reseed는 별도 검토 절차 없이 실행하지 않는다.

사용자가 특정 URL을 승인한 뒤에는 이 짧은 seed 창과 별도로, 운영 SQL 적용 직전에 단일 배타적 쓰기 창을 연다. 모든 기기의 구버전 운영 탭을 닫고 창 안에서 기준 백업, 사용자별 행 수, 결정적 ID 매핑, 매핑 간·기존 ID 충돌 감사를 authoritative 자료로 확정한다. 운영 SQL과 사용자가 선택한 정확한 안전 소스 SHA를 승격하고 운영 URL의 새 다운로드·인증 스모크·QA 정리를 끝낼 때까지 창을 유지한다.

## 이전 반복 기록

### 1차 안정성·가져오기 개선

- 로컬 날짜 계산, 엄격한 거래 검증, 샘플 교체, JSON 내보내기·가져오기 검증을 도입했다.
- 빈 파일, 잘못된 스키마, 1MB 초과 파일, 중복 ID를 방어했다.

### 2차 입력·인사이트 개선

- 쉼표 포함 금액, 검색 필터, 하루 사용 가능액, 최다 지출 카테고리, 카테고리별 지출을 추가했다.
- 당시 브라우저 스모크로 예산 저장, `12,000` 지출 입력, 인사이트와 검색 갱신을 확인했다.

이전 반복에서 사용했던 브라우저 저장 방식 설명은 현재 구조에 적용되지 않는다. 현재 가계부 데이터의 기준 저장소는 Supabase다.

## 2026-10-16 — Tasker 휴대폰 알림 수신 준비

- 케이뱅크·쿠팡이츠 알림 및 수동으로 연 쿠팡이츠 화면을 위한 수신함, 연결키, 확인 후 지출 기록 화면 추가.
- 연결키는 서버에 해시만 저장하고 사용자/환경을 서버에서 결정. 기존 거래 전체 교체 없이 한 건만 원자적으로 insert.
- Tasker 대기열, 같은 ID 재전송, 성공 확인 후 제거, 연결 변경 시 이전 대기열 전송 차단 추가.
- 쿠팡 주문 매칭 순수 함수와 모호한 후보 보류 규칙 추가. 실제 수집기나 자동 DB 보강에는 아직 미연결.
- 실알림을 받기 전이므로 알림 문구 기반 자동 지출 확정은 구현하지 않음. 공개 자료를 사용자 실데이터로 간주하지 않음.
- PostgreSQL 격리 런타임·시험 브라우저 검증과 실제 Supabase 적용·폰 검증을 구분. 배포/실기기 검증은 미완료.

## 2026-10-16 — 이체·플러스박스 지출 오등록 방지

- 기존 서버가 합성 플러스박스 빼기 알림의 수동 지출 기록을 허용하는 실패 테스트를 먼저 재현.
- 명시적 카드 승인·결제 완료 후보만 확인 후 기록하도록 화면과 서버 조건을 함께 제한. 이체·송금·계좌 출금·박스 이동·미확인 알림은 수신함에만 보관하고 합계에서 제외.
- 합성 알림 29종을 JavaScript와 실제 SQL(PGlite) 양쪽에서 검증. 기존 97개와 휴대폰 관련 9개 테스트 통과.
- 시험용 Cloud 응답을 쓰는 headless Chrome에서 카드 후보 1건/보관 4건의 등록 폼 구분, 수신 전후 합계 유지, 카드 기록 후 합계, 360px·포커스·콘솔·로그아웃 정리 통과.
- 공식 플러스박스 설명에서 연결 계좌와의 입출금 제약 확인. 앱 사용 중 알림 생략 여부와 플러스박스 실제 알림 전문은 미확인. 운영 배포·Supabase 적용·실기기 검증은 미완료.

## 2026-10-16 — 운영 알림 수신 서버 반영

- 운영 Supabase에 phone_devices / phone_inbox, RLS, 연결키 등록·해제·수신·확인 후 기록 함수를 적용.
- 격리된 임시 Auth 계정으로 실제 HTTP 연결·수신·재전송 중복·익명 및 다른 사용자 차단·인증번호 제외·잔액 마스킹·이체/플러스박스/환불/주문 자료 제외·지출 한 번 기록·환경 분리·연결 해제를 검증.
- 시험 계정을 삭제하고 기존 운영·미리보기 가계부 네 테이블의 행 수와 전체 행 해시가 배포 전후 동일함을 확인.
- 갤럭시에서 파일 이동 없이 설치 화면을 열도록 안내와 웹 설정 링크를 갱신.
- 기존 97개, 휴대폰/Tasker 18개, 설치 화면 800/360/320px 및 가계부 수신함 브라우저 검증 통과. 실제 폰의 Tasker 가져오기·알림·주문 화면은 계속 별도 검증 대상.

## 2026-10-21 — 모든 알림의 사용자 선택·메모·비공개 캡처

- 카드 문구로만 입력을 허용하던 UI를 모든 미처리 알림의 명시적 선택으로 변경. 지출·수입·이체·잔액·반영하지 않음을 지원.
- 반영 전 내용·날짜·금액·분류 수정, 별도 리마크, 비공개 이미지 첨부 추가. 설정 수신함도 같은 검토 화면으로 연결.
- 사용자 선택 RPC를 원자적·중복 안전하게 구현하고 운영 DB에 적용. 계좌 잔액은 별도 관측값으로 저장하고 오래된 알림은 최신값을 덮어쓰지 않음.
- 사용자 요청에 따라 Tasker 전체 초기화 후 새 전체 프로젝트를 연결하는 초보자 안내 제공. 초기화로 삭제되는 범위와 웹 자료 유지 여부를 명시. 이전에 숨겨진 잔액은 복구하지 않으며 Android 실기기 업데이트는 별도 확인 대상.
- 합성 입력 단위 테스트, 실제 PostgreSQL 런타임, 브라우저 실패 재시도·모바일 검증 및 운영 권한 조회로 확인.

## 2026-10-21 — Tasker 실제 이름 중복 오류 수정

- 사용자 캡처의 구체적 오류는 `BB 케이뱅크 받기 이름이 이미 존재합니다`. 최신 버전 안내를 원인으로 오인하지 않도록 수정.
- 새 설치본 `처음가계부 21`의 6개 작업·3개 프로필을 기존 BB 이름/ID와 분리하고 내부 작업 호출도 함께 변경.
- 전역 연결·대기열도 분리하여 남아 있는 예전 연결이 새 프로필을 즉시 활성화하지 않게 함. 자체 연결 시험 전 수집 금지 유지.
- 기존 프로필 끄기 → 새 설치본 가져오기 → 새 연결 시험 순서를 안내. 이미 초기화한 사용자는 재초기화 불필요.
- 이름/ID/참조 충돌, 연결·대기열 분리, 잔액 전송을 실행 테스트로 검증. 320/360/800px 설치 링크·실제 다운로드 XML 일치를 브라우저에서 검증. Android 결과는 사용자 폰에서 확인 필요.


## 2026-10-21 — 한 건씩 분류, 자동 금액 입력, 주문 연결

- 폼 목록을 단일 카드 검토로 변경. 좌우 이동·버튼·키보드를 지원하고 초안/첨부를 유지한다. 자주 쓰지 않는 반영 방식과 메모·캡처는 펼쳐서 선택한다.
- 은행 승인액과 출금가능액을 분리하고 반복된 문장을 정리한다. 카드 금액·실제 주문일·최종 결제액을 우선한다. 추천 광고가 포함된 주문 목록은 자동 매칭하지 않는다.
- 주문 상세를 기존 결제 또는 미반영 결제 알림과 원자적으로 연결한다. 사용자 확정 전에는 거래를 만들지 않고, 기존 거래 금액은 바꾸지 않는다.
- 하나의 생활비 계좌를 사용하고 카테고리 예산으로 잔여액을 나눈다. 관측 잔액과 예산 잔여액을 홈에서 구분한다.
- LLM은 미연결. 현재 자동 입력은 명시적 규칙 기반이며 모델 API 키나 비용이 필요하지 않다.
