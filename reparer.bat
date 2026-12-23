@echo off
chcp 65001 >nul
title Affiche - reparation
cd /d "%~dp0"

echo.
echo === Affiche : reinstallation propre des dependances ===
echo (2 a 5 minutes, ne ferme pas la fenetre)
echo.

if exist android (
  echo Suppression de l'ancien dossier android...
  rmdir /s /q android
)
if exist node_modules (
  echo Suppression de node_modules...
  rmdir /s /q node_modules
)
if exist package-lock.json del /q package-lock.json

echo Installation des dependances...
call npm install
if errorlevel 1 goto erreur

echo Alignement des versions Expo...
call npx --yes expo install --fix
if errorlevel 1 goto erreur

echo.
echo Reparation terminee. Tu peux relancer compiler-apk.bat.
goto fin

:erreur
echo.
echo *** La reparation a echoue. Copie le message ci-dessus et envoie-le a Claude. ***

:fin
echo.
pause
