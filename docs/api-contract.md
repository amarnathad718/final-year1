# API Contract (MVP)

## Health

- `GET /health` (API)
- `GET /health` (ML service)

## Forecasting

### Run Forecast

- `POST /api/forecast/run`
- Response:

```json
{
  "generated_at": "2026-03-14T00:00:00",
  "count": 4,
  "data": [
    {
      "sku": "SKU-1001",
      "predicted_demand": 420,
      "confidence_low": 380,
      "confidence_high": 470,
      "safety_stock": 40,
      "reorder_point": 120
    }
  ]
}
```

### Latest Forecasts

- `GET /api/forecast/latest`

## Inventory

- `GET /api/inventory/health`
- `GET /api/inventory/reorder-recommendations`

## Warehouse

- `GET /api/warehouse/layout`
- `GET /api/warehouse/slotting/recommendations`

## Analytics

- `GET /api/analytics/utilization`
- `GET /api/analytics/sales-trends`

## Capacity and Restock

- `GET /api/capacity/prediction`
- `GET /api/suppliers/restock-plan`
