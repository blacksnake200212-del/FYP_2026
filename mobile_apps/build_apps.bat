@echo off
REM ==============================================================
REM  SDAS - build both Android apps (APK) with Expo EAS
REM  Double-click this file. It needs internet and your Expo login.
REM ==============================================================
setlocal
cd /d "%~dp0"

echo.
echo === 1/5  Checking Node.js ===
where node >nul 2>nul || (echo Node.js is not installed. Install it from https://nodejs.org and run this again. & pause & exit /b 1)
node -v

echo.
echo === 2/5  Checking your Expo login (account: vibe_code) ===
call npx --yes eas-cli@latest whoami || call npx --yes eas-cli@latest login
if errorlevel 1 (echo Expo login failed. & pause & exit /b 1)

echo.
echo === 3/5  Public app: installing packages (GPS, camera, safe screen edges) ===
cd /d "%~dp0public_app"
call npm install || (echo npm install failed in public_app & pause & exit /b 1)
call npx expo install expo-location expo-image-picker react-native-safe-area-context || (echo Could not add the public app packages & pause & exit /b 1)

echo.
echo === 4/5  Operator app: installing packages ===
cd /d "%~dp0operator_app"
call npm install || (echo npm install failed in operator_app & pause & exit /b 1)
call npx expo install react-native-safe-area-context || (echo Could not add react-native-safe-area-context & pause & exit /b 1)

echo.
echo === 5/5  Starting the cloud builds (APK, profile "preview") ===
echo If asked to create an Android keystore, answer Y.
cd /d "%~dp0public_app"
call npx eas-cli@latest build -p android --profile preview --no-wait || (echo Public app build could not start & pause & exit /b 1)
cd /d "%~dp0operator_app"
call npx eas-cli@latest build -p android --profile preview --no-wait || (echo Operator app build could not start & pause & exit /b 1)

echo.
echo ==============================================================
echo  Both builds are queued on Expo (about 10-20 minutes each).
echo  Open https://expo.dev  ^>  Projects  ^>  sdas-public-portal / sdas-operator-console
echo  ^>  Builds, and download the .apk when it says "Finished".
echo ==============================================================
pause
