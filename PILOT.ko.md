# ShareS 현장 시험 안내

[웹에서 먼저 실습](https://hajw1215-sketch.github.io/shares/?pilot=1) · [English](PILOT.md) · [결과 남기기](https://github.com/hajw1215-sketch/shares/issues/1)

고객 주문이 없는 승인된 테스트 PC만 사용합니다. 실습 명령은 [최신 소스](https://github.com/hajw1215-sketch/shares/archive/refs/heads/main.zip)에 들어 있습니다. 기존 v1.0.0 설치 파일에는 포함되지 않습니다.

## 1. 관리 PC에서 준비

양쪽 PC에 Node.js 22 이상, 관리 PC에 Python 3.10 이상이 필요합니다. 압축을 푼 프로젝트 폴더에서 PowerShell을 열고 실행합니다.

```powershell
npm.cmd ci --ignore-scripts
python -m venv "$HOME\shares-pilot-venv"
$python = "$HOME\shares-pilot-venv\Scripts\python.exe"
& $python -m pip install -r tools/requirements.txt
$env:SHARES_TEST_PYTHON = $python
npm.cmd run pilot -- --local
```

`"result": "pass"`이면 로컬에서 잘못된 업데이트 거부, 워커 자동 복구, 에이전트 두 번 재시작, 이전 버전 복원을 확인한 것입니다. 기존 기기를 변경하지 않습니다.

## 2. 현장 PC 연결

이미 승인한 페어가 있으면 새로 만들지 말고 `$pair`를 해당 루트 경로로 지정합니다. 처음이라면 아래 예시 주소를 **같은 사설망의 현장 테스트 PC 주소**로 바꾸고 관리 PC에서 실행합니다.

```powershell
$pair = Join-Path $HOME "shares-pilot-01"
& $python tools/pair.py --address 192.168.1.42 --out $pair
```

생성된 폴더에서 **field 폴더만** 안전한 경로로 현장 PC에 전달하고, 현장 PC의 해당 폴더에서 실행합니다. 관리 PC에서만 접속할 수 있게 제한하고 인터넷에 포트를 열지 마세요. 지점이 다르면 [기존 사설 VPN 연결 안내](TWO-PC.ko.md#외부-지점-연결)를 따르세요.

```powershell
node --env-file=field.env app/field/main.mjs --lan
```

## 3. 관리 PC에서 조회만 실행

현장 창에 `Kiosk listener ready.`가 뜨면 창을 유지하고 관리 PC에서 실행합니다.

```powershell
node tools/pilot.mjs --pair "$pair" --checks 6
```

- `connected-empty`는 연결된 빈 에이전트입니다. 배포에 성공했다는 뜻은 아닙니다.
- `stable-quote`는 모든 응답에서 같은 빌드와 12.50달러 계산 결과를 확인했다는 뜻입니다.
- `review`는 응답 누락, 계산 실패 또는 버전 변경입니다. 배포를 멈추고 관리자의 확인을 받으세요.

2초 간격으로 최대 120회 조회합니다. 결과에는 기기명, IP, 인증서 지문이나 원본 로그가 없습니다. 관찰만 허용된 장비는 여기서 종료하세요.

## 4. 선택 실습

변경 권한을 받은 **비어 있는 별도 LAN 시험 기기**에서만 진행합니다. 현장 창에서 Ctrl+C로 종료하고 다시 시작합니다.

```powershell
node --env-file=field.env app/field/main.mjs --lan --drill --auto-recover
```

관리 PC에서 아래 명령을 실행하면 예제 모듈을 배포하고, 실패한 주문을 재현하고 수정본을 검증합니다.

```powershell
npm.cmd run trial -- --pair "$pair" --drill
node tools/pilot.mjs --pair "$pair" --checks 6
```

현장 창에 `drill`을 입력하면 예제 워커가 멈춥니다. 자동 복구된 뒤 조회를 반복하고, 에이전트를 일반 `--lan` 모드로 재시작해 [관리 화면](TWO-PC.ko.md)에서 실행 식별자와 12.50달러를 대조합니다. Windows 재부팅은 점검 시간과 승인을 별도로 확보한 경우에만 진행하세요.

실습이 끝나면 Ctrl+C로 종료하고 양쪽 임시 페어는 내부 정책에 맞게 폐기하세요. 공개 피드백에는 실습 유형, 마지막 성공 단계와 막힌 점만 남겨 주세요. 키·IP·인증 코드·로그·화면·고객 정보는 올리지 마세요.
