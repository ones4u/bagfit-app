# BagFit — 기내·위탁 수하물 규격 체커 (웹 테스트판)

- 라이브: https://ones4u.github.io/bagfit-app/
- 개인정보처리방침: https://ones4u.github.io/bagfit-app/privacy.html
- 기획서: `plans/new-ad-apps-v1/01-baggage-size-checker.md`
- 데이터 확인일: **2026-12-22** (`checked: 2026-12-22`, `reviewDue: 2027-04-21`) · 다음 전수 재확인: 분기(2027-04 전)

## 무엇을 하나

| 탭 | 내용 |
| --- | --- |
| **Check** | 가방 높이·너비·깊이(+선택 무게) 입력 → 항공사·운임(티어)별 **기내 반입 가능 / 조건부(추가 구매) / 불가** 즉시 판정. 초과 사유 문장(예: "가장 짧은 변 22 cm > 한도 20 cm, +2 cm"), 가방 vs 허용 박스 막대 비교, 허용 규격표(운임 티어·유료 추가 옵션·위탁 옵션), 대안(추가 구매·다른 운임·위탁), **공식 출처 + 확인일**, 결과 공유, 이 가방 저장 |
| **Airlines** | 13개 항공사 검색·필터(유럽 LCC·아시아·대형 항공사·북미·중동) → 상세(티어별 표, 전역 메모, 공식 출처 목록, 확인일, 규정 변경 신고 메일) |
| **Rules** | 전역 규정 5카드: **보조배터리(ICAO 2026-03-27 시행)** / **액체류(공항별 — 영국 18개 공항 2 L·100 mL 구분)** / 전자담배·라이터 / 위탁 금지 / 항공사별 주의. 안전·규정 카드는 어떤 광고로도 가리지 않음 |
| **My Bag** | 내 가방 최대 5개 저장(`localStorage`)·불러오기·수정·삭제, 최근 항공사, About(개인정보·면책·광고 안내·초기화) |

공통: 오프라인 PWA(`sw.js` + `manifest.webmanifest`, JSON 번들) · 다크 모드(시스템 자동 + 수동 토글) · 영어/한국어 전환 · cm/in · kg/lb 토글(전환해도 판정 동일) · 하단 고정 배너 광고 **자리** 표시. 전면 광고는 시뮬레이션 모달로만, 항공사 상세 3회 열람마다 최대 1회(180초 간격)이며 규정 카드에서는 절대 열리지 않음 · 실제 광고 요청 없음.

## 시드 항공사 13곳 (모두 공식 페이지 확인, 2026-12-22)

| 항공사 | 무료 기내 기준 | 출처 |
| --- | --- | --- |
| Ryanair | 개인 가방 40×30×20 (좌석 아래), Priority 시 10 kg 55×40×20 추가 | help.ryanair.com |
| easyJet | 소형 45×36×20 · 15 kg, 대형 56×45×25 · 15 kg(예약/Plus) | easyjet.com cabin-bags / hold-luggage |
| Wizz Air | 캐리어온 40×30×20 · 10 kg, WIZZ Priority 시 55×40×23 · 10 kg | wizzair.com baggage-allowance / wizz-priority |
| Korean Air | 55×40×20 + 개인 40×30×15, 합산 10 kg · 위탁 23 kg·158 cm (미주 비세이버 2개) | koreanair.com carry-on / checked |
| Jeju Air | 55×40×20 + 개인 40×30×15, 합산 10 kg · Standard 15 kg / Biz Lite 30 kg (괌·사이판·미주 23 kg 단위) | jejuair.net cabinBaggage.do |
| ANA | 55×40×25 + 개인 40×30×20(2026-07-01~), 합산 10 kg · 23 kg·158 cm | ana.co.jp carry-rule / special-notice 001424 / checked |
| JAL | 55×40×25 + 개인 1개, 합산 10 kg · 위탁 2×23 kg, 3변 203 cm | jal.co.jp inflight / checked |
| AirAsia | 56×36×23 + 개인 40×30×10, 합산 7 kg · 위탁 20–60 kg(가방당 32 kg) | newsroom.airasia.com 2024-08-08 / 2026-07-21 |
| Delta | 56×35×23 (114 cm) + 개인 물품, **무게 제한 미공시** · 베이직은 개인 물품만 · 위탁 23 kg·157 cm ($45/$55) | delta.com carry-on / baggage overview |
| United | 56×35×23 + 개인 43×25×22 · 베이직은 노선 예외 외 불가 · **무게 제한 미공시** | united.com carry-on-bags |
| Emirates | 이코노미 7 kg 55×38×22, 프리미엄 10 kg, 비즈/퍼스트 7 kg + 7 kg 서류가방 | emirates.com cabin-baggage-rules |
| Qatar | 이코노미 1개 7 kg 50×37×25, 비즈/퍼스트 2개 15 kg | qatarairways.com allowance |
| Cathay Pacific | 이코노미 7 kg 56×36×23, 비즈 10 kg, 퍼스트 15 kg · 위탁 Light 1×23 / Essential·Flex 2×23 | cathaypacific.com fare-classes / FAQ |

