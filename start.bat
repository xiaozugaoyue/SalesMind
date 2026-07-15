@echo off
chcp 65001 >nul 2>&1
cd /d "C:\Users\Administrator\SalesMind"

echo Starting SalesMind...
start "Backend" /MIN cmd /c "cd /d C:\Users\Administrator\SalesMind && set PYTHONIOENCODING=utf-8 && C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe -m backend.main"
timeout /t 3 /nobreak >nul
start "Frontend" /MIN cmd /c "cd /d C:\Users\Administrator\SalesMind && C:\Program Files\nodejs\npx.cmd vite --config vite.renderer.config.ts --port 5173"
timeout /t 3 /nobreak >nul

:: Try Chrome app mode first, then Edge, then default browser
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=http://localhost:5173 --window-size=1280,800
) else if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:5173 --window-size=1280,800
) else (
  start "" http://localhost:5173
)
