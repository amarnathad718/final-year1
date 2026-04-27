from __future__ import annotations

from datetime import datetime
import os

from fastapi import FastAPI
from pydantic import BaseModel

from .forecasting import (
    compute_inventory_policy,
    forecast_sku_demand,
    make_sample_sales,
)
from .optimization import projected_capacity_utilization, slotting_recommendations


app = FastAPI(title="Supply Chain ML Service", version="0.1.0")


class CapacityRequest(BaseModel):
    current_utilization_pct: float = 78
    incoming_growth_pct: float = 3.8
    months: int = 6


@app.get("/health")
def health() -> dict:
    return {
        "service": "ml-service",
        "status": "ok",
        "timestamp": datetime.utcnow().isoformat(),
        "port": int(os.getenv("PORT", "8000")),
    }


@app.post("/forecast/run")
def run_forecast() -> dict:
    sales = make_sample_sales()
    records = []

    for sku, sku_df in sales.groupby("sku"):
        sku_df = sku_df.copy()
        product_name = sku_df["product_name"].iloc[0]
        warehouse_id = int(sku_df["warehouse_id"].iloc[0])
        lead_time_days = int(sku_df["lead_time_days"].iloc[0])

        forecast = forecast_sku_demand(sku_df, horizon_days=30)
        demand_std = float(sku_df["quantity"].std() or 5.0)
        inventory_policy = compute_inventory_policy(
            predicted_demand=forecast.predicted_demand,
            horizon_days=30,
            lead_time_days=lead_time_days,
            demand_std=demand_std,
        )

        records.append(
            {
                "sku": sku,
                "product_name": product_name,
                "warehouse_id": warehouse_id,
                "horizon_days": 30,
                "predicted_demand": forecast.predicted_demand,
                "confidence_low": forecast.confidence_low,
                "confidence_high": forecast.confidence_high,
                "safety_stock": inventory_policy["safety_stock"],
                "reorder_point": inventory_policy["reorder_point"],
            }
        )

    return {
        "generated_at": datetime.utcnow().isoformat(),
        "count": len(records),
        "data": records,
    }


@app.get("/warehouse/slotting/recommendations")
def run_slotting() -> dict:
    items = [
        {"sku": "SKU-1001", "demand_score": 0.92, "item_volume": 0.03, "current_zone": "B"},
        {"sku": "SKU-1002", "demand_score": 0.85, "item_volume": 0.04, "current_zone": "C"},
        {"sku": "SKU-1003", "demand_score": 0.48, "item_volume": 0.09, "current_zone": "B"},
    ]
    recommendations = slotting_recommendations(items)
    return {"data": recommendations}


@app.post("/capacity/predict")
def predict_capacity(request: CapacityRequest) -> dict:
    data = projected_capacity_utilization(
        current_utilization_pct=request.current_utilization_pct,
        incoming_growth_pct=request.incoming_growth_pct,
        months=request.months,
    )
    return {"data": data}
