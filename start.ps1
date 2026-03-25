$ErrorActionPreference = "Stop"

Set-Location $PSScriptRoot

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Arquivo .env criado a partir de .env.example. Edite as credenciais antes de usar em produção."
}

python -m pip install -r .\requirements.txt
python -m uvicorn api:app --host 0.0.0.0 --port 8080
