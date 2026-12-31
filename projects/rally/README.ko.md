# ShareS로 내 React 예제 검사하기

[원본](src/) · [AI가 만든 테스트](verified/plan.json) · [첫 수정](verified/patch-0.json) · [두 번째 수정](verified/patch-1.json) · [검증된 복사본](verified/fixed/src/) · [전체 기록](verified/receipt.json)

Rally는 오류 세 개를 심은 점수판입니다. 메인 PC에 득점하면 1점이 올라가고 초기화하면 0점이 되며 버튼은 패널 안에 들어와야 한다는 요구사항을 줬습니다. 메인 PC의 로컬 모델이 노트북에서 돌아온 첫 화면과 버튼 목록을 보고 득점 두 번과 초기화 한 번을 제안했습니다. 첫 클릭 전에 기대값을 파일로 고정했습니다.

| 노트북 실행 | 첫 득점 | 두 번째 득점 | 초기화 | 버튼 잘림 |
| --- | ---: | ---: | ---: | --- |
| 원본 | -1 | -2 | 1 | 있음 |
| TypeScript와 CSS 수정 후 | 1 | 2 | 1 | 없음 |
| JSX 수정 후 | 1 | 2 | 0 | 없음 |
| 동일 버전 재실행 | 1 | 2 | 0 | 없음 |

![수정 전](verified/frame-1.webp) ![최종 확인](verified/frame-4.webp)

## 재현하기

Node 22.15 이상과 Git이 있는 PC에서 다음 명령을 실행하세요.

```sh
git clone --single-branch --branch preview/agent-v2 https://github.com/hajw1215-sketch/shares.git
cd shares
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
npm run replay:import
```

기존 기록을 재생하면 각 버전의 소스를 빌드하고 React 상태 변화와 저장된 이미지의 해시를 확인합니다. AI 추론이나 다른 PC에서의 화면 측정은 새 실행에서만 이뤄집니다.

## 내 프로젝트로 실행하기

[기기와 워크스페이스](../../tools/workspace/README.md#run-a-new-repair-between-two-pcs), [메인 PC의 로컬 모델](../../tools/workspace/VISION.md#try-a-project)을 준비합니다. 아래에서 기기 이름을 바꾸고 새 폴더를 지정하세요. 마지막에 프로젝트 기준 진입 파일 경로를 추가할 수 있습니다.

```sh
npm run agent:import -- projects/rally "등록한 기기 이름" ./my-run "The score starts at zero. Each Goal adds one point to the current score. Reset clears the score to zero. All controls must fit the panel."
```

원본을 유지하고 결과는 새 폴더의 `fixed/`에 저장합니다. 승인된 브라우저에 소스가 전송되고 최근 소스가 보관되므로 비밀 정보가 없는 예제로 실행하세요. AI가 규칙을 잘못 이해할 수 있어 테스트 계획과 변경 내역을 확인한 후 적용하세요.

현재는 React만 외부 라이브러리로 쓰는 동기식 컴포넌트, 숫자 출력 한 개와 고유한 이름의 버튼 1~5개, 단순 CSS에 맞춘 실험판입니다. 최대 24개 파일과 직렬화 기준 32,768자까지 받습니다. 브라우저의 격리된 가상 머신에서 React 테스트 렌더러를 실행하고 허용된 요소를 화면에 그립니다. 기록된 이미지는 브라우저가 측정한 패널을 캔버스에 다시 그린 결과입니다. 자동 수정 범위는 산술식, 상태 설정 인수, 화면 밖으로 넘치는 고정 폭입니다. 외부 API, 임의의 npm 패키지, 서버 렌더링, 전체 타입 검사까지 검증하지 않습니다. [자세한 지원 범위](README.md#what-runs)
