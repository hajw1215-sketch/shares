# ShareS 화면 검사와 여러 파일 자동 수정

메인 PC에서 로컬 모델을 실행하고, 승인된 노트북의 브라우저에서 작은 TypeScript 프로젝트를 빌드하고 테스트합니다. 앱이 그린 캔버스를 비교해 수치 검사로 놓친 오류도 확인합니다. [영문 기술 문서와 실측 화면](VISUAL.md)을 함께 참고하세요.

## 검증 기록

| 프로젝트 | 변경한 소스 | 브라우저 수치 검사 | 화면 영역 검사 | 메인 PC 검사 | 소요 시간 |
| --- | --- | --- | --- | --- | --- |
| [포스터](../../projects/afterglow/visual/verified/) | 2개 파일 3줄 | 5/16 → 16/16 | 1/3 → 3/3 | 24/24 | 24.231초 |
| [사용량 그래프](../../projects/meter-board/verified/) | 2개 파일 2줄 | 4/4 → 4/4 | 3/5 → 5/5 | 8/8 | 14.874초 |
| [열차 승차권](../../projects/night-express/verified/) | 2개 파일 2줄 | 2/2 → 2/2 | 1/4 → 4/4 | 6/6 | 14.379초 |

같은 노트북에서 성공한 각 실행의 측정값입니다. 메인 PC 검사에는 브라우저 수치 검사와 별도로 준비한 추가 사례가 포함됩니다. 개발 도중 포스터 수정이 처음에는 실패해 요구사항 설명을 보완했습니다. 위 포스터 실행에서는 원래 계산식을 반복한 답을 거절하고 두 번째 답을 채택했습니다.

## 저장된 결과를 내 PC에서 확인하기

Node.js 22.15 이상과 Git이 필요합니다. 아래 명령은 등록된 기기에 연결하지 않습니다.

```powershell
git clone --single-branch --branch preview/agent-v2 https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run test:workspace
node tools/workspace/replay-visual.mjs projects/night-express projects/night-express/verified
```

## 두 PC에서 다시 실행하기

[메인 PC와 승인된 브라우저 설정](README.md#run-a-new-repair-between-two-pcs)을 완료하고 메인 PC에 Qwen 어댑터와 워크스페이스를 켭니다. 브라우저에 들어오는 작업, 프로젝트, 개발 워크스페이스를 허용한 뒤 탭을 열어 둡니다. 같은 등록과 권한이 유지되면 프로젝트마다 승인할 필요가 없습니다. 웹 앱에서 작업 권한을 해제할 수 있습니다.

메인 PC의 다른 터미널에서 아래 기기 이름을 본인의 등록 이름으로 바꾸고, 매번 새로운 결과 폴더를 사용하세요.

```powershell
npm run agent:visual -- projects/night-express "Test laptop" ./ticket-result
```

실행이 끝나면 결과 폴더에서 수정된 소스와 `repair.diff`, `receipt.json`, `screen-0.webp`, `screen-1.webp`를 볼 수 있습니다. 수치와 화면이 모두 정상이면 첫 실행에서 종료합니다. 수정본이 재검증에 실패하면 중단합니다.

## 새 프로젝트에 적용하기

[승차권 설정](../../projects/night-express/workspace.json)을 복사해 코드와 테스트를 교체하세요. `layers`의 사각형과 텍스트 위치에 `$0` 등을 넣어 계산 결과에 연결할 수 있습니다. `regions`에는 416×520 캔버스에서 검사할 영역, 색상, 허용 픽셀 수를 지정합니다. `expected`가 `null`이면 해당 결과를 연결된 화면 영역으로 검사합니다.

메인 PC는 독립된 테스트로 수정할 계산식을 찾고 AI가 새 식을 작성합니다. 여러 파일의 수정 사항을 먼저 합쳐 검증한 뒤 같은 노트북에 한 번에 보냅니다. 화면 검사는 지정된 색상의 픽셀 수를 사용합니다. AI 모델에는 측정값과 관련 소스가 전달되며 바탕화면은 수집하지 않습니다.

현재 지원 범위는 정수 입출력을 사용하는 TypeScript 모듈과 워크스페이스 캔버스입니다. 한 번에 최대 6개의 한 줄 계산식을 변경할 수 있습니다. 임의의 Windows 프로그램 제어, 파일 시스템 접근, 프로덕션 배포는 포함되지 않습니다.
