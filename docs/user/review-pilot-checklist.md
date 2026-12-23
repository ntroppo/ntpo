# ntpo 검토 워크벤치 파일럿 점검표

## 공통 준비

앱 패키지만 시험할 때는 [ntpo local review](../../.github/workflows/review.yml)의 같은 실행에서 운영체제에 맞는 패키지와 `ntpo-review-samples`를 받아 각각 압축을 푼다. 두 운영체제에서 같은 합성 프로젝트를 사용할 수 있다. 이 경우 개발 도구 설치 없이 아래의 수동 점검부터 시작한다.

일반 실행은 기존 홈과 검토 탭을 유지한다. 로컬 검토 전용 실행은 `--ntpo-offline`을 사용한다. 일반 모드가 실행 중이면 먼저 완전히 종료한다. 두 모드는 같은 프로필에서 동시에 실행하지 않는다.

개발 환경은 Node 26.12.1과 pnpm 12.14.0을 사용한다. 아래 명령은 저장소 루트에서 실행한다.

```sh
pnpm install --frozen-lockfile
pnpm -C apps/desktop run ensure:electron
pnpm run build:desktop
pnpm review:fixtures
pnpm test:review
node apps/desktop/scripts/workbench-smoke.mjs
node scripts/workbench-perf.mjs
```

`pnpm review:fixtures`가 출력하는 임시 폴더에 `실험 결과 (1)/보고서.md`, `실험 결과 (1)/측정 결과.csv`, 두 번째 프로젝트용 `실험 결과 (2)`, `손상된 입력.MD`가 생긴다. 모든 값은 테스트 전용이다. 자동 검사는 같은 생성기로 새 프로필과 파일을 만들고 종료 후 지운다. Linux의 화면 없는 환경에서는 각 Electron 명령 앞에 `xvfb-run -a -s "-screen 0 2048x1200x24"`를 붙인다.

검토 DB는 기본적으로 사용자 홈의 `.ntpo/review/review.sqlite`에 있다. Windows에서는 `%USERPROFILE%\.ntpo\review`다. `NTPO_HOME`을 지정하면 그 아래의 `review`를 사용한다. 개발 서버 연결은 `review-dev`로 분리한다. 첨부는 `blobs/sha256`의 내용별 사본을 사용한다. 백업에는 DB와 첨부가 모두 필요하다. 앱 번들, 설치 폴더와 실행 디렉터리에는 검토 기록을 저장하지 않는다.

## macOS Apple Silicon

[ntpo local review](../../.github/workflows/review.yml)를 작업 브랜치에서 수동 실행한다. 기본값 `both`는 Linux 검사를 통과한 뒤 두 OS에서 패키징한다. 단일 OS의 회귀를 고칠 때만 `macos` 또는 `windows`를 고른다. 패키지와 로그는 비공개 작업 산출물로 7일간 보관한다. 실패한 실행에도 진단용 산출물이 남을 수 있으므로 작업 결과를 함께 확인한다.

- `ntpo-review-macos-arm64`에 DMG, ZIP과 `SHA256SUMS`가 들어 있다. `review-dist`에서 `shasum -a 256 -c ../review-evidence/SHA256SUMS`로 대조한다.
- `ntpo-review-evidence-macos-arm64`에는 OS와 CPU, DMG 검사 로그, 각 사본의 `bundle.log`, `package.json`, `acceptance.json`과 화면 캡처가 들어 있다. ZIP에서 기존 스모크 테스트와 성능 측정도 실행한다.
- 이 빌드는 로컬 개발용 임시 서명(`identity: "-"`)을 사용한다. Developer ID 서명, 공증, 티켓, Gatekeeper 배포 승인은 별도로 확인해야 한다. 다운로드한 앱이 차단되면 보안 설정이나 격리 속성을 변경하지 말고 해당 Mac에서 소스로 빌드한다.

Mac에서 직접 패키징하고 두 사본을 검사하려면 의존성을 설치한 뒤 아래 명령을 실행한다. `review-dist`에는 같은 빌드의 DMG와 ZIP을 한 개씩만 둔다. 서버나 개발 서버를 따로 띄우지 않는다.

```sh
uname -m
NTPO_DESKTOP_SSH_RUNTIME_BUNDLE_OPTIONAL=true pnpm dist:desktop:mac:arm64 --output-dir review-dist
bash scripts/test-review-macos.sh
```

수동 점검은 ZIP에서 꺼낸 `NTPO.app`이 있는 디렉터리에서 시작한다. 첫 실행에는 빈 보고서 목록과 **보고서 열기**가 보인다. 재실행할 때는 같은 터미널에서 마지막 줄만 다시 실행한다.

```sh
export NTPO_HOME="$(cd "$(mktemp -d)" && pwd -P)"
./NTPO.app/Contents/MacOS/NTPO --ntpo-offline --lang=ko-KR --user-data-dir="$NTPO_HOME/userData"
```

Windows 압축판도 빈 프로필로 시작한다. PowerShell에서 압축을 푼 디렉터리로 이동한 뒤 실행한다.

