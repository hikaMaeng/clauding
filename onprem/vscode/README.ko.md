# 사내 Apibond로 VS Code에서 코딩하기

이 ZIP에는 Claude Code와 Codex의 공식 VSIX, 두 확장을 사내 API에 연결하는 실행 파일, Node.js가 들어 있다. VS Code 데스크톱과 사내 Apibond 서버는 별도로 준비한다. 모델은 서버에서 실행한다.

## 준비

- Windows x64는 `vscode-onprem-windows-x64.zip`, Linux x86-64는 `vscode-onprem-linux-x64.zip`을 쓴다. Linux는 glibc 환경이 필요하다.
- 시험 버전은 Microsoft VS Code 1.151.0, Claude Code 확장 2.1.346, Codex 확장 26.1212.42035다. 각 확장에 포함된 실행 파일을 사용한다. 두 확장의 버전은 터미널용 ZIP과 별개다.
- 일반 설치판 VS Code의 `code --version`이 동작하는지 확인한다. 포터블 모드에서는 VS Code가 이 패키지의 전용 프로필 경로를 무시하므로 사용하지 않는다. 첫 설치는 VS Code 밖의 터미널에서 실행한다.
- 서버에 `qwen38-27b`가 있으면 이 모델을 150,000토큰으로 저장한다. 다른 모델은 설치 명령의 주소 뒤에 모델 ID를 적는다. 사내 서버에서 해당 모델의 Messages API와 Responses API, 스트리밍과 도구 호출을 허용한다. 별도 서버를 쓰면 사내 인증 정책부터 확인한다.
- 사내 반입 절차에 따라 ZIP 한 개를 복사한다. 아래 해시와 배포 폴더의 `SHA256SUMS`를 대조한다. 다르면 설치하지 않는다.

## Windows PowerShell

USB가 E 드라이브인 예다.

```powershell
$zip = "$HOME\vscode-onprem-windows-x64.zip"
Copy-Item -LiteralPath E:\vscode-onprem-windows-x64.zip -Destination $zip -ErrorAction Stop
Get-FileHash -LiteralPath $zip -Algorithm SHA256
```

해시가 일치하면 새 폴더에 푼다. 아래 API 주소는 같은 PC에 Apibond가 있는 경우다. 다른 서버를 쓸 때는 설치 명령에 해당 서버의 주소를 넣는다.

```powershell
Expand-Archive -LiteralPath $zip -DestinationPath "$HOME\OnpremCode" -ErrorAction Stop
& "$HOME\OnpremCode\install.cmd" http://127.0.0.1:18180
```

설치가 끝나면 코딩할 폴더에서 실행한다.

```powershell
& "$HOME\OnpremCode\start.cmd" "$PWD"
```

## Linux

```sh
cp "/media/$USER/USB/vscode-onprem-linux-x64.zip" "$HOME/"
sha256sum "$HOME/vscode-onprem-linux-x64.zip"
```

해시가 일치하면 새 폴더에 푼다. 예시 주소는 같은 PC에서 Apibond를 실행할 때 사용한다.

```sh
unzip "$HOME/vscode-onprem-linux-x64.zip" -d "$HOME/OnpremCode"
sh "$HOME/OnpremCode/install.sh" http://127.0.0.1:18180
```

설치가 끝나면 코딩할 폴더에서 실행한다.

```sh
"$HOME/OnpremCode/start.sh" "$PWD"
```

## 첫 요청

1. 처음에는 빈 작업 폴더를 준비한다. VS Code 시작 화면에서 계정 없이 계속하고 폴더의 신뢰 여부를 확인한다.
2. Ctrl+Shift+P에서 `Claude Code: Open in New Tab`을 선택한다. Claude Code가 별도 창에서 작업 폴더를 신뢰할지 묻는다. 해당 폴더를 확인하고 응답한다.
3. “claude-local.js에 console.log(30+12); 한 줄을 작성해 줘”라고 요청한다. 변경할 경로와 내용을 확인한 뒤 이번 변경만 승인한다.
4. Ctrl+Shift+P에서 `Open Codex Sidebar`를 선택한다. “codex-local.js에 console.log(60+3); 한 줄을 작성해 줘”라고 요청한다. 파일 변경 내역을 확인하고 이번 변경만 승인한다.
5. 두 파일을 확인한다. 예시의 실행 결과는 각각 42와 63이다. 일반 Chat 탭에서 보이는 Copilot 로그인 안내는 두 확장과 별개다.

## 설정과 복구

설치 폴더를 유지한다. 시작 스크립트는 홈 폴더의 `.onprem-code` 아래에 VS Code 사용자 데이터와 확장, Claude와 Codex 설정을 따로 둔다. 일반 VS Code를 시작하면 기존 프로필을 사용한다. 확장 버전을 바꿀 때는 전용 창을 닫고 이 폴더를 백업한다. 새 ZIP을 별도 폴더에 풀고 설치 명령을 다시 실행한다. 이전 버전으로 돌아가려면 백업한 프로필과 이전 설치 폴더를 함께 사용한다.

API 주소와 모델은 `.onprem-code/api.json`의 `baseUrl`과 `model`에 저장한다. `contextTokens`가 없으면 Codex는 32,768토큰으로 계산하므로 서버 설정에 맞춰 적는다. 401이 나오면 사내 관리자에게 접속 권한과 인증 방식을 확인한다. Bearer 방식이면 JSON 객체에 `"authToken": "발급받은 키"` 항목을 추가한다. 이 파일에는 키가 평문으로 남으므로 접근 권한을 제한하고 공유하지 않는다. 주소나 키를 변경하면 전용 창을 모두 닫고 시작 스크립트로 다시 연다.

VS Code 설정과 확장 설정만으로 PC의 외부 통신을 차단할 수는 없다. 확장 검색, 계정 조회, 플러그인 동기화가 외부 접속을 시도할 수 있다. 폐쇄망에서는 로컬 루프백과 승인한 사내 API만 허용하고 그 밖의 외부 통신은 네트워크 정책으로 차단한다. 전체 통신 경로를 확인하려면 Apibond의 업스트림도 점검한다. Docker에서 샌드박스 생성이 제한되면 Codex가 편집 승인을 요청한다. 권한을 일괄 허용하지 말고 각 변경을 검토한다.
