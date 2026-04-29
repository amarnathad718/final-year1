# AI Supply Chain Platform

AI-enabled inventory forecasting and warehouse space optimization platform with a React dashboard, Node.js API, FastAPI ML service, and PostgreSQL storage.

## Overview

This project combines live catalog data, inventory analytics, warehouse layout logic, and a dataset loader so you can inspect supply chain behavior from a single local dashboard.

It includes:

- Demand forecasting based on current catalog and inventory data
- Inventory optimization signals such as stock, reorder point, and safety stock
- Warehouse layout and slotting recommendations
- Utilization and capacity prediction analytics
- Supplier restock planning
- Catalog CRUD backed by PostgreSQL

## Tech Stack

- Frontend: React + Vite + Recharts
- API: Node.js + Express + pg
- ML service: FastAPI + Uvicorn
- Database: PostgreSQL

## Project Structure

- `apps/web` - dashboard frontend
- `apps/api` - main API and analytics layer
- `services/ml-service` - ML service and dataset loader
- `infra/postgres` - schema and seed SQL
- `start-local.ps1` - manual project starter
- `stop-local.ps1` - stop all local services
- `watchdog-local.ps1` - background service healer at login
- `open-dashboard.ps1` - waits for localhost and then opens Chrome

## Prerequisites

- Windows PowerShell
- Node.js and npm
- Python with the project venv at `.venv`
- PostgreSQL running on `localhost:5432`

## Quick Start

```powershell
cd "D:\final year1"
npm install
npm run install:all
npm run setup:ml
psql -U postgres -d supplychain -f infra/postgres/init.sql
```

## Daily Use

The project now has a boot-time watchdog so the services stay healthy after login.

Start services manually:

```powershell
cd "D:\final year1"
.\start-local.ps1
```

Open the dashboard safely:

```powershell
cd "D:\final year1"
.\open-dashboard.ps1
```

Stop services:

```powershell
cd "D:\final year1"
.\stop-local.ps1
```

Notes:

- Browser auto-open is disabled by default.
- Services auto-start at Windows login through the watchdog.
- `open-dashboard.ps1` waits for `localhost:5173` before opening Chrome.

## One-Time Browser Helper

If you want a browser button inside the dashboard that can start services when they are down, register the custom protocol once:

```powershell
cd "D:\final year1"
.\register-protocol.ps1
```

This enables `aisupplychain://start` to launch `start-local.ps1`.

## npm Scripts

- `npm run install:all` - install API and web dependencies
- `npm run setup:ml` - install ML Python requirements into `.venv`
- `npm run data:load` - load the real-world dataset into PostgreSQL
- `npm run start:local` - start the stack via `start-local.ps1`
- `npm run stop:local` - stop the stack via `stop-local.ps1`
- `npm run dev` - run API, ML, and web together with `concurrently`
- `npm run build:web` - build the frontend

## Load Real-World Dataset

```powershell
cd "D:\final year1"
npm run data:load
```

The loader script is in `services/ml-service/scripts/load_real_world_dataset.py`.

## Main API Endpoints

- `GET /health`
- `GET /api/forecast/latest`
- `GET /api/inventory/health`
- `GET /api/warehouse/layout`
- `GET /api/warehouse/slotting/recommendations`
- `GET /api/analytics/utilization`
- `GET /api/analytics/sales-trends`
- `GET /api/capacity/prediction`
- `GET /api/suppliers/restock-plan`
- `GET /api/catalog/items`
- `POST /api/catalog/items`
- `PUT /api/catalog/items/:sku`
- `DELETE /api/catalog/items/:sku`

## Troubleshooting

If `localhost:5173` shows connection refused:

1. Run `start-local.ps1` or `open-dashboard.ps1` from the project root.
2. Check `.runtime/logs` for errors.
3. Confirm ports `5173`, `4000`, and `8000` are free.

If database-related endpoints fail:

1. Ensure PostgreSQL is running.
2. Ensure the database name is `supplychain`.
3. Re-apply `infra/postgres/init.sql`.

## Current Behavior

- Analytics and graph calculations are driven by live data.
- Capacity prediction uses month-to-month demand and replenishment simulation.
- Added or updated catalog data persists in PostgreSQL and is reflected in the dashboard.
