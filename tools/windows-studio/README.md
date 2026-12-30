# ShareS Windows Studio · 2.5 preview

An offline Windows x64 editor for small C# projects. Build a Windows app, a console app or a class library. The editor uses the .NET Framework compiler on your own PC. It has no network client, background service or remote command listener.

## Open the source package

Extract the complete ZIP. Review the C# files and open `tools/windows-studio/ShareS-Studio.csproj` in Visual Studio with .NET desktop development and the .NET Framework 4.8 targeting pack. Start the project with F5. Stop if you encounter a security warning. The archive contains source and documentation only.

1. Click **Test FrameMint** to compile the original and corrected desktop projects. Two small test windows open in sequence. The corrected app stays open for editing an image. The automated check uses a built-in drawing and exports a PNG in each build folder.
2. Check for **3 → 16 of 16** and **1920 × 1164**. **Save check** optionally saves one line of test results. It is a self-report, not hardware attestation.
3. Try **New** or **Open .cs**. Select all source files for the project together. Use **+ File**, choose an output kind, then **Build**. Compiler diagnostics appear below the tabs. **Save copy** writes a fresh folder. Original files stay untouched.
4. **Build + run** runs local code with your Windows user privileges after confirmation. Only run reviewed code. Build folders remain under `%LOCALAPPDATA%\ShareS\Studio\Builds`. This editor supports the legacy Framework compiler and a fixed set of Framework references. It does not import arbitrary MSBuild targets or resolve NuGet packages.

## Windows에서 시작하기

ZIP 전체를 풀고 소스를 검토하세요. Visual Studio의 .NET 데스크톱 개발 도구와 .NET Framework 4.8 타기팅 팩이 있는 환경에서 `tools/windows-studio/ShareS-Studio.csproj`를 열어 F5로 실행합니다. 보안 경고가 나타나면 중단하세요.

**Windows 검증 시작**을 누르면 내장된 원본과 수정본을 각각 컴파일합니다. 테스트 창이 열렸다가 닫힌 후 새 FrameMint 창이 열립니다. **결과 저장**은 검사 수치만 저장합니다. **열기 .cs**로 직접 선택한 여러 파일은 사본에서 편집합니다. **빌드 및 실행**은 로컬 사용자 권한으로 동작하므로 신뢰하는 소스만 실행하세요.

## Full repository checkout on the main PC

Use the `preview/agent-v2` branch, Node 22.15+ and Python 3. Install dependencies from the repository root and reproduce the browser result offline.

```sh
npm ci --ignore-scripts
npm ci --prefix tools/workspace --ignore-scripts
node --test tools/windows-studio/check.mjs
python tools/windows-studio/build.py Studio.exe
```

To use a **fresh** paired run, follow the TypeScript workspace guide in `tools/workspace`. From the host run

```sh
node tools/workspace/trial.mjs projects/framemint "Test laptop" ./frame-run
python tools/windows-studio/build.py NewStudio.exe ./frame-run/receipt.json
```

The laptop tests a TypeScript version of the layout calculation. The host reproduces both builds, checks source and module hashes and converts the verified arithmetic to C# using an allowlist of integer terms. The Windows editor contains both versions as resources. Its local trial replays the recorded edit without running an AI model on the laptop. Only the FrameMint sample has an automatic repair replay. The browser approval alone never runs Windows programs.
