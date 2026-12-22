# Docker 격리 시험 환경

이 문서는 시험용 Docker 환경을 재현할 때 쓴다. 사용자 PC에는 [네이티브 ZIP](native/README.ko.md)을 설치한다.

대상 PC에 `clauding-onprem-0.6.0-linux-amd64.zip` 한 개를 복사한다. 압축을 풀고 Windows에서는 `install.ps1`, Linux와 macOS에서는 `install.sh`를 실행한다. 설치가 끝나면 호스트 터미널에서 다음 명령으로 바로 코딩을 시작한다.

```sh
docker exec -it clauding clauding
```

**Docker Desktop에서는 Containers → clauding-onprem → clauding → Exec**을 열고 `clauding`을 입력한다. 옆에 있는 `clauding-apibond`는 요청을 중계하는 컨테이너다. 여기서 실행하면 `clauding: not found`가 나온다.

## 설치 전에 확인할 사항

- 대상 PC에 Docker와 `docker compose`가 설치돼 있어야 한다. Linux 컨테이너를 실행할 수 있는 로컬 Docker 엔진을 선택한다. 설치 스크립트는 `docker compose cp`, `up --wait`, `--pull never`를 사용한다.
- 같은 PC에서 Apibond가 TCP 18180 포트로 인증 없이 `qwen38-27b`의 Messages API 요청을 받아야 한다. 모델과 추론 서버는 Apibond 쪽에서 준비한다. 다른 PC에 있는 Apibond 주소를 입력하는 기능은 이 패키지에 없다.
- ZIP에는 Docker 이미지 두 개와 Clauding, Claude Code 2.1.334가 들어 있다. 호스트에 Node.js나 Python을 설치할 필요가 없다. Docker, Apibond, 모델 가중치는 포함하지 않는다.
- ZIP은 약 608 MiB, 압축을 푼 폴더는 약 1.26 GiB다. Docker 이미지와 볼륨에도 별도 공간이 필요하다. 작업 파일을 제외하고 5 GiB 이상 비워 두기를 권한다.

```sh
docker info --format '{{.OSType}}/{{.Architecture}}'
docker compose version
```

첫 줄이 `linux/x86_64` 또는 `linux/amd64`이면 이미지와 CPU가 맞는다. `windows/...`가 나오면 Docker Desktop에서 Linux 컨테이너로 전환한다.

## 운영체제별 설치 가능 여부

모든 환경에서 같은 Linux x86-64 컨테이너를 실행한다. Windows용 EXE나 macOS용 앱을 직접 설치하는 패키지는 제공하지 않는다.

| 대상 PC | 설치 방법 | 확인 범위 |
|---|---|---|
| Windows 10·11 x64 | Docker Desktop의 Linux 컨테이너와 PowerShell | 이 PC에서 설치와 모델 호출 확인. Docker Desktop이 지원하는 Windows 빌드 필요 |
| Linux x86-64 | Docker Engine과 Compose 플러그인 또는 Docker Desktop, `sh install.sh` | 셸 스크립트는 Windows Git Bash에서 검증. 독립 Linux 호스트는 미시험 |
| Intel Mac | Docker Desktop, `sh install.sh` | 이미지와 CPU가 일치. macOS 실기기 미시험 |
| Apple Silicon Mac | Docker Desktop에서 `linux/amd64` 에뮬레이션 필요 | 조건부. Claude Code 실행과 성능은 미확인 |
| Linux ARM64·Windows ARM64 | Linux AMD64 에뮬레이션이 가능한 Docker 환경 필요 | ARM64 전용 바이너리 미포함. 미시험 |
| Windows Server·Windows 컨테이너 전용 환경 | x86-64 Linux 가상 머신에 Docker와 Apibond를 준비한 뒤 Linux 절차 사용 | Windows 컨테이너에서 직접 실행 불가 |

Linux Engine에서는 중계기가 `host-gateway`로 호스트에 연결한다. Apibond가 호스트의 `127.0.0.1`에서만 수신하면 이 경로로 연결할 수 없다. Docker 브리지에서 접근 가능한 수신 주소와 방화벽 정책을 확인한다. 인증 없는 18180 포트를 외부에 공개하지 않는다.

## ZIP 복사와 설치

반입이 허용된 USB나 사내 파일 전송 경로를 사용한다. 복사할 파일은 바깥쪽 ZIP이다. 안에 있는 `clauding-linux-x64.zip`은 설치 스크립트가 컨테이너로 복사하므로 따로 풀지 않는다. 복사 전후의 SHA-256 값은 배포 폴더의 `.zip.sha256` 파일과 비교한다. 값이 다르면 설치를 중단한다.

### Windows PowerShell

