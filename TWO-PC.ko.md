# ShareS v0.4.0 · PC 두 대로 키오스크 워커 복구하기

[웹 데모](https://hajw1215-sketch.github.io/shares/) · [소스 ZIP](https://github.com/hajw1215-sketch/shares/releases/download/v0.4.0/ShareS-0.4.0.zip) · [English guide](README.md#two-pc-recovery)

## 복구 범위

현장 PC의 에이전트가 살아 있고 키오스크 계산 프로세스인 워커만 중단된 경우를 다룹니다. 개발자 PC에서 복구를 승인하면 현장 에이전트가 메모리에 보관한 마지막 정상 WebAssembly 배포본의 서명을 다시 확인하고 새 워커로 실행합니다. 실행 버전, 모듈 전체 SHA-256과 기준 주문 금액을 다시 읽어 확인합니다.

| 상태 | 의미와 조치 |
| --- | --- |
| 실행 중단 | 에이전트는 응답하지만 워커가 중단됐습니다. 양쪽이 복구를 허용하고 복구 가능한 모듈이 있으면 **워커 복구**가 표시됩니다. |
| 연결 끊김 | 연결 실패, 인증 실패 또는 오래된 응답입니다. 현장 전원, 연결과 에이전트를 확인하세요. 복구 명령을 보내지 않습니다. |
| 대기 중 | 실행할 모듈이 없습니다. 현장 에이전트가 재시작되면 메모리 상태도 사라집니다. |
| 실행 중 | 현재 워커가 응답합니다. 최근 오류는 과거 기록일 수 있습니다. |

공개 웹 데모에서는 가상 기기 3대를 사용합니다. 아래 실습은 Windows PC 한 대에서 프로세스와 인증서를 분리해 루프백 통신으로 검증했습니다. 물리 PC 두 대에서의 실증은 아직 남아 있습니다.

## 1. 두 PC 준비

같은 사설 IPv4 서브넷에 있는 전용 테스트 PC 두 대와 Node.js 22 이상이 필요합니다. 개발자 PC에는 Python 3.10 이상도 필요합니다. 운영 중인 키오스크에 실습용 업데이트를 보내지 마세요.

현장 PC에서 `ipconfig`로 사용할 네트워크 어댑터의 IPv4 주소를 확인합니다. 개발자 PC에서 소스 ZIP을 풀고 `package.json`이 있는 폴더에서 PowerShell을 엽니다.

```powershell
npm.cmd ci --ignore-scripts
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/requirements.txt
$pair = Join-Path $HOME "shares-pair-040"
$fieldIP = Read-Host "현장 PC의 사설 IPv4 주소"
.\.venv\Scripts\python.exe tools/pair.py --address $fieldIP --out $pair
```

페어링 폴더는 저장소 밖의 새 경로를 사용하세요. 이미 있으면 다른 이름을 선택하세요. 기본 포트는 TCP 8443입니다. 생성된 **field 폴더만** 신뢰할 수 있는 방법으로 현장 PC의 비공개 폴더에 옮깁니다. 개발자용 서명 키가 들어 있는 `developer` 폴더는 전송하지 마세요. 예전 페어링에 들어 있는 에이전트는 v0.4.0 명령을 지원하지 않습니다.

## 2. 현장 PC에서 실습 모드 시작

복사한 `field` 폴더에서 실행합니다. 실습 중에는 창을 열어 두세요.

```powershell
node --env-file=field.env app/field/main.mjs --lan --drill
```

`Kiosk listener ready.`가 표시되는지 확인합니다. `--drill`은 이 현장 콘솔에서만 워커 중단 실습을 허용합니다. 중단 실습 없이 복구 기능만 사용하려면 **시작할 때** `--drill` 대신 `--allow-recovery`를 사용하세요. 일반 `--lan`이나 기존 `start-field.cmd`로 시작하면 원격 워커 복구는 꺼져 있습니다.

## 3. 개발자 PC에서 테스트용 배포와 감시 시작

1단계에서 연 같은 PowerShell 창으로 돌아와 비어 있는 테스트 에이전트에만 다음 명령을 실행합니다. 미리 작성된 모듈을 사용하며 AI를 호출하지 않습니다.

```powershell
npm.cmd run trial -- --pair "$pair" --drill
```

정상 모듈, 잘못된 업데이트, 수리본을 차례로 보냅니다. `rejected.actual`이 1750, `verified.corrected.actual`이 1250인지 확인하고 `verified.active` 및 `verified.digest`를 기록합니다. 이 단계는 모듈을 교체합니다. 이미 모듈을 실행 중인 경우 실습 배포는 생략하세요.

```powershell
npm.cmd run dashboard -- --recover-pair "$pair"
```

출력된 `http://127.0.0.1` 주소를 개발자 PC에서 엽니다. 기기 이름 옆 식별자는 현장 인증서의 지문 앞 8자리입니다. 실행 버전 옆 식별자는 모듈 해시 앞 8자리입니다. 모니터링만 하려면 `--recover-pair` 대신 `--pair`를 사용하세요. 대시보드 포트는 외부에 공개하지 마세요.

## 4. 장애 재현과 복구 검증

1. 현장 PC의 실습 콘솔에서 `drill`을 입력하고 Enter를 누릅니다. 에이전트 창은 닫지 마세요.
2. 개발자 PC에서 **실행 중단**이 나타날 때까지 기다립니다. 서버와 화면이 각각 2초마다 조회하므로 반영에는 몇 초가 걸릴 수 있습니다.
3. 기기와 마지막 검증 빌드를 확인하고 **워커 복구**를 눌러 승인합니다.
4. **복구 완료 · 동일 빌드 확인**과 **실행 중**을 확인합니다. 실행 버전과 전체 SHA-256이 3단계와 같고 영수증이 12.50달러여야 합니다.
5. 응답이 유실되면 먼저 새로고침해 현재 상태를 확인하세요. 동일한 요청은 자동으로 재전송되지 않습니다. 실습 종료 시 두 PC에서 Ctrl+C로 중지합니다.

실험 기록을 공유할 때는 실제 IP, 인증서, 키, 환경 파일, 폴더 경로와 원본 로그를 제외하세요. 테스트 환경과 관찰한 상태 전환만으로도 충분합니다.
