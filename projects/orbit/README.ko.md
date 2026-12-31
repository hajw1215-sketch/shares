# Orbit · 다른 노트북에서 React 예매 앱 테스트하기

[실제 화면 5장과 수정된 앱 체험](https://hajw1215-sketch.github.io/shares/orbit/) · [실행 기록](verified/receipt.json) · [소스 변경](verified/repair.diff) · [영문 기술 문서](README.md)

메인 PC의 Qwen3-VL 2B가 다른 노트북에 표시된 예매 앱을 보고 버튼 이름을 선택합니다. 승인된 브라우저가 해당 HTML 버튼을 클릭하고 화면을 다시 보냅니다. 샘플 예매만 처리하며 외부 예약이나 결제는 없습니다.

## 실제 기기에서 확인한 순서

| 순서 | 화면과 동작 | 결과 |
| --- | --- | --- |
| 1 | [예매 옵션](verified/frame-0.webp)에서 2인권 선택 | 모델이 Duo를 읽고 노트북에서 클릭 |
| 2 | [가격 확인](verified/frame-1.webp) | 1인당 12달러인데 2인 14달러로 표시되어 확인 중단 |
| 3 | [수정본 재배포](verified/frame-2.webp) | 가격 함수를 찾아 모델이 곱셈식을 작성하고 11개 계산 검사 통과 |
| 4 | [같은 옵션 다시 선택](verified/frame-3.webp) | 표시 금액과 앱 내부 값, 별도 계산이 24달러로 일치해 Confirm 클릭 |
| 5 | [완료 화면](verified/frame-4.webp) | 모델이 Booked와 24달러를 읽고 상태값과 대조 |

한 번의 성공 기록은 84.9초입니다. 시연을 위해 가격 계산에 오류를 넣었습니다. 실행 중 모델의 메모리 사용량을 줄이고, 완료 상태를 읽을 때 배너 제목과 본문을 구분하도록 지침을 보완한 후 처음부터 다시 검증했습니다.

## 새로 실행하기

Node.js 22.15 이상을 준비하고 `preview/agent-v2` 브랜치의 저장소 루트에서 아래 명령을 실행합니다.

```powershell
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run replay:react
npm run build:orbit -- ./orbit-site
```

`orbit-site/index.html`에서 화면 기록과 수정된 앱을 볼 수 있습니다. 재생 검사는 저장한 모델 응답을 사용해 빌드 결과와 화면 해시, 클릭 순서 및 소스 변경을 확인합니다. 이 과정에는 노트북이나 모델이 필요하지 않습니다.

실제 기기 테스트에는 [호스트와 승인된 브라우저](../../tools/workspace/README.md#run-a-new-repair-between-two-pcs), [메인 PC의 비전 모델과 파이썬 환경](../../tools/workspace/VISION.ko.md)이 필요합니다. 최신 호스트에서 `SHARES_WORKSPACE=1`을 설정합니다. 이미 등록된 자동 연결 탭이 대기 상태라면 새 화면을 자동으로 불러올 수 있습니다. 앱이 실행되는 동안 해당 탭을 열어 두세요.

```powershell
$env:SHARES_VISION_DIR = 'C:\Models\Qwen3-VL'
$env:SHARES_VISION_PYTHON = 'C:\Vision\Scripts\python.exe'
npm run agent:react -- "Test laptop" ./new-run 2
```

기기 이름, 새 결과 폴더, 인원수(1·2·4)를 지정합니다. 수정본은 결과 폴더에 저장하며 원본은 유지합니다.

## 지원 범위

- 메인 PC에서 React UI를 번들로 만듭니다. 노트북은 수정 가능한 TypeScript 가격 모듈을 컴파일하고 QuickJS 안에서 실행합니다.
- 모델은 Orbit 앱의 화면을 보고 버튼 이름을 선택합니다. 실제 클릭은 앱 내부의 해당 버튼에만 프로그램 방식으로 전달합니다. 화면은 앱에 표시된 SVG 레이어를 합성한 416 × 520 이미지입니다. 바탕화면과 다른 탭은 포함하지 않습니다.
- 테스트 목표, 가격 규칙과 허용된 화면 전환은 정의되어 있습니다. 모델은 버튼을 선택하고 가격을 읽으며, 잘못된 함수에서 바꿀 계산식을 작성합니다. 코드를 최대 3번 제안하고 검증된 수정본을 한 번 재배포합니다. 화면 판정이 상태값과 다르거나 권한을 해제하면 다음 단계로 넘어가지 않습니다.
- 일반 웹사이트나 임의의 Windows 프로그램을 조작하는 기능은 포함되지 않습니다. 공개 체험판은 방문자의 브라우저에서만 동작합니다.
