from __future__ import annotations

import hashlib
import os
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from io import BytesIO
from typing import Iterable

import numpy as np
import pandas as pd
import psycopg2
import requests
from psycopg2 import OperationalError
from psycopg2.extras import execute_values

DATASET_URL = "https://archive.ics.uci.edu/ml/machine-learning-databases/00352/Online%20Retail.xlsx"


@dataclass
class Config:
    database_url: str
    max_products: int = 250


def _stable_seed(value: str) -> int:
    digest = hashlib.sha256(value.encode("utf-8")).hexdigest()
    return int(digest[:8], 16)


def _sku_from_stock_code(stock_code: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9]", "", str(stock_code).upper())
    return f"SKU-{cleaned or 'UNKNOWN'}"


def _derive_category(description: str) -> str:
    text = (description or "").lower()
    category_rules = {
        "Home Decor": ["candle", "frame", "holder", "lamp", "vase", "clock", "heart"],
        "Kitchen": ["mug", "kitchen", "plate", "bowl", "cup", "spoon"],
        "Stationery": ["paper", "card", "note", "pen", "sticker", "tag"],
        "Accessories": ["bag", "key", "wallet", "jewellery", "bracelet", "necklace"],
        "Seasonal": ["christmas", "easter", "halloween", "holiday", "xmas"],
    }
    for category, keywords in category_rules.items():
        if any(keyword in text for keyword in keywords):
            return category
    return "General Merchandise"


def _download_dataset() -> pd.DataFrame:
    response = requests.get(DATASET_URL, timeout=60)
    response.raise_for_status()
    content = BytesIO(response.content)
    df = pd.read_excel(content)
    return df


def _clean(df: pd.DataFrame) -> pd.DataFrame:
    renamed = df.rename(
        columns={
            "InvoiceNo": "invoice_no",
            "StockCode": "stock_code",
            "Description": "description",
            "Quantity": "quantity",
            "InvoiceDate": "invoice_date",
            "UnitPrice": "unit_price",
            "CustomerID": "customer_id",
            "Country": "country",
        }
    )

    cleaned = renamed.copy()
    cleaned["invoice_date"] = pd.to_datetime(cleaned["invoice_date"], errors="coerce")
    cleaned["quantity"] = pd.to_numeric(cleaned["quantity"], errors="coerce")
    cleaned["unit_price"] = pd.to_numeric(cleaned["unit_price"], errors="coerce")

    cleaned = cleaned.dropna(subset=["invoice_date", "stock_code", "description", "quantity", "unit_price"])
    cleaned = cleaned[cleaned["quantity"] > 0]
    cleaned = cleaned[cleaned["unit_price"] > 0]
    cleaned["revenue"] = cleaned["quantity"] * cleaned["unit_price"]
    cleaned["sku"] = cleaned["stock_code"].astype(str).map(_sku_from_stock_code)

    cleaned = cleaned[~cleaned["invoice_no"].astype(str).str.startswith("C", na=False)]
    return cleaned


def _build_products(cleaned: pd.DataFrame, max_products: int) -> pd.DataFrame:
    top_skus = (
        cleaned.groupby("sku", as_index=False)["revenue"].sum().sort_values("revenue", ascending=False).head(max_products)
    )

    top_df = cleaned[cleaned["sku"].isin(top_skus["sku"])].copy()
    product_names = top_df.groupby("sku")["description"].agg(lambda s: s.mode().iloc[0] if not s.mode().empty else s.iloc[0])

    records = []
    for sku, name in product_names.items():
        seed = _stable_seed(sku)
        rng = np.random.default_rng(seed)
        unit_volume = float(np.round(rng.uniform(0.01, 0.08), 4))
        unit_weight = float(np.round(rng.uniform(0.1, 1.6), 4))
        records.append(
            {
                "sku": sku,
                "product_name": str(name)[:190],
                "category": _derive_category(str(name)),
                "unit_volume": unit_volume,
                "unit_weight": unit_weight,
            }
        )

    return pd.DataFrame(records)


