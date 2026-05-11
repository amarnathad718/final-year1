# AI Supply Chain Platform

AI-enabled inventory forecasting and warehouse space optimization platform with a React dashboard, Node.js API, FastAPI ML service, and PostgreSQL storage.

**Now with automatic service recovery**: If the development server crashes or becomes unresponsive for more than 2 seconds, the watchdog automatically restarts the stack and reopens the dashboard in Chrome — all without manual intervention.

## Overview

This project combines live catalog data, inventory analytics, warehouse layout logic, and a dataset loader so you can inspect supply chain behavior from a single local dashboard.

It includes:

- Demand forecasting based on current catalog and inventory data
- Inventory optimization signals such as stock, reorder point, and safety stock
- Warehouse layout and slotting recommendations
- Utilization and capacity prediction analytics
- Supplier restock planning
- Catalog CRUD backed by PostgreSQL
- **Automatic service recovery** with continuous health monitoring and browser reopen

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

The project now includes a background watchdog (`watchdog-local.ps1`) that continuously monitors the development server. **This watchdog automatically:**

- Monitors `http://localhost:5173` (web), `http://localhost:4000/api/health` (API), and `http://localhost:8000/health` (ML).
- Detects when the web server has been unresponsive for more than 2 consecutive seconds.
- Automatically invokes `start-local.ps1` to restart the entire stack.
- Waits up to 120 seconds for all services to become healthy.
- Opens your browser to the dashboard as soon as it is ready.
- Runs continuously in the background; no restart required after crashes.

**At Windows login:** The watchdog automatically starts and monitors services (services auto-heal, but your browser does not auto-open).

**Start services manually (if needed):**

```powershell
cd "D:\final year1"
.\start-local.ps1
```

**Open the dashboard safely:**

```powershell
cd "D:\final year1"
.\open-dashboard.ps1
```

This waits for `localhost:5173` to respond, then opens Chrome. Ideal after a manual restart or if you need to check the status before opening.

**Stop services:**

```powershell
cd "D:\final year1"
.\stop-local.ps1
```

Notes:

- Watchdog logs are in `.runtime/logs/watchdog.log` — tail this to see auto-recovery in action.
- If you see "This site can't be reached" (ERR_CONNECTION_REFUSED) in your browser, wait 2–5 seconds; the watchdog will detect it and recover automatically.
- Browser auto-open is disabled at login (watchdog only manages services; browser remains manual for user control).
- Services are automatically healed and stay running.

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

### "This site can't be reached" or ERR_CONNECTION_REFUSED

The watchdog will automatically detect and fix this:

1. Wait 2–5 seconds. The watchdog polls every second and triggers recovery after 2 seconds of continuous failure.
2. Services will restart automatically; the browser will reopen once they are healthy.
3. No manual action needed — the watchdog is working.

To manually verify watchdog status:

```powershell
Get-Content "D:\final year1\.runtime\logs\watchdog.log" -Tail 50
```

Look for lines like:
- `Web endpoint down for Xs. Triggering restart...` (watchdog detected a failure)
- `Stack recovered: web is up.` (recovery succeeded and browser is reopening)

### Services won't start

If `start-local.ps1` fails:

1. Check `.runtime/logs` for error output:
   ```powershell
   Get-ChildItem "D:\final year1\.runtime\logs" | ForEach-Object { Write-Host "=== $($_.Name) ===" ; Get-Content $_.FullName | Select-Object -Last 20 }
   ```
2. Confirm ports `5173`, `4000`, and `8000` are free:
   ```powershell
   Get-NetTCPConnection -LocalPort 5173,4000,8000 -State Listen -ErrorAction SilentlyContinue | Select-Object LocalPort,OwningProcess
   ```
3. Ensure Node.js, Python, and PostgreSQL are installed and accessible.

### Database-related endpoint failures

1. Ensure PostgreSQL is running and listening on `localhost:5432`.
2. Ensure the database name is `supplychain` and the connection string is correct in your `.env`.
3. Re-apply the schema:
   ```powershell
   psql -U postgres -d supplychain -f "D:\final year1\infra\postgres\init.sql"
   ```

## Current Behavior

- Analytics and graph calculations are driven by live data.
- Capacity prediction uses month-to-month demand and replenishment simulation.
- Added or updated catalog data persists in PostgreSQL and is reflected in the dashboard.
