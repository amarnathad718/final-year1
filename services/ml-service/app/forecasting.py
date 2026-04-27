from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
import numpy as np
import pandas as pd


@dataclass
class ForecastOutput:
    predicted_demand: int
    confidence_low: int
    confidence_high: int


def _weighted_moving_average(values: np.ndarray) -> float:
    if len(values) == 0:
        return 0.0
    window = min(len(values), 8)
    recent = values[-window:]
    weights = np.arange(1, window + 1)
    return float(np.dot(recent, weights) / weights.sum())


def _seasonality_multiplier(df: pd.DataFrame) -> float:
    if df.empty:
        return 1.0
    today_month = datetime.utcnow().month
    df = df.copy()
    df["month"] = pd.to_datetime(df["order_date"]).dt.month
    month_avg = df.groupby("month")["quantity"].mean()
    global_avg = max(df["quantity"].mean(), 1)
    seasonal_avg = month_avg.get(today_month, global_avg)
    return float(seasonal_avg / global_avg)


def forecast_sku_demand(sales_df: pd.DataFrame, horizon_days: int = 30) -> ForecastOutput:
    if sales_df.empty:
        base = 100
        return ForecastOutput(predicted_demand=base, confidence_low=int(base * 0.9), confidence_high=int(base * 1.1))

    daily = (
        sales_df.groupby("order_date", as_index=False)["quantity"].sum().sort_values("order_date")
    )

    signal = daily["quantity"].to_numpy(dtype=float)
    baseline = _weighted_moving_average(signal)
    seasonal = _seasonality_multiplier(sales_df)

    forecast_total = max(1, int(round(baseline * seasonal * horizon_days / max(1, len(daily.tail(14))))))
    std = float(np.std(signal[-min(len(signal), 30):])) if len(signal) > 1 else max(1.0, forecast_total * 0.1)

    low = max(0, int(round(forecast_total - 1.28 * std)))
    high = int(round(forecast_total + 1.28 * std))

    return ForecastOutput(predicted_demand=forecast_total, confidence_low=low, confidence_high=high)


def compute_inventory_policy(predicted_demand: int, horizon_days: int, lead_time_days: int, demand_std: float, z_score: float = 1.65) -> dict:
    daily_mean = predicted_demand / max(1, horizon_days)
    safety_stock = int(round(z_score * demand_std * np.sqrt(max(1, lead_time_days))))
    reorder_point = int(round(daily_mean * lead_time_days + safety_stock))

    return {
        "safety_stock": max(0, safety_stock),
        "reorder_point": max(1, reorder_point),
    }


def make_sample_sales() -> pd.DataFrame:
    today = datetime.utcnow().date()
    rows = []
    skus = ["SKU-1001", "SKU-1002", "SKU-1003", "SKU-1004"]
    for day_offset in range(180):
        date = today - timedelta(days=(180 - day_offset))
        for index, sku in enumerate(skus):
            base = 8 + index * 3
            seasonal = 1.3 if date.month in (11, 12) else 1.0
            noise = np.random.randint(0, 4)
            rows.append({
                "sku": sku,
                "order_date": date.isoformat(),
                "quantity": int((base + noise) * seasonal),
                "product_name": ["Wireless Mouse", "Mechanical Keyboard", "USB-C Hub", "Laptop Stand"][index],
                "warehouse_id": 1,
                "lead_time_days": [5, 7, 6, 8][index],
            })

    return pd.DataFrame(rows)