```powershell
$env:NTPO_HOME = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))).FullName
.\ntpo.exe --ntpo-offline --lang=ko-KR "--user-data-dir=$env:NTPO_HOME\userData"
```

### 인수 절차

패키지 자동 검사는 `REVIEW_BINARY`로 실행 파일을 지정하고 `pnpm test:review`를 실행한다. `REVIEW_EVIDENCE`를 지정하면 로그용 JSON과 화면 캡처가 남는다. 시스템 대화상자의 파일 선택 결과만 대체하고 실제 가져오기, SQLite 쿼리, 사본 검증과 재실행을 거친다. 실제 Dock과 한글 입력기 검증은 다음 항목을 별도로 기록한다.

| ID  | 방법과 기대 결과                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | 연결을 끊고 ⌘O 또는 **보고서 열기**로 첫 폴더의 Markdown과 CSV를 함께 선택한다. 이름을 입력해 가져온 뒤 한글, 표, 수식과 차트를 확인한다. 검토 메뉴에서 통합 Markdown을 저장한다. 외부 이미지와 스크립트는 실행되지 않는다.                                                                         |
| M2  | **원본 표 열기**로 CSV를 열고 2행의 12.3400을 눌러 **이 수치 검토**를 고른다. 근거를 누르면 같은 파일의 2행을 다시 선택한다. 배치 8 조건과 판단 이유를 기록해 채택한다. 3행의 8.75는 다른 이유로 기각한다. 두 번째 폴더는 별도 프로젝트로 가져와 21.7600과 첫 프로젝트의 기록이 섞이지 않는지 본다. |
| M3  | 실제 ⌘W와 Dock 클릭으로 세 번 다시 연다. 선택한 프로젝트, 표, 행과 검토 패널이 유지되고 입력이 중복되지 않아야 한다. 최소화한 창도 복원한다. ⌘,로 프로젝트 설정을 연다. 자동 검사는 창 닫기와 activate 이벤트를 사용한다.                                                                           |
| M4  | 저장 직후 ⌘Q로 완전히 종료하고 원본 폴더를 옮긴 뒤 같은 프로필로 다시 실행한다. 두 기록과 근거가 중복 없이 복원되어야 한다. 검토 홈에서 종료했다면 다음 시작 화면도 홈이다.                                                                                                                         |
| M5  | 실제 두벌식 입력기로 판단 이유를 조합하며 Enter를 누른다. 조합 중에는 제출되지 않아야 한다. 전체 선택, 복사, 붙여넣기, 실행 취소와 다시 실행을 확인한다. 자동 검사는 조합 이벤트와 격리된 데스크톱의 편집 명령을 사용한다.                                                                          |
| M6  | 읽을 수 없는 파일과 손상된 입력을 연다. 자동 검사는 합성 DB에만 실패 트리거를 넣어 저장을 거부하고 창 닫기 중단, 이전 기록 보존과 재시도를 확인한다.                                                                                                                                                |
| W1  | Windows에서 Ctrl+O로 시작해 M1·M2·M4·M6을 반복한다. 마지막 창을 닫으면 종료되며 같은 프로필에 기록과 첨부가 남는다.                                                                                                                                                                                 |

