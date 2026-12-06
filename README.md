# AI CompHub

AI CompHub is an HR compensation intelligence platform combining a React/Vite dashboard, a slim FastAPI HR backend (PostgreSQL/SQLite async persistence, JWT/RBAC, payroll workflows), and a **dedicated ML microservice (`ml_service/`)** running the 19-feature salary prediction pipeline from the `ML` branch.

---

## 🏗️ Architecture

```text
Frontend (React/Vite) ──► Backend API (FastAPI :8000) ──► ML Service (FastAPI :8002)
                              │                                │
                              ├── PostgreSQL / SQLite          └── best_salary_model.pkl
                              └── Redis / Celery                   (19 features + SHAP)
```

- `backend/` stays lightweight (no CatBoost/XGBoost/SHAP in the backend image) and talks to `ml_service` over HTTP (`ML_SERVICE_URL`).
- `ml_service/` holds the exact ML pipeline (`preprocessing.py`, `run_pipeline.py`, `benchmark_salary_models.py`, `predict_salary.py`, `explainability.py`) plus `api_server.py`.
- No dataset or trained model is committed to Git. The app starts cleanly before training and activates AI predictions + SHAP as soon as you provide `Salary_Data.csv` and run `run_pipeline.py`.

---

## 🚀 Quick Start with Docker

1. Merge/copy `docker-compose.example.yml` into your server's `docker-compose.yml` (ensuring `ml_service` is included and `backend` has `ML_SERVICE_URL=http://ml_service:8002`).
2. Build and start all services:
   ```bash
   docker compose up -d --build
   ```
3. **Once you have your real 19-column `Salary_Data.csv`**, place it at `ml_service/archive/Salary_Data.csv` and train directly inside the `ml_service` container:
   ```bash
   docker compose exec ml_service python run_pipeline.py
   ```
4. Reload the newly trained model (either click **Nạp lại mô hình (Reload)** in the HR dashboard or run):
   ```bash
   docker compose restart ml_service
   ```

### Access URLs
- **Web Dashboard (Frontend)**: `http://localhost:3000`
- **Backend Health Check**: `http://localhost:3000/api/v1/health` *(Swagger/OpenAPI docs are disabled)*

---

## 💻 Local Development Setup (Without Docker)

### 1. ML Microservice (`ml_service/`, port 8002)
```bash
cd ml_service
python -m pip install -r requirements.txt
uvicorn api_server:app --reload --port 8002
```
*(When you have `ml_service/archive/Salary_Data.csv`, run `python run_pipeline.py` inside `ml_service/` and call `POST http://127.0.0.1:8002/reload`.)*

### 2. Backend API (`backend/`, port 8001)
```bash
python -m pip install -r backend/requirements.txt
python -m uvicorn app.main:app --reload --app-dir backend --port 8001
```
Default `ML_SERVICE_URL` is `http://localhost:8002`. Local development uses SQLite at `backend/data/comp_hub.db`.

### 3. Frontend (`frontend/`, port 5173)
```bash
cd frontend
npm install
npm run dev
```

---

## 🔑 Demo Logins

| Role | Username | Password | Key Permissions |
| :--- | :--- | :--- | :--- |
| **HR / Admin** | `hr` | `AdminDemo123!` | Payroll approval, proposals, contracts, ML model status & reload |
| **Manager** | `manager` | `ManagerDemo123!` | Team attendance, leave requests, team overview |
| **Employee** | `employee` | `EmployeeDemo123!` | Personal payslips, attendance, 19-feature AI salary prediction + SHAP |

> Change demo passwords and `JWT_SECRET` in `.env` before exposing to production.

---

## 📚 Documentation
- [Backend Architecture & API Docs](backend/README.md)
- [ML Microservice Pipeline & Training Guide](ml_service/README.md)
