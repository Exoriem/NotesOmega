@echo off
rem Buduje dist\NotesOmega.exe (wymaga Node.js i .NET SDK)
cd /d "%~dp0web" || exit /b 1
if not exist node_modules call npm ci || exit /b 1
call npm run build || exit /b 1
cd /d "%~dp0app" || exit /b 1
dotnet build -c Release --nologo -v q || exit /b 1
if not exist "%~dp0dist" mkdir "%~dp0dist"
copy /y "bin\Release\net48\NotesOmega.exe" "%~dp0dist\NotesOmega.exe" >nul || exit /b 1
echo Gotowe: dist\NotesOmega.exe