**미공시·미확인으로 남긴 항목**
- Delta·United 기내 **무게 제한: 미공시**(공식 페이지에 없음) — 앱은 "no weight limit published"로 표시하고 크기만 판정.
- AirAsia **위탁 수하물 치수 제한: 미확인**(공식 공지에는 무게 20–60 kg·가방당 32 kg만 확인) — `unverified` 메모.
- United **위탁 요금·무료 허용량: 이번 확인에서 재검증하지 않음** — 계산기 안내 문구.
- Emirates·Qatar·Cathay **위탁 허용량은 노선·클래스별** — 공식 계산기/노선 안내로 연결.
- 기획서의 예시("Ryanair 55×40×22가 Priority로 가능")는 공식 페이지(Priority 55×40×20)와 달라 **공식 기준을 따름**(22 cm 깊이는 Priority에서도 불가, 거리 2 cm 초과).

## 전역 규정 (global-rules.json)

- **보조배터리**: ICAO Doc 9284 Addendum No. 1 — **2026-03-27 시행**. 1인 최대 2개, 기내 반입만, 기내 충전 금지, 개별 단락 보호, ≤100 Wh 무승인 / 100–160 Wh 항공사 승인 / >160 Wh 불가. 출처: ICAO addendum 정보문서·뉴스, UK CAA.
- **액체류**: 출발 공항 기준. EU/EEA 100 mL·1 L 투명 봉투. 영국은 **2 L 공항(LHR·LGW·EDI·BHX·BRS·BFS 등)** 과 **100 mL 공항(MAN·STN·LTN·GLA·NCL·EMA·LBA 등)** 으로 나뉨 — 공항별 표 18곳 수록(출처: Heathrow, GOV.UK, 공항 페이지를 정리한 flyteller 2026-11-18 확인).
- 전자담배·라이터, 위탁 금지, 항공사별 주의(바퀴 포함 여부, 합산 무게, 추가 구매 옵션).

## 핵심 로직 (`www/js/fit-core.js`)

- 세 변을 정렬해 비교(`dimCompare`) → 항공사가 높이×너비×깊이 / 가로×세로×깊이 어느 순서로 적든 동일하게 판정.
- 무게: `combinedMaxKg`(합산) 우선, 없으면 아이템 `maxKg`, 둘 다 없으면 미공시.
- 판정: 무료 아이템(기내 가방 → 개인 소품 순) 중 맞는 것 → **ok**; 없으면 유료 추가 옵션(addOns) 중 맞는 것 → **conditional**; 없으면 **fail** + 초과 사유(변·무게).
- 위탁 대안(`checkedAlternative`): 3변 합 ≤ 한도, 무게 ≤ 한도, 포함/유료 표시.
- 단위: 1 in = 2.54 cm, 1 lb = 0.45359237 kg (정확값). 단위 전환 후에도 판정 동일(테스트).

## 폴더 구조

```
www/                       웹 테스트판 소스 (GitHub Pages는 docs/ 서빙)
  index.html privacy.html sw.js manifest.webmanifest icon.svg
  css/app.css
  js/fit-core.js           판정 엔진 (브라우저/Node 겸용)
  js/app.js                UI 컨트롤러
  data/airlines.json       13개 항공사 · 34개 운임 티어 · 출처 · 확인일
  data/global-rules.json   전역 규정 5카드 + 공항 액체 한도 18곳
  data/CHANGELOG.md        데이터 변경 이력
tests/fit-core.test.js     Node 단위 테스트 29개 (외부 의존성 없음)
docs/                      www/ 복사본 + .nojekyll (branch main /docs)
```

## 테스트

```bash
node tests/fit-core.test.js   # 29 tests
```

검증 범위: 단위 정확값·정렬 비교, 기획서 예시 케이스(Ryanair/ANA/Jeju/Korean Air), 조건부(add-on) 판정(Wizz·easyJet·United), 합산 무게·미공시, 신체 소품(개인 물품) 통과, 위탁 대안, cm/in·kg/lb 불변성, 경계값, 데이터 무결성(13개 항공사·확인일·출처·좌표), 전역 규정(ICAO 시행일·영국 공항 분리).

## 배포

GitHub Pages: `ones4u/bagfit-app` → branch `main`, folder `/docs`. `www/` 수정 후 `docs/`에 복사해 커밋한다.

## 다음 단계 (이번 범위 밖)

- Android Kotlin WebView 래퍼 + AdMob(배너 상시, 전면 every_n=3·180초 쿨다운, 규정 카드 전면 금지) + UMP, `app-ads.txt`, 스토어 자산.
- 항공사 100곳+ 확장(지역 팩), 5곳 나란히 비교, 공항별 액체류 체커(Wave 2).