공식 참고 문서는 [Electron 앱 수명 주기와 경로](https://www.electronjs.org/docs/latest/api/app), [보안](https://www.electronjs.org/docs/latest/tutorial/security), [네이티브 모듈](https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules), [electron-builder 서명](https://www.electron.build/v26/docs/features/code-signing/code-signing-mac/), [GitHub 러너](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [Apple 공증](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)이다.

## Windows 11 x64

이 워크플로는 검토용 미리보기 빌드다. 원격 호스트에 설치할 macOS ARM64와 Linux x64·ARM64용 SSH CLI 묶음은 포함하지 않는다. 런타임 자동 설치와 배포 검증에는 같은 버전의 세 묶음을 포함한 릴리스 빌드가 필요하다.

- [ ] Actions에서 [NTPO Windows x64](https://github.com/ntroppo/ntpo/actions?query=workflow%3A%22NTPO+Windows+x64%22)를 `package` 옵션을 켠 상태로 수동 실행한다. 커밋, 실행 번호, OS 빌드와 서명 상태를 기록한다. 오프라인 검토, 강제 종료 복구, 탭 전환 중 하나라도 실패하면 배포를 보류한다.
- [ ] 설치 파일과 ZIP을 내려받아 PowerShell에서 `Get-FileHash -Algorithm SHA256 <파일>`로 각각 확인한다. `checksums.json`의 파일명, 버전, SHA-256을 대조한다. 압축을 푼 뒤 ntpo.exe도 대조한다. 해시와 서명 상태는 별개로 확인한다.
- [ ] 표준 사용자 계정으로 `C:\사용자 테스트\한글 경로\`처럼 공백이 있는 쓰기 가능한 경로에서 설치판과 압축판을 각각 실행한다. 일반 실행 시 기존 홈에서 상단 검토 탭을 열어도 창이 하나인지 확인한다. 별도로 같은 실행 파일에 `--ntpo-offline` 옵션을 붙여 실행하면 채팅 서버 실행과 자동 외부 요청이 없어야 한다.
- [ ] 배율 125%, 150%에서 1366×768과 1920×1080을 확인한다. 검토 홈의 개입 카드와 실행 요약, Tab 포커스, 도구 설명, 긴 제목, 표 가로 이동과 대화상자 닫기를 점검한다. 채팅으로 두 번 왕복하고 PID와 작성 중인 판단이 유지되는지 확인한다.
- [ ] 임시 프로필에 프로젝트 두 개를 만들고 다른 프로젝트의 근거 연결과 조건 불일치 채택이 모두 거부되는지 확인한다. 같은 제출을 반복해 기록 수가 늘지 않아야 한다.
- [ ] 저장소 · 백업에서 로컬 백업을 만든다. 별도 테스트 프로필에서 복원 후 판단 수와 원문 위치를 대조한다. 전체 저장소를 교체하므로 개인 자료가 있는 프로필에 복원하지 않는다. 변조된 백업은 거부되고 기존 자료가 유지되어야 한다.
- [ ] Chrome과 Edge에서 검토 HTML을 각각 인터넷 연결 없이 열어 응답 JSON을 저장한다. 원본 질문으로 가져온 뒤 같은 응답을 두 번 넣어도 한 건만 남아야 한다. 원문 공개 범위를 먼저 확인한다.
- [ ] 두 기기에서 같은 프로젝트 ID로 같은 자료를 열고 동일한 위치에 같은 주장을 등록한다. 서로 다른 판단을 내보내고 Git으로 직접 교환한 뒤 반론 게이트와 재가져오기 0건을 확인한다. 공유 폴더에는 원문이 들어간다.
- [ ] 테스트용 Linux SSH 별칭과 절대 경로를 선택한다. 확인 전에는 접속이 없어야 한다. 호스트 키 변경, 연결 실패, 경로 이탈 시 로컬 원문이 유지되는지 확인한다. tmux 연결은 표시된 세션 키에만 적용되고 셸 입력이 없어야 한다.
- [ ] 파일럿 동의 기본값이 꺼져 있는지 확인한다. 개인정보가 없는 과제 코드로 동의한 뒤 작업을 수행하고 동의를 끈다. JSON에 과제 해시, 시각, 동작, 결과, 소요 시간 외 정보가 없고 이후 동작도 추가되지 않아야 한다. 파일 전송은 자동으로 진행되지 않는다.

## 성능과 중단 기준

`pnpm run build:desktop` 후 `node scripts/workbench-perf.mjs`를 실행한다. 압축판은 환경 변수 `REVIEW_BINARY`에 실행 파일 경로를 지정한다. 임시 프로필에서 1 MiB Markdown과 10열 10만 행 CSV로 30개 새 프로젝트를 만든다. 같은 파일의 사본은 중복 제거될 수 있다. 같은 프로세스에서 가까운 순위 방식으로 29번째 측정값을 p95로 사용한다.

| 항목      | 측정 범위                                                         |  목표 |
| --------- | ----------------------------------------------------------------- | ----: |
| 첫 표     | 프로젝트 클릭부터 10만 행 수와 첫 셀을 그린 다음 프레임까지       |   3초 |
| 전체 색인 | 미리보기부터 저장, 본문 및 마지막 CSV 레코드 검색 성공까지        |  15초 |
| 원본 이동 | 필터된 셀 선택 후 필터 해제부터 해당 원본 행이 화면에 보일 때까지 | 500ms |
| 필터      | 검색어 입력부터 일치하는 한 행을 그린 다음 프레임까지             | 200ms |

조건이 다른 쌍의 채택, 프로젝트 간 기록 혼입, 확정 기록 손실·중복, 사용자 동의 없는 외부 요청·실행이 한 건이라도 있으면 중단한다. 커밋과 재현 절차, 민감한 정보를 가린 화면, 실패한 단계와 장비를 기록한다.

## 2026-12-16 사전 검증 기록

Linux ARM64의 임시 프로필과 합성 자료를 사용했다. Windows 11 항목은 해당 환경에서 별도로 확인한다.

- [x] 두 예제를 열어 조건 불일치와 재측정 결과를 확인했다. 통계 예제에서 결측 처리와 표본 기간을 맞춘 두 번째 버전만 비교 가능했다.
- [x] 한글과 공백을 포함하는 임시 경로에서 가져오기, 백업과 복원, 변조 거부를 확인했다. 작업 프로세스 강제 종료 30회와 저장소 재열기 10회 후 항목별 300건을 대조했다.
- [x] 오프라인 Electron에서 외부 요청 0건을 확인했다. Chromium에서 HTML 검토 요청을 열고 응답 파일을 저장해 다시 가져왔다. 1366×768과 1920×1080의 100%, 125%, 150% 화면에서 패널 넘침이 없었다.
- [x] 10만 행 10열 CSV와 1 MiB Markdown으로 30회 측정했다. p95는 첫 표 449.5 ms, 전체 색인 313.5 ms, 원본 이동 125.4 ms, 필터 30.6 ms였다.

Windows 11 설치판과 압축판, Edge, 실제 두 기기의 교환과 SSH 확인을 마칠 때까지 외부 파일럿 배포를 보류한다.
