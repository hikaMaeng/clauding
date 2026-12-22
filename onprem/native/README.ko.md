# Clauding {{CLAUDING}} 네이티브 오프라인 설치

설치할 PC의 운영체제와 CPU에 맞는 ZIP 한 개를 복사한다. 압축을 푼 폴더가 프로그램 설치 위치다. ZIP에 Node.js {{NODE}}, Claude Code {{CLAUDE}}를 포함했다. Docker와 npm을 설치하거나 외부에서 파일을 내려받을 필요가 없다. 모델은 사내 서버에서 실행한다.

## ZIP 선택

| 설치할 PC | 파일 |
|---|---|
| Windows x64 | `{{PREFIX}}-windows-x64.zip` |
| Windows ARM64 | `{{PREFIX}}-windows-arm64.zip` |
| Linux x86-64 | `{{PREFIX}}-linux-x64.zip` |
| Linux ARM64 | `{{PREFIX}}-linux-arm64.zip` |
| Apple Silicon Mac | `{{PREFIX}}-macos-arm64.zip` |
| Intel Mac | `{{PREFIX}}-macos-x64.zip` |

여섯 ZIP 모두 실행 파일의 CPU 형식과 압축 무결성을 검사한다. 배포 폴더의 `manifest.json`에서 `smokeTest` 항목을 보면 빌드 중 실제 모델에 연결해 파일 작성을 확인한 환경을 알 수 있다.

Windows에서는 설정 → 시스템 → 정보의 시스템 종류를 확인한다. Linux와 macOS에서는 `uname -m`을 실행한다. `x86_64`는 x64, `aarch64`와 `arm64`는 ARM64에 해당한다. Linux 패키지는 glibc 환경용이다. Alpine용 musl 빌드는 포함하지 않는다.

## 사내 API 준비

예시는 이 환경에서 확인한 Apibond 주소 `http://192.168.0.6:18180`을 사용한다. 설치할 때 실제 사내 서버의 주소로 바꾼다. 같은 PC에서 API가 실행될 때만 `127.0.0.1`을 쓴다. 주소를 생략하면 `http://127.0.0.1:18180`이 기본값이다.

서버는 Anthropic Messages 형식의 `POST /v1/messages`와 스트리밍, 도구 호출을 지원해야 한다. 서버에 `qwen38-27b`가 있으면 이 모델을 150,000토큰으로 저장한다. 없으면 목록에서 고른다. 목록을 읽지 못해도 `qwen38-27b`를 저장한다. 다른 모델은 `install.cmd <주소> <모델 ID>`처럼 지정한다. Apibond와 모델 파일은 ZIP에 들어 있지 않다. OpenAI Chat Completions만 제공하는 서버에는 Messages 호환 게이트웨이가 필요하다.

## Windows PowerShell

USB 드라이브가 `E:`인 예다. 빈 폴더에 압축을 풀고 설치한다. 설치 명령은 서버의 모델 목록을 한 번 조회한다. 서버가 꺼져 있어도 설치된다.

```powershell
$name = '{{PREFIX}}-windows-x64.zip'
Copy-Item -LiteralPath (Join-Path 'E:\' $name) -Destination $HOME -ErrorAction Stop
Get-FileHash -LiteralPath (Join-Path $HOME $name) -Algorithm SHA256
```

배포 폴더의 `SHA256SUMS`에서 같은 파일명의 해시를 대조한다. 값이 다르면 설치를 중단한다.

```powershell
Expand-Archive -LiteralPath (Join-Path $HOME $name) -DestinationPath "$HOME\Clauding" -ErrorAction Stop
& "$HOME\Clauding\install.cmd" http://192.168.0.6:18180
& "$HOME\Clauding\clauding.cmd" --check
```

코딩할 폴더에서 다음 명령을 실행한다. 처음에는 프로젝트 경로를 확인한 뒤 신뢰 여부를 선택한다.

```powershell
& "$HOME\Clauding\clauding.cmd"
```

## Linux와 macOS

USB 위치와 파일명을 바꿔 실행한다. macOS의 USB 경로는 보통 `/Volumes/USB`이고 Apple Silicon용 파일명은 `{{PREFIX}}-macos-arm64.zip`이다.

