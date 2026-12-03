@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js nao encontrado. Instale Node.js 22.13 ou superior. & pause & exit /b 1)
if not exist "node_modules\electron" (
  echo Preparando o aplicativo desktop na primeira execucao...
  call npm install
  if errorlevel 1 (echo Falha ao instalar dependencias. Confira sua internet e tente novamente. & pause & exit /b 1)
)
call npm run desktop
if errorlevel 1 pause
