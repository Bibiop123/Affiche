@echo off
chcp 65001 >nul
title Affiche - compilation APK
cd /d "%~dp0"

echo.
echo === Affiche : compilation de l'APK ===
echo.

if not exist node_modules (
  echo Installation des dependances...
  call npm install
  if errorlevel 1 goto erreur
)

if not exist android (
  echo Generation du projet Android...
  call npx --yes expo prebuild --platform android
  if errorlevel 1 goto erreur
)

echo Compilation en release (quelques minutes)...
cd android
call gradlew.bat assembleRelease
if errorlevel 1 goto erreur
cd ..

echo.
echo APK pret ! Pense a faire une nouvelle release sur GitHub (nouveau tag + .apk) pour le Nexus.
explorer "%~dp0android\app\build\outputs\apk\release"
goto fin

:erreur
echo.
echo *** La compilation a echoue. Copie le message ci-dessus et envoie-le a Claude. ***

:fin
echo.
pause
