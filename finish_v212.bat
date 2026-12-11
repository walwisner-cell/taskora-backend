@echo off
setlocal EnableExtensions EnableDelayedExpansion
set "REPO=%USERPROFILE%\Documents\trothen-backend"
set "ZIP=%~dp0trothen_v212.zip"
set "TMPD=%TEMP%\trothen_v212"
echo.
echo === Trothen v212 (includes v209, v210 and v211): ads with a picture or a short video, and its Admin help video ===
if not exist "%ZIP%" ( echo STOP: trothen_v212.zip is not next to this file. & goto :fail )
if not exist "%REPO%\.git" ( echo STOP: the folder %REPO% is not the repo. & goto :fail )
cd /d "%REPO%"
git cat-file -e 3b91a00 2>nul || ( echo STOP: your folder does not have v197 yet. Run: git pull & goto :fail )
git cat-file -e HEAD:CHANGES_v208.md 2>nul || ( echo STOP: v208 is not in your folder yet. Run finish_v208.bat first, then this one. & goto :fail )
git fetch -q origin || ( echo STOP: could not reach GitHub. & goto :fail )
for /f %%h in ('git rev-parse HEAD') do set "LOCAL=%%h"
for /f %%h in ('git rev-parse origin/main') do set "REMOTE=%%h"
if not "!LOCAL!"=="!REMOTE!" ( echo STOP: your folder and GitHub are different. Send me: git log --oneline -3 origin/main HEAD & goto :fail )
if exist "%TMPD%" rmdir /s /q "%TMPD%"
mkdir "%TMPD%"
tar -xf "%ZIP%" -C "%TMPD%" || ( echo STOP: could not unpack the zip. & goto :fail )
echo Copying 29 files...
xcopy "%TMPD%\files\*" "%REPO%\" /E /Y /Q >nul || ( echo STOP: copying failed. & goto :fail )
set /a OK=0, BAD=0
for /f "usebackq tokens=1,*" %%a in ("%TMPD%\manifest.txt") do (
  set "SZ=missing"
  if exist "%REPO%\%%b" for %%F in ("%REPO%\%%b") do set "SZ=%%~zF"
  if "!SZ!"=="%%a" ( set /a OK+=1 ) else ( set /a BAD+=1 & echo   WRONG SIZE: %%b  expected %%a got !SZ! )
)
echo Byte check: !OK! correct, !BAD! wrong (expected 29 correct).
if not "!BAD!"=="0" goto :fail
if not "!OK!"=="29" goto :fail
git add --pathspec-from-file="%TMPD%\add.nul" --pathspec-file-nul || goto :fail
set /a ADDN=0, DELN=0
for /f %%l in ('git diff --cached --name-only --diff-filter^=AM') do set /a ADDN+=1
for /f "delims=" %%l in ('git diff --cached --name-only --diff-filter^=D') do set /a DELN+=1
echo Files new or changed: !ADDN!   Files taken off GitHub: !DELN!
if "!ADDN!"=="0" ( echo STOP: nothing to send. & goto :fail )
git commit -q -m "v212 (with v209 to v211): ads with a picture or a short video on the home page and in the Market, admin upload with checks, New ad, reports, System Check line, Advertising help video and Manual; v211: System check finds errors and gaps; v210: visitors; v209: account emails" || goto :fail
git push origin HEAD:main || ( echo STOP: push failed. Your commit is saved on this computer. & goto :fail )
echo.
git log --oneline -1
echo DONE. Render will deploy it in a few minutes.
rmdir /s /q "%TMPD%" 2>nul
pause
exit /b 0
:fail
echo.
echo NOT finished. Nothing was pushed. Send me the lines above.
pause
exit /b 1
