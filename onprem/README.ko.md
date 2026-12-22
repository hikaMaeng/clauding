# Clauding 온프레미스 배포

인터넷에 연결된 빌드 PC에서 필요할 때만 패키지를 갱신한다. 폐쇄망 PC에는 운영체제와 CPU에 맞는 ZIP 한 개를 반입한다. Node.js와 Claude Code는 ZIP에 들어 있다.

## Claude Code 업데이트

빌드 PC에 Python 3.11 이상과 npm을 준비한다. 저장소 루트 또는 `onprem`에서 다음 명령을 실행한다.

```sh
npm run update
```

명령은 [Claude Code 공식 npm 패키지](https://registry.npmjs.org/@anthropic-ai/claude-code/latest)의 `latest` 버전을 한 번 조회한다. 이미 같은 버전으로 빌드했고 입력 파일과 배포본의 해시가 일치하면 다시 만들지 않는다. 버전과 갱신 필요 여부만 확인할 때는 `npm run update:check`를 쓴다.

기본 시험 주소는 `http://127.0.0.1:18180`이다. 사내 Apibond가 다른 장비에 있으면 다음처럼 지정한다. 이 주소는 빌드 검증에만 쓰인다.

```sh
npm run update -- --api http://192.168.0.6:18180
```

시험 모델은 `--model`로 바꾼다. 기본값은 `qwen38-27b`다.

1. 빌드 도구가 여섯 플랫폼의 Claude Code 버전과 npm SHA-512를 확인하고 Node.js 원본의 SHA-256을 대조한다. 다운로드한 파일은 `dist/runtime-cache`에 보관한다.
2. 임시 폴더에서 ZIP을 만들고 압축 무결성과 실행 파일의 CPU 형식을 검사한다. 빌드 PC와 같은 플랫폼의 ZIP을 풀어 실행 파일 버전과 중계기 동작을 검사한다.
3. 임시 사용자 설정으로 Apibond의 `qwen38-27b`에 연결한다. 응답을 받고 모델이 `result.txt`에 `16`을 쓰는지 확인한다. 시험용 서버는 인증 없이 Messages API를 받아야 한다.
4. 모든 검사를 통과하면 새 배포 폴더를 만들고 [current.json](dist/native/current.json)을 교체한다. 실패하면 이전 배포본을 유지한다. 네트워크나 서버 문제를 해결한 뒤 같은 명령을 다시 실행한다.

## 폐쇄망 반입과 복구

마지막에 출력된 `Verified ZIPs` 또는 `Already current` 경로가 배포 폴더다. [dist/native](dist/native)의 `current.json`에서 `folder`로도 찾을 수 있다. ZIP 이름에는 Clauding 버전과 Claude Code 버전이 모두 들어간다. `manifest.json`의 `smokeTest`에는 실제 실행한 플랫폼이 기록된다.

반입한 ZIP의 SHA-256을 해당 배포 폴더의 `SHA256SUMS`와 대조한다. 설치와 업데이트 명령은 각 ZIP에 포함된 `README.ko.md`에 있다. 새 폴더에서 설치하면 기존 `.clauding-native` 설정을 재사용한다. 문제가 생기면 이전 설치 폴더에서 다시 실행한다. 빌드 명령은 현재 PC의 설치본과 사용자 설정을 교체하지 않는다.

예약 작업과 폐쇄망 PC의 자동 업데이트는 사용하지 않는다. Node.js 버전은 `native/fetch.py`에 고정한다. 같은 버전으로 새 배포본이 필요할 때는 `npm run update -- --rebuild`를 실행한다.

## VS Code 확장 패키지

Windows x64 빌드 PC에서 Clauding과 Codexing 저장소를 같은 부모 폴더에 둔다. Python 3.11 이상, curl.exe와 .NET Framework 4의 C# 컴파일러가 필요하다. Clauding 저장소 루트에서 다음 명령을 실행한다.

```powershell
python -B onprem/vscode/build.py
```

빌드 도구는 공식 VSIX와 Node.js의 SHA-256을 대조하고 Windows x64와 Linux x64용 ZIP을 각각 만든다. 결과는 이 문서 옆의 `dist/vscode` 아래에 저장한다. [설치 안내](vscode/README.ko.md)에 따라 대상 PC에 설치된 VS Code를 사용한다. 편집기 본체는 ZIP에서 제외한다. ZIP 안의 `versions.json`에는 두 저장소의 커밋, 미커밋 변경 여부와 복사한 파일의 SHA-256이 남는다. 배포용은 두 저장소를 모두 커밋한 뒤 빌드한다.

터미널용 `npm run update`는 확장 버전을 바꾸지 않는다. 확장을 갱신할 때는 `vscode/build.py`에서 버전과 해시를 함께 변경한다. 새 ZIP으로 두 확장의 대화와 파일 편집을 확인한 뒤 반입한다.

## 격리 시험

Docker 구성은 [격리 시험](DOCKER-TEST.ko.md)에 사용한다. 네이티브 ZIP을 검사할 때는 작업 컨테이너만 먼저 시작하고 Linux ZIP을 복사해 압축을 푼다. `sh install.sh http://127.0.0.1:18180`을 실행한 뒤 중계기를 시작하고 `./clauding --check`로 연결을 확인한다. 시험용 Docker 이미지는 네이티브 배포 파일에 포함하지 않는다.
