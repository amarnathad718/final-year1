# Supply Chain Intelligence Dashboard

A full-stack supply-chain intelligence platform built for inventory planning, demand forecasting, warehouse optimization, supplier management, and purchase-order lifecycle tracking.

This project combines a React dashboard, Express API, PostgreSQL database, and Python-based forecasting service into a single decision-support system for supply chain operations.

## Overview

The platform helps teams monitor:

- inventory health and low-stock alerts
- demand forecasting and confidence signals
- warehouse capacity and slotting recommendations
- supplier reliability and restock planning
- purchase-order lifecycle from creation to completion

It is designed to provide a practical operational dashboard for teams managing replenishment, supplier coordination, and stock availability.

## Key Features

- Real-time inventory health dashboard
- Demand forecast analysis with confidence scoring
- Capacity prediction and warehouse utilization monitoring
- Low-stock and anomaly alerts
- Supplier management and supplier performance tracking
- Purchase-order creation, approval, cancellation, and receiving workflow
- Database-backed purchase-order status tracking
- Catalog CRUD operations with PostgreSQL persistence
- Automatic recovery utilities for local development services

## Purchase Order Workflow

The system supports the following purchase-order states:

- Pending
- Approved
- In Progress
- Partially Received
- Completed
- Cancelled
- Delayed

Users can add a purchase order manually from the dashboard, approve it, cancel it, or receive goods into inventory. The displayed state is refreshed from the backend so that the latest database values are shown in the UI.

## Tech Stack

- Frontend: React + Vite + Recharts
- Backend: Node.js + Express
- Database: PostgreSQL
- ML/Forecasting: Python + FastAPI + Uvicorn
- Data handling: SQL, JSON catalog storage, analytics pipeline

## Project Structure

- apps/web - frontend dashboard
- apps/api - backend API and business logic
- services/ml-service - forecasting and ML-related service logic
- infra/postgres - SQL schema and database setup
- docs - project documentation
- open-dashboard.ps1 / start-local.ps1 / stop-local.ps1 - local startup helpers
- watchdog-local.ps1 - service monitoring and self-healing support

## Local Setup

### Prerequisites

- Node.js and npm
- Python
- PostgreSQL running locally
- Windows PowerShell

### Install dependencies

```powershell
cd "D:\final year1"
npm install
npm --prefix .\apps\api install
npm --prefix .\apps\web install
```

### Configure the ML service

```powershell
cd "D:\final year1"
python -m venv .venv
. .\.venv\Scripts\Activate.ps1
python -m pip install -r .\services\ml-service\requirements.txt
```

### Initialize the database

```powershell
psql -U postgres -d supplychain -f "D:\final year1\infra\postgres\init.sql"
```

### Start the project

```powershell
cd "D:\final year1"
.\start-local.ps1
```

### Open the dashboard

```powershell
cd "D:\final year1"
.\open-dashboard.ps1
```

### Stop the project

```powershell
cd "D:\final year1"
.\stop-local.ps1
```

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
- GET /api/suppliers/management
- GET /api/purchase-orders
- POST /api/purchase-orders
- POST /api/purchase-orders/:poNumber/approve
- POST /api/purchase-orders/:poNumber/cancel
- POST /api/purchase-orders/:poNumber/receive
- POST /api/catalog/items
- PUT /api/catalog/items/:sku
- DELETE /api/catalog/items/:sku

## Database Tables

The project includes key database entities such as:

- products
- inventory_status
- warehouse_bins
- demand_forecasts
- purchase_orders
- goods_receipts

These tables support both analytics and live operational workflows.

## Recent Updates

This version includes:

- manual purchase-order creation from UI
- approve / cancel / receive actions
- status normalization and database sync
- live status refresh without static demo values
- richer README and project documentation

## GitHub Repository

Repository: https://github.com/amarnathad718/final-year1

## Notes

The project is intended as a functional prototype for a supply-chain intelligence system and is suitable for academic, demo, and interview presentation purposes.
