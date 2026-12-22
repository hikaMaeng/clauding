@echo off
setlocal
where code.cmd >nul 2>&1
if errorlevel 1 (echo Install VS Code and add code.cmd to PATH. & exit /b 1)
"%~dp0node.exe" "%~dp0setup.mjs" prepare "%~1" "%~2"
if errorlevel 1 exit /b 1
call code.cmd --do-not-include-pack-dependencies --do-not-sync --user-data-dir "%USERPROFILE%\.onprem-code\data" --extensions-dir "%USERPROFILE%\.onprem-code\extensions" --install-extension "%~dp0claude.vsix" --install-extension "%~dp0codex.vsix"
if errorlevel 1 exit /b 1
"%~dp0node.exe" "%~dp0setup.mjs" check
