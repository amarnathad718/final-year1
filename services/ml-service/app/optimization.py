from __future__ import annotations


def assign_zone_by_demand(demand_score: float) -> str:
    if demand_score >= 0.8:
        return "A"
    if demand_score >= 0.5:
        return "B"
    return "C"


def slotting_recommendations(items: list[dict]) -> list[dict]:
    recommendations = []
    for item in items:
        recommended_zone = assign_zone_by_demand(item["demand_score"])
        reason = "High velocity item closer to dispatch" if recommended_zone == "A" else "Balanced accessibility and capacity"
        recommendations.append(
            {
                "sku": item["sku"],
                "recommended_zone": recommended_zone,
                "reason": reason,
            }
        )
    return recommendations


def projected_capacity_utilization(current_utilization_pct: float, incoming_growth_pct: float, months: int = 6) -> list[dict]:
    values = []
    utilization = current_utilization_pct
    for month in range(1, months + 1):
        utilization = min(100.0, utilization * (1 + incoming_growth_pct / 100))
        values.append({"month_index": month, "projected_utilization_pct": round(utilization, 2)})
    return values
