from pydantic import BaseModel


class ForecastRecord(BaseModel):
    sku: str
    product_name: str
    warehouse_id: int
    horizon_days: int
    predicted_demand: int
    confidence_low: int
    confidence_high: int


class SlottingItem(BaseModel):
    sku: str
    demand_score: float
    item_volume: float
    current_zone: str


class SlottingRecommendation(BaseModel):
    sku: str
    recommended_zone: str
    reason: str
