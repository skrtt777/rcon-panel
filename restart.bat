@echo off
echo Parando backend na porta 18080...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":18080 " ^| findstr LISTENING') do (
    echo Matando PID %%a...
    taskkill /F /PID %%a 2>nul
)
timeout /t 2 /nobreak > nul
echo.
echo Iniciando backend...
cd /d F:\engenharia_reversa\CRCON\my_rcon_poc
python -m uvicorn api:app --host 0.0.0.0 --port 18080
