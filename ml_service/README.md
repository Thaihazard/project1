# AI CompHub ML Microservice (`ml_service`)

Dedicated inference and training microservice built directly from the `ML` branch (19-feature salary regression pipeline with `SalaryFeatureSchema`, `SalaryCleaner`, `TransformedTargetRegressor(log1p)`, 4-model CV bake-off `Ridge / RandomForest / XGBoost / CatBoost`, and grouped SHAP explanations).

No dataset or pre-trained model artifact is checked into Git. The service starts cleanly even before training (`model_loaded: false`) and activates immediately once you place `Salary_Data.csv` and run `run_pipeline.py`.

## Workflow with Docker Compose

1. Place your real 19-feature dataset at:
   ```text
   ml_service/archive/Salary_Data.csv
   ```
2. Train and package `model_registry/best_salary_model.pkl` inside the running `ml_service` container:
   ```bash
   docker compose exec ml_service python run_pipeline.py
   ```
3. Hot-reload the newly trained model (no container restart needed, or click **Nạp lại mô hình** in the HR dashboard):
   ```bash
   docker compose exec ml_service python -c "import httpx; print(httpx.post('http://127.0.0.1:8002/reload').json())"
   ```
   *(Or simply run `docker compose restart ml_service`.)*

## Local Execution (Without Docker)

```bash
cd ml_service
python -m pip install -r requirements.txt

# 1. Start inference microservice (port 8002)
uvicorn api_server:app --reload --port 8002

# 2. Once archive/Salary_Data.csv is available, train the model:
python run_pipeline.py

# 3. Optional: generate holdout evaluation & SHAP plots
python explainability.py
```

## Endpoints

- `GET /health`: Service health and model load state.
- `GET /metadata`: Model metrics (`MAE`, `RMSE`, `R2`), `model_type`, valid dropdown categories, and `Job Title -> Job_Family / Seniority_Level` mappings extracted directly from `best_salary_model.pkl`.
- `POST /predict`: Validates all 19 features (auto-deriving `Career_Start_Age`, `Education_Ordinal`, `Job_Family`, and `Seniority_Level` when consistent with `Job Title`) and returns predicted salary range + real per-record SHAP contributions grouped by the 19 original fields.
- `POST /reload`: Reloads `model_registry/best_salary_model.pkl` from disk without restarting the service.