def _build_sales_trends(cleaned: pd.DataFrame, selected_skus: set[str]) -> pd.DataFrame:
    scoped = cleaned[cleaned["sku"].isin(selected_skus)].copy()
    scoped["month"] = scoped["invoice_date"].dt.to_period("M").astype(str)

    monthly = (
        scoped.groupby("month", as_index=False)
        .agg(total_orders=("invoice_no", "nunique"), gross_sales=("revenue", "sum"))
        .sort_values("month")
    )
    monthly["gross_sales"] = monthly["gross_sales"].round(2)
    return monthly


def _build_raw_sales(cleaned: pd.DataFrame, selected_skus: set[str], max_rows: int = 120000) -> pd.DataFrame:
    scoped = cleaned[cleaned["sku"].isin(selected_skus)].copy()
    scoped = scoped.sort_values("invoice_date").head(max_rows)
    scoped["unit_price"] = scoped["unit_price"].round(2)
    scoped["revenue"] = scoped["revenue"].round(2)

    return scoped[
        [
            "invoice_no",
            "invoice_date",
            "sku",
            "description",
            "quantity",
            "unit_price",
            "revenue",
            "country",
        ]
    ].rename(columns={"description": "product_name"})


def _build_forecasts(cleaned: pd.DataFrame, products_df: pd.DataFrame) -> pd.DataFrame:
    scoped = cleaned[cleaned["sku"].isin(products_df["sku"])].copy()
    scoped["date"] = scoped["invoice_date"].dt.date

    rows = []
    for sku, sku_df in scoped.groupby("sku"):
        product_name = products_df.loc[products_df["sku"] == sku, "product_name"].iloc[0]

        daily = sku_df.groupby("date", as_index=False)["quantity"].sum().sort_values("date")
        if daily.empty:
            continue

        recent = daily.tail(60)["quantity"].to_numpy(dtype=float)
        mean_daily = float(np.mean(recent)) if len(recent) else 0.0
        std_daily = float(np.std(recent)) if len(recent) > 1 else max(1.0, mean_daily * 0.2)

        horizon_days = 30
        predicted = max(1, int(round(mean_daily * horizon_days)))
        low = max(0, int(round(predicted - 1.28 * std_daily * np.sqrt(horizon_days))))
        high = int(round(predicted + 1.28 * std_daily * np.sqrt(horizon_days)))

        rows.append(
            {
                "sku": sku,
                "product_name": product_name,
                "warehouse_id": 1,
                "horizon_days": horizon_days,
                "predicted_demand": predicted,
                "confidence_low": low,
                "confidence_high": high,
                "generated_at": datetime.now(UTC),
            }
        )

    return pd.DataFrame(rows)