예시는 USB가 `E:\`이고 설치 폴더가 사용자 홈 아래 `Clauding`일 때다. 드라이브 문자와 원본 경로는 실제 위치에 맞춘다. 새 폴더를 사용한다.

```powershell
$name = 'clauding-onprem-0.6.0-linux-amd64.zip'
$dest = Join-Path $HOME 'Clauding'
New-Item -ItemType Directory -Path $dest -ErrorAction Stop
Copy-Item -LiteralPath (Join-Path 'E:\' $name) -Destination $dest -ErrorAction Stop
Set-Location -LiteralPath $dest -ErrorAction Stop
Get-FileHash -LiteralPath $name -Algorithm SHA256
```

해시를 대조한 뒤 같은 창에서 실행한다.

```powershell
Expand-Archive -LiteralPath $name -DestinationPath .\kit -ErrorAction Stop
Set-Location -LiteralPath .\kit -ErrorAction Stop
.\install.ps1
```

### Linux와 macOS 터미널

Linux의 USB 경로 예시는 `/media/$USER/USB`다. macOS에서는 첫 줄을 `src="/Volumes/USB"`로 바꾼다. USB 이름이 다르면 실제 이름을 쓴다.

```sh
src="/media/$USER/USB"
name=clauding-onprem-0.6.0-linux-amd64.zip
mkdir "$HOME/Clauding" && cd "$HOME/Clauding" &&
  cp "$src/$name" . &&
  if command -v sha256sum >/dev/null; then sha256sum "$name"; else shasum -a 256 "$name"; fi
```

해시를 대조한 뒤 실행한다. 압축 해제 도구 `unzip`이 없으면 파일 관리자에서 `kit` 폴더에 압축을 풀고 그 안에서 `sh install.sh`를 실행한다.

```sh
unzip "$name" -d kit && cd kit && sh install.sh
```

## 정상 설치 확인

설치 스크립트는 `SHA256SUMS`로 내부 파일을 검사하고 `images.tar`에서 이미지를 불러온다. 네트워크가 꺼진 작업 컨테이너에 설치용 ZIP을 복사한 뒤 오프라인으로 설치한다. 마지막에 중계기를 시작하고 임시 폴더에서 도구를 끈 채 `Reply only OK.`를 보낸다. 성공하면 다음 세 줄이 나온다.

```text
PASS: loopback only, local gateway, qwen38-27b
PASS: relay rejects other routes and models
PASS: clauding -> Apibond -> qwen38-27b
```

Claude Code가 사용자 지정 모델 ID에 `unrecognized_model` 경고를 표시할 수 있다. 마지막 PASS가 나오면 모델 응답까지 확인한 상태다. 이미 설치한 프로젝트에서 다시 검사하려면 압축을 푼 `kit` 폴더에서 아래 명령을 쓴다.

Windows PowerShell

```powershell
Get-Content .\verify.py -Raw -Encoding UTF8 | docker compose exec -T workspace python3 -
```

Linux와 macOS

```sh
docker compose exec -T workspace python3 - < verify.py
```

## 개발과 백업

셸을 먼저 열려면 호스트에서 `docker exec -it clauding bash`를 실행한다. 작업 위치는 `/workspace`다. 아래 명령은 컨테이너 안에서 실행한다.

```sh
mkdir -p my-project
cd my-project
clauding
```

첫 실행 때 프로젝트 경로와 내용을 확인하고 신뢰 여부를 선택한다. 예를 들어 “check.js에 3, 5, 8의 합을 구하는 코드를 작성하고 Node.js로 실행해 줘”라고 요청한다. 실행 결과는 `16`이다.

작업 파일은 `clauding-onprem_projects`, 설정과 대화 기록은 `clauding-onprem_home` 볼륨에 남는다. 설치 ZIP에 작업 파일은 들어가지 않는다. 백업할 때는 호스트에서 새 폴더로 복사한다.

```sh
docker cp clauding:/workspace/. ./workspace-export
```

중지할 때는 `kit` 폴더에서 `docker compose stop`, 다시 사용할 때는 `docker compose start`를 실행한다. 볼륨을 삭제하면 작업 파일과 대화 기록도 사라진다.

## 연결 범위와 문제 해결

작업 컨테이너의 네트워크 모드는 `none`이다. `127.0.0.1:18180`에서 받은 요청은 공유 Unix 소켓으로 중계기에 전달된다. 중계기만 Docker 브리지에 연결된다. 중계기는 `qwen38-27b`의 `POST /v1/messages`와 `POST /v1/messages/count_tokens`만 `host.docker.internal:18180`으로 보낸다. Qwen이 처리할 수 있도록 대화 중간의 시스템 지시문을 맨 앞으로 모은다. 컨텍스트 설정은 150,000토큰이다.

프롬프트와 코드 일부가 Apibond와 그 백엔드에 전달될 수 있다. 폐쇄망 운영 전에는 Apibond의 모델 라우팅도 확인한다. 작업 컨테이너에서 인터넷으로 의존성을 내려받을 수 없으므로 필요한 패키지는 미리 준비한다.

| 증상 | 확인할 내용 |
|---|---|
| `clauding: not found` | Exec 탭 위쪽 이름이 `clauding`인지 확인한다. `clauding-apibond`에서는 코딩 명령을 실행할 수 없다. |
| `This project already exists` | 설치 스크립트는 기존 프로젝트를 덮어쓰지 않는다. `docker compose ps -a`로 상태를 보고, 설치가 끝난 프로젝트라면 `docker compose start`로 다시 시작한다. |
| 마지막 PASS가 없음 | `docker logs --tail 20 clauding-apibond`로 상태 코드를 확인한다. 18180 포트, 모델 ID, 인증 설정을 점검하고 위 검사 명령을 다시 실행한다. |
| `exec format error` | 호스트 CPU와 Docker의 AMD64 에뮬레이션 지원 여부를 확인한다. |

운영체제와 네트워크 설정은 Docker 공식 문서의 [Windows 설치 조건](https://docs.docker.com/desktop/setup/install/windows-install/), [Compose 설치](https://docs.docker.com/compose/install/), [Apple Silicon 설정](https://docs.docker.com/desktop/settings-and-maintenance/settings/), [CPU 아키텍처와 에뮬레이션](https://docs.docker.com/build/building/multi-platform/), [host-gateway](https://docs.docker.com/reference/cli/dockerd/#configure-host-gateway-ip), [none 네트워크](https://docs.docker.com/engine/network/drivers/none/)를 참고한다.
