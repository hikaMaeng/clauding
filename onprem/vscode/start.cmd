@echo off
setlocal
set "CODEX_HOME=%USERPROFILE%\.onprem-code\codex"
set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.onprem-code\claude"
set "project=%~1"
if not defined project set "project=%CD%"
call code.cmd --user-data-dir "%USERPROFILE%\.onprem-code\data" --extensions-dir "%USERPROFILE%\.onprem-code\extensions" --new-window "%project%"