```sh
name={{PREFIX}}-linux-x64.zip
cp "/media/$USER/USB/$name" "$HOME/$name"
if command -v sha256sum >/dev/null; then sha256sum "$HOME/$name"; else shasum -a 256 "$HOME/$name"; fi
```

해시를 대조한 뒤 실행한다. `unzip`이 없으면 파일 관리자에서 홈 폴더 아래 `Clauding` 폴더에 압축을 푼다.

```sh
unzip "$HOME/$name" -d "$HOME/Clauding"
sh "$HOME/Clauding/install.sh" http://192.168.0.6:18180
"$HOME/Clauding/clauding" --check
```

코딩할 폴더에서 다음 명령을 실행한다.

```sh
"$HOME/Clauding/clauding"
```

## 기존 설치를 업데이트할 때

새 ZIP의 SHA-256을 이번 배포본의 `SHA256SUMS`와 비교한다. 새 버전은 별도 폴더에 풀고 이전 설치 폴더는 그대로 둔다. 위 설치 예시의 `Clauding` 폴더 이름을 `{{PREFIX}}`로 바꾸면 된다. 업데이트 전에는 진행 중인 작업을 마치고 `.clauding-native` 폴더를 백업한다.

새 폴더에서 설치 명령을 실행하면 기존 API 주소와 모델 설정을 유지한다. 새 실행 파일로 `--check`를 실행해 응답을 확인한 뒤 새 경로를 사용한다. 문제가 생기면 이전 폴더의 실행 파일을 다시 사용한다. 두 버전은 사용자 설정과 대화 기록을 공유한다.

폐쇄망 PC는 업데이트 서버에 접속하지 않는다. 새 버전이 필요할 때 빌드 PC에서 `npm run update`를 실행하고 대상 PC에 맞는 ZIP을 반입한다.

## 설치 확인과 설정 변경

- 로컬 설치가 끝나면 `Installed offline`이 표시된다. `--check`는 임시 폴더에서 도구를 끄고 사내 모델에 `Reply only OK.`를 보낸다. `PASS`와 모델 ID가 나오면 응답까지 확인한 상태다. 사용자 지정 모델 ID에는 `unrecognized_model` 경고가 함께 나올 수 있다.
- 설정 파일은 Windows의 `%USERPROFILE%\.clauding-native\config.json`, Linux와 macOS의 `~/.clauding-native/config.json`이다. 다시 설치해도 기존 값은 유지한다. API 주소는 `baseUrl`, 모델은 `model`, 컨텍스트 길이는 `contextTokens`를 수정한다. Bearer 인증이 필요한 서버에서는 `authToken`을 추가한다. 이 파일은 평문이므로 공유하지 않는다.
- 여러 모델은 같은 형식의 객체를 `models` 배열에 넣는다. 실행할 때 번호로 고르거나 `--select-model 2`를 지정한다. 같은 폴더에 `mcp.json`을 두면 MCP 서버를 함께 불러온다.
- 실행 시 작업 폴더를 첫 번째 인수로 지정할 수도 있다. 일반 Claude Code와 Clauding의 기존 설정이나 시스템 PATH는 변경하지 않는다. 대화 기록과 전용 설정은 `.clauding-native` 아래에 쌓인다. 프로젝트는 현재 OS의 작업 폴더에 저장된다.
- Windows에서 Git Bash가 없으면 PowerShell 도구를 사용한다. Git이나 프로젝트별 빌드 도구와 라이브러리는 개발 환경에 맞춰 따로 준비한다.

## 통신 범위

실행 중에만 Clauding 프로세스가 임의의 로컬 포트를 열고 Qwen용 시스템 지시문 순서를 조정한다. 별도 중계 서비스를 설치할 필요는 없다. 이 경로는 지정 모델의 메시지와 토큰 계산 요청만 사내 API로 보낸다. 루프백, 사설 IPv4, `100.64.0.0/10`, IPv6 ULA 및 이 주소로 해석되는 호스트 이름을 지원한다. 외부 주소와 리디렉션은 거부한다.

이 패키지는 OS 방화벽을 변경하지 않는다. 셸에서 실행한 명령과 개발 도구는 PC의 네트워크 권한을 그대로 사용한다. 사내 API 이외의 모든 통신을 금지하려면 PC나 사내망에서 별도 차단 정책을 적용한다. 프롬프트와 코드가 전달되는 추론 서버의 범위는 Apibond 라우팅 설정도 확인한다.