def _build_inventory(forecasts_df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for _, row in forecasts_df.iterrows():
        sku = row["sku"]
        seed = _stable_seed(sku + "-inv")
        rng = np.random.default_rng(seed)

        lead_time_days = int(rng.integers(3, 10))
        mean_daily = row["predicted_demand"] / max(1, row["horizon_days"])
        demand_std = max(1.0, (row["confidence_high"] - row["confidence_low"]) / 6)

        safety_stock = int(round(1.65 * demand_std * np.sqrt(lead_time_days)))
        reorder_point = int(round(mean_daily * lead_time_days + safety_stock))
        current_stock = int(max(0, reorder_point + rng.integers(-20, 80)))

        rows.append(
            {
                "sku": sku,
                "product_name": row["product_name"],
                "current_stock": current_stock,
                "reorder_point": reorder_point,
                "safety_stock": safety_stock,
                "lead_time_days": lead_time_days,
                "updated_at": datetime.now(UTC),
            }
        )

    return pd.DataFrame(rows)


def _build_warehouse_bins(products_df: pd.DataFrame, inventory_df: pd.DataFrame) -> pd.DataFrame:
    merged = products_df.merge(inventory_df[["sku", "current_stock"]], on="sku", how="inner")
    merged = merged.sort_values("current_stock", ascending=False).head(120).reset_index(drop=True)

    zones = ["A", "B", "C"]
    rows = []
    for index, row in merged.iterrows():
        zone = zones[min(index // 40, 2)]
        rack_num = (index % 10) + 1
        rack = f"{zone}{rack_num}"
        bin_code = f"{rack}-{(index % 5) + 1:02d}"

        capacity_units = int(120 if zone == "A" else 140 if zone == "B" else 160)
        occupied = int(min(capacity_units, max(1, row["current_stock"])))

        rows.append(
            {
                "zone": zone,
                "rack": rack,
                "bin": f"{bin_code}-{index + 1}",
                "capacity_units": capacity_units,
                "occupied_units": occupied,
                "sku": row["sku"],
            }
        )

    return pd.DataFrame(rows)


def _build_utilization_metrics(warehouse_df: pd.DataFrame) -> pd.DataFrame:
    total_capacity = float(warehouse_df["capacity_units"].sum()) if not warehouse_df.empty else 1.0
    base_utilized = float((warehouse_df["occupied_units"].sum() / total_capacity) * 100)

    periods = pd.period_range("2011-01", "2011-12", freq="M")
    rows = []
    for idx, period in enumerate(periods):
        season_bump = 5 if period.month in (10, 11, 12) else 0
        utilized = float(np.clip(base_utilized - 8 + idx * 0.8 + season_bump, 55, 95))
        dead_space = float(np.clip(100 - utilized - 12, 2, 25))
        rows.append(
            {
                "date": period.to_timestamp(),
                "utilized_capacity_pct": round(utilized, 2),
                "dead_space_pct": round(dead_space, 2),
            }
        )
    return pd.DataFrame(rows)


def _insert_table(cur, table: str, columns: list[str], rows: Iterable[tuple]) -> None:
    execute_values(
        cur,
        f"INSERT INTO {table} ({', '.join(columns)}) VALUES %s",
        list(rows),
        page_size=1000,
    )


def _ensure_required_tables(cur) -> None:
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS products (
            id SERIAL PRIMARY KEY,
            sku VARCHAR(50) UNIQUE NOT NULL,
            product_name VARCHAR(200) NOT NULL,
            category VARCHAR(100) NOT NULL,
            unit_volume NUMERIC(10,4) NOT NULL DEFAULT 0.01,
            unit_weight NUMERIC(10,4) NOT NULL DEFAULT 0.1
        );

        CREATE TABLE IF NOT EXISTS demand_forecasts (
            id SERIAL PRIMARY KEY,
            sku VARCHAR(50) NOT NULL,
            product_name VARCHAR(200) NOT NULL,
            warehouse_id INTEGER NOT NULL,
            horizon_days INTEGER NOT NULL,
            predicted_demand INTEGER NOT NULL,
            confidence_low INTEGER NOT NULL,
            confidence_high INTEGER NOT NULL,
            generated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS inventory_status (
            id SERIAL PRIMARY KEY,
            sku VARCHAR(50) NOT NULL,
            product_name VARCHAR(200) NOT NULL,
            current_stock INTEGER NOT NULL,
            reorder_point INTEGER NOT NULL,
            safety_stock INTEGER NOT NULL,
            lead_time_days INTEGER NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS warehouse_bins (
            id SERIAL PRIMARY KEY,
            zone VARCHAR(10) NOT NULL,
            rack VARCHAR(20) NOT NULL,
            bin VARCHAR(30) UNIQUE NOT NULL,
            capacity_units INTEGER NOT NULL,
            occupied_units INTEGER NOT NULL,
            sku VARCHAR(50) NOT NULL
        );

        CREATE TABLE IF NOT EXISTS utilization_metrics (
            id SERIAL PRIMARY KEY,
            date DATE NOT NULL,
            utilized_capacity_pct NUMERIC(5,2) NOT NULL,
            dead_space_pct NUMERIC(5,2) NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sales_trends (
            id SERIAL PRIMARY KEY,
            month VARCHAR(7) NOT NULL,
            total_orders INTEGER NOT NULL,
            gross_sales NUMERIC(12,2) NOT NULL
        );

        CREATE TABLE IF NOT EXISTS raw_sales_transactions (
            id BIGSERIAL PRIMARY KEY,
            invoice_no VARCHAR(30) NOT NULL,
            invoice_date TIMESTAMP NOT NULL,
            sku VARCHAR(50) NOT NULL,
            product_name VARCHAR(255) NOT NULL,
            quantity INTEGER NOT NULL,
            unit_price NUMERIC(10,2) NOT NULL,
            revenue NUMERIC(12,2) NOT NULL,
            country VARCHAR(100)
        );
        """
    )


def load_data(config: Config) -> None:
    raw = _download_dataset()
    cleaned = _clean(raw)

    products_df = _build_products(cleaned, max_products=config.max_products)
    selected_skus = set(products_df["sku"])
    sales_trends_df = _build_sales_trends(cleaned, selected_skus)
    raw_sales_df = _build_raw_sales(cleaned, selected_skus)
    forecasts_df = _build_forecasts(cleaned, products_df)
    inventory_df = _build_inventory(forecasts_df)
    bins_df = _build_warehouse_bins(products_df, inventory_df)
    utilization_df = _build_utilization_metrics(bins_df)

    try:
        conn = psycopg2.connect(config.database_url)
    except OperationalError as exc:
        raise SystemExit(
            "Database connection failed. Start PostgreSQL on localhost:5432 and ensure database 'supplychain' exists."
        ) from exc

    with conn:
        with conn.cursor() as cur:
            _ensure_required_tables(cur)
            cur.execute("TRUNCATE TABLE raw_sales_transactions, demand_forecasts, inventory_status, warehouse_bins, utilization_metrics, sales_trends, products RESTART IDENTITY")

            _insert_table(
                cur,
                "raw_sales_transactions",
                ["invoice_no", "invoice_date", "sku", "product_name", "quantity", "unit_price", "revenue", "country"],
                raw_sales_df[
                    ["invoice_no", "invoice_date", "sku", "product_name", "quantity", "unit_price", "revenue", "country"]
                ].itertuples(index=False, name=None),
            )

            _insert_table(
                cur,
                "products",
                ["sku", "product_name", "category", "unit_volume", "unit_weight"],
                products_df[["sku", "product_name", "category", "unit_volume", "unit_weight"]].itertuples(index=False, name=None),
            )

            _insert_table(
                cur,
                "demand_forecasts",
                ["sku", "product_name", "warehouse_id", "horizon_days", "predicted_demand", "confidence_low", "confidence_high", "generated_at"],
                forecasts_df[
                    [
                        "sku",
                        "product_name",
                        "warehouse_id",
                        "horizon_days",
                        "predicted_demand",
                        "confidence_low",
                        "confidence_high",
                        "generated_at",
                    ]
                ].itertuples(index=False, name=None),
            )

            _insert_table(
                cur,
                "inventory_status",
                ["sku", "product_name", "current_stock", "reorder_point", "safety_stock", "lead_time_days", "updated_at"],
                inventory_df[
                    ["sku", "product_name", "current_stock", "reorder_point", "safety_stock", "lead_time_days", "updated_at"]
                ].itertuples(index=False, name=None),
            )

            _insert_table(
                cur,
                "warehouse_bins",
                ["zone", "rack", "bin", "capacity_units", "occupied_units", "sku"],
                bins_df[["zone", "rack", "bin", "capacity_units", "occupied_units", "sku"]].itertuples(index=False, name=None),
            )

            _insert_table(
                cur,
                "utilization_metrics",
                ["date", "utilized_capacity_pct", "dead_space_pct"],
                utilization_df[["date", "utilized_capacity_pct", "dead_space_pct"]].itertuples(index=False, name=None),
            )

            _insert_table(
                cur,
                "sales_trends",
                ["month", "total_orders", "gross_sales"],
                sales_trends_df[["month", "total_orders", "gross_sales"]].itertuples(index=False, name=None),
            )

    print(
        f"Loaded raw_sales={len(raw_sales_df)} products={len(products_df)} forecasts={len(forecasts_df)} bins={len(bins_df)} months={len(sales_trends_df)}"
    )


def main() -> None:
    database_url = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/supplychain")
    max_products = int(os.getenv("MAX_PRODUCTS", "250"))
    config = Config(database_url=database_url, max_products=max_products)
    load_data(config)


if __name__ == "__main__":
    main()
