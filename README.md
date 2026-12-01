# CivicPulse — VS Code Starter

CivicPulse is a starter workspace for a civic complaint management and analytics project.

## Included
- React + TypeScript + Vite frontend starter
- FastAPI backend starter
- PostgreSQL Docker Compose configuration
- SQLite fallback configuration
- Initial folder structure for future phases

> This ZIP is a Phase 1 starter scaffold. Complaint workflows, authentication, ETL, analytics and admin dashboards are not implemented yet.

## Requirements
- Python 3.11 or 3.12
- Node.js 20+
- Git
- Docker Desktop (optional, for PostgreSQL)

## 1. Open in VS Code
1. Extract the ZIP.
2. Open the extracted `CivicPulse_VSCode_Starter` folder in VS Code.
3. Open Terminal → New Terminal.

## 2. Configure environment
Windows PowerShell:
```powershell
Copy-Item .env.example .env
```
Edit `.env` and set a strong `SECRET_KEY` before using the application beyond local development.

## 3. Start PostgreSQL (optional)
```powershell
docker compose up -d
```
If you don't use Docker/PostgreSQL, edit `.env` and uncomment the SQLite `DATABASE_URL` line, commenting out the PostgreSQL line.

## 4. Run backend (Windows PowerShell)
```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn app.main:app --reload
```
Backend health endpoint: http://127.0.0.1:8000/  
API docs: http://127.0.0.1:8000/docs

## 5. Run frontend
Open a second VS Code terminal:
```powershell
cd frontend
npm install
npm run dev
```
Open the URL shown by Vite (usually http://localhost:5173).

## Troubleshooting
- If PowerShell blocks activation, run this for the current terminal only:
  `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`
  Then activate the environment again.
- If PostgreSQL is not running, use SQLite in `.env`.
- If port 5432 is already in use, change the host port in `docker-compose.yml`.
