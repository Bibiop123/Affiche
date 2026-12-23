@echo off
chcp 65001 >nul
title Affiche - installation
cd /d "%~dp0"

echo.
echo === Affiche : installation ===
echo.

if not exist package.json (
  echo [1/3] Creation de la base Expo...
  call npx --yes create-expo-app@latest _base --template blank --yes --no-install
  if errorlevel 1 goto erreur
  rem Copie seulement les fichiers absents : App.js et src restent ceux d'Affiche
  robocopy _base . /E /XC /XN /XO /XD node_modules .git /NFL /NDL /NJH /NJS /NP >nul
  if errorlevel 8 goto erreur
  rmdir /s /q _base
  echo Installation des dependances...
  call npm install
  if errorlevel 1 goto erreur
) else (
  echo [1/3] Base Expo deja en place.
)

echo [2/3] Installation du stockage...
call npx --yes expo install @react-native-async-storage/async-storage
if errorlevel 1 goto erreur

findstr /c:"scraper/node_modules/" .gitignore >nul 2>&1 || (
  echo.>>.gitignore
  echo scraper/node_modules/>>.gitignore
  echo scraper/debug/>>.gitignore
)

echo [3/3] Lancement : scanne le QR code avec Expo Go sur ton telephone.
echo.
call npx expo start
if errorlevel 1 goto erreur
goto fin

:erreur
echo.
echo *** Une erreur est survenue. Copie le message ci-dessus et envoie-le a Claude. ***

:fin
echo.
pause
