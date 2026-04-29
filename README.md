# AI Supply Chain Platform

AI-enabled inventory forecasting and warehouse space optimization platform with a React dashboard, Node.js API, FastAPI ML service, and PostgreSQL storage.

## What This Project Does

- Forecasts demand from live catalog/inventory data
- Tracks inventory health (current stock, reorder point, safety stock)
- Visualizes warehouse layout and slotting recommendations
- Computes utilization and capacity prediction analytics
- Provides supplier restock planning signals
- Supports catalog CRUD with persistence in PostgreSQL

## Tech Stack

- Frontend: React + Vite + Recharts
- API: Node.js + Express + pg
- ML service: FastAPI + Uvicorn
- Database: PostgreSQL

## Repository Structure

- apps/web: Dashboard frontend
- apps/api: Main API and analytics logic
- services/ml-service: ML service and dataset loader
- infra/postgres: Database schema and seed SQL
- start-local.ps1: Start all services (manual)
- stop-local.ps1: Stop all services

## Prerequisites

- Windows PowerShell
- Node.js and npm
- Python (with project venv at .venv)
- PostgreSQL running on localhost:5432

## Quick Start (Windows)

1. Open PowerShell in the project root.
2. Install Node dependencies.
3. Install Python dependencies in .venv.
4. Initialize database schema.
5. Start local services.

```powershell
cd "D:\final year1"
npm install
npm run install:all
npm run setup:ml
psql -U postgres -d supplychain -f infra/postgres/init.sql
.\start-local.ps1
```

Open:

- Web: http://localhost:5173
- API health: http://localhost:4000/health
- ML health: http://localhost:8000/health

## Daily Run Commands

Start all services manually:

```powershell
cd "D:\final year1"
.\start-local.ps1
```

Stop all services:

```powershell
cd "D:\final year1"
.\stop-local.ps1
```

Notes:

- Browser auto-open is intentionally disabled.
- Services do not auto-start at laptop login.
- Start them only when you open the project.

One-time browser integration (optional):

- To allow the dashboard to offer a button that launches the local start script when services are down, register a custom URL protocol once:

```powershell
cd "D:\final year1"
.\register-protocol.ps1
```

After this, when the dashboard cannot connect it will show a "Start services" button which will invoke `aisupplychain://start` to run `start-local.ps1` on your machine.

## npm Scripts

- npm run install:all: Install API and web dependencies
- npm run setup:ml: Install ML Python requirements into .venv
- npm run data:load: Load real-world dataset into PostgreSQL
- npm run start:local: Start stack via start-local.ps1
- npm run stop:local: Stop stack via stop-local.ps1
- npm run dev: Run API + ML + web together with concurrently
- npm run build:web: Build frontend

## Load Real-World Dataset

This project includes a dataset loader for UCI Online Retail data.

```powershell
cd "D:\final year1"
npm run data:load
```

The loader script is in services/ml-service/scripts/load_real_world_dataset.py.

## Main API Endpoints

- GET /health
- GET /api/forecast/latest
- GET /api/inventory/health
- GET /api/warehouse/layout
- GET /api/warehouse/slotting/recommendations
- GET /api/analytics/utilization
- GET /api/analytics/sales-trends
- GET /api/capacity/prediction
- GET /api/suppliers/restock-plan
- GET /api/catalog/items
- POST /api/catalog/items
- PUT /api/catalog/items/:sku
- DELETE /api/catalog/items/:sku

## Troubleshooting

If localhost is not opening:

1. Confirm services are started with .\start-local.ps1.
2. Check logs in .runtime/logs.
3. Verify ports 5173, 4000, and 8000 are free before starting.
4. Run .\stop-local.ps1 and then .\start-local.ps1 again.

If database-related endpoints fail:

1. Ensure PostgreSQL is running.
2. Ensure database name is supplychain.
3. Re-apply schema with infra/postgres/init.sql.

## Current Behavior Notes

- Analytics and graph calculations are live-data driven.
- Capacity prediction uses simulation-style month-to-month demand/replenishment behavior.
- Added/updated catalog data persists in PostgreSQL and is reflected in dashboard analytics.
