import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import pg from 'pg';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CATALOG_FILE = join(__dirname, '..', 'data', 'catalog.json');

function loadCatalogFromDisk(fallback) {
  try {
    if (existsSync(CATALOG_FILE)) {
      const raw = readFileSync(CATALOG_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // corrupted file — fall through to default
  }
  return [...fallback];
}

function persistCatalog(catalog) {
  try {
    mkdirSync(join(__dirname, '..', 'data'), { recursive: true });
    writeFileSync(CATALOG_FILE, JSON.stringify(catalog, null, 2), 'utf8');
  } catch {
    // non-fatal — data still lives in memory for this session
  }
}

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || 4000);
const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';

const { Pool } = pg;
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL })
  : null;

const defaultForecast = [
  { sku: 'SKU-1001', productName: 'Wireless Mouse', warehouseId: 1, horizonDays: 30, predictedDemand: 420, confidenceLow: 380, confidenceHigh: 470 },
  { sku: 'SKU-1002', productName: 'Mechanical Keyboard', warehouseId: 1, horizonDays: 30, predictedDemand: 280, confidenceLow: 240, confidenceHigh: 320 }
];

const fallbackCatalog = [
  {
    sku: 'SKU-1001',
    productName: 'Wireless Mouse',
    category: 'Accessories',
    currentStock: 135,
    reorderPoint: 120,
    safetyStock: 40,
    leadTimeDays: 5,
    unitVolume: 0.02,
    unitWeight: 0.25
  },
  {
    sku: 'SKU-1002',
    productName: 'Mechanical Keyboard',
    category: 'Accessories',
    currentStock: 74,
    reorderPoint: 90,
    safetyStock: 30,
    leadTimeDays: 7,
    unitVolume: 0.04,
    unitWeight: 0.9
  },
  {
    sku: 'SKU-1003',
    productName: 'USB-C Hub',
    category: 'Peripherals',
    currentStock: 122,
    reorderPoint: 95,
    safetyStock: 28,
    leadTimeDays: 6,
    unitVolume: 0.015,
    unitWeight: 0.3
  },
  {
    sku: 'SKU-1004',
    productName: 'Laptop Stand',
    category: 'Office',
    currentStock: 58,
    reorderPoint: 70,
    safetyStock: 24,
    leadTimeDays: 8,
    unitVolume: 0.06,
    unitWeight: 1.1
  }
];

let memoryCatalog = loadCatalogFromDisk(fallbackCatalog);

function buildForecastsFromCatalog(catalog) {
  return catalog.map((item) => {
    const baseDailyDemand = Math.max(1, Math.round((item.reorderPoint + item.safetyStock) / Math.max(item.leadTimeDays || 1, 1)));
    const predictedDemand = baseDailyDemand * 30;
    const variance = Math.max(8, Math.round(predictedDemand * 0.12));
    return {
      sku: item.sku,
      productName: item.productName,
      warehouseId: 1,
      horizonDays: 30,
      predictedDemand,
      confidenceLow: Math.max(0, predictedDemand - variance),
      confidenceHigh: predictedDemand + variance,
      generatedAt: new Date().toISOString()
    };
  });
}

function buildWarehouseLayoutFromCatalog(catalog) {
  const sorted = [...catalog].slice(0, 60);
  const zones = ['A', 'B', 'C'];
  return sorted.map((item, index) => {
    const zone = zones[Math.min(Math.floor(index / 8), zones.length - 1)];
    const rackNumber = (index % 8) + 1;
    const rack = `${zone}${rackNumber}`;
    const bin = `${rack}-${String((index % 4) + 1).padStart(2, '0')}`;
    const capacityUnits = zone === 'A' ? 140 : zone === 'B' ? 160 : 180;
    const occupiedUnits = Math.min(capacityUnits, Math.max(1, item.currentStock));
    return {
      zone,
      rack,
      bin,
      capacityUnits,
      occupiedUnits,
      sku: item.sku
    };
  });
}

function buildUtilizationFromLayout(layout) {
  const sample = layout.slice(0, 8);
  const weighted = sample.reduce(
    (acc, item, index) => {
      const itemUtilization = Math.min(100, Math.round((item.occupiedUnits / Math.max(item.capacityUnits, 1)) * 100));
      const weight = Math.max(1, sample.length - index);
      acc.weightedSum += itemUtilization * weight;
      acc.weightTotal += weight;
      return acc;
    },
    { weightedSum: 0, weightTotal: 0 }
  );

  const averagePct = Math.round((weighted.weightedSum / Math.max(weighted.weightTotal, 1)) || 0);
  const newestPct = sample[0]
    ? Math.min(100, Math.round((sample[0].occupiedUnits / Math.max(sample[0].capacityUnits, 1)) * 100))
    : 0;
  const basePct = Math.max(32, Math.min(98, Math.round(averagePct * 0.55 + newestPct * 0.45)));
  const swing = Math.max(5, Math.round(basePct * 0.06));
  return [
    { date: '2026-01-01', utilizedCapacityPct: Math.max(38, basePct - swing - 6), deadSpacePct: Math.max(3, 100 - (basePct - swing - 6) - 10) },
    { date: '2026-02-01', utilizedCapacityPct: Math.max(44, basePct - 2), deadSpacePct: Math.max(3, 100 - (basePct - 2) - 10) },
    { date: '2026-03-01', utilizedCapacityPct: Math.min(98, basePct + swing), deadSpacePct: Math.max(3, 100 - Math.min(98, basePct + swing) - 10) }
  ];
}

function buildCapacityPrediction(utilization, catalog = [], forecasts = []) {
  const lastPct = utilization.at(-1)?.utilizedCapacityPct || 70;
  const forecastBySku = new Map(forecasts.map((item) => [item.sku, item]));
  const focusCatalog = catalog.slice(0, 12);

  if (!focusCatalog.length) {
    const fallbackData = [0, 1, 2, 3].map((offset) => {
      const monthDate = new Date(Date.UTC(2026, 3 + offset, 1));
      return {
        month: monthDate.toISOString().slice(0, 7),
        projectedUtilizationPct: Math.max(30, Math.min(98, Math.round(lastPct + (offset + 1) * 2)))
      };
    });
    const firstBreachMonth = fallbackData.find((item) => item.projectedUtilizationPct >= 90)?.month || null;
    return { data: fallbackData, firstBreachMonth };
  }

  const seasonalPattern = [0.9, 1.02, 1.12, 0.98];
  const startMonth = new Date();
  startMonth.setUTCDate(1);

  const simulationState = focusCatalog.map((item, index) => {
    const matchedForecast = forecastBySku.get(item.sku);
    const predictedDemand = Math.max(
      1,
      Number(
        matchedForecast?.predictedDemand
        || Math.round((item.reorderPoint + item.safetyStock) * 1.1)
      )
    );

    const openingStock = Math.max(0, Number(item.currentStock || 0));
    const reorderTarget = Math.max(1, Number(item.reorderPoint || 0) + Number(item.safetyStock || 0));
    const effectiveCapacity = Math.max(
      40,
      Math.round(openingStock * 1.2),
      Math.round(reorderTarget + predictedDemand * 0.6)
    );

    return {
      sku: item.sku,
      stock: openingStock,
      predictedDemand,
      reorderTarget,
      effectiveCapacity,
      weight: Math.max(1, focusCatalog.length - index)
    };
  });

  const data = [0, 1, 2, 3].map((offset) => {
    const monthDate = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + offset, 1));
    const seasonalFactor = seasonalPattern[offset] || 1;

    let weightedUtilization = 0;
    let weightTotal = 0;

    for (const item of simulationState) {
      const monthlyDemand = item.predictedDemand * seasonalFactor;
      const fulfilledDemand = monthlyDemand * 0.68;
      let projectedStock = Math.max(0, item.stock - fulfilledDemand);

      if (projectedStock < item.reorderTarget) {
        const replenishment = (item.reorderTarget + monthlyDemand * 0.42) - projectedStock;
        projectedStock += Math.max(0, replenishment);
      }

      item.stock = projectedStock;
      const itemUtilization = Math.min(100, (projectedStock / Math.max(item.effectiveCapacity, 1)) * 100);
      weightedUtilization += itemUtilization * item.weight;
      weightTotal += item.weight;
    }

    const simulatedPct = Math.round(weightedUtilization / Math.max(weightTotal, 1));
    const continuityBlend = Math.round(lastPct * 0.35 + simulatedPct * 0.65);
    const projected = Math.max(28, Math.min(98, continuityBlend));
    return {
      month: monthDate.toISOString().slice(0, 7),
      projectedUtilizationPct: projected
    };
  });

  const firstBreachMonth = data.find((item) => item.projectedUtilizationPct >= 90)?.month || null;
  return { data, firstBreachMonth };
}

function buildSlottingRecommendations(catalog, layout) {
  const layoutMap = new Map(layout.map((item) => [item.sku, item]));
  return [...catalog]
    .sort((left, right) => (right.reorderPoint + right.safetyStock) - (left.reorderPoint + left.safetyStock))
    .slice(0, 5)
    .map((item, index) => {
      const current = layoutMap.get(item.sku);
      return {
        sku: item.sku,
        currentBin: current?.bin || 'Unassigned',
        recommendedBin: `A${(index % 4) + 1}-0${(index % 3) + 1}`,
        reason: 'High demand item should be closer to dispatch and picking lanes',
        estimatedPickTimeReductionPct: Math.max(8, 20 - index * 2)
      };
    });
}

function buildRestockPlan(catalog, forecasts) {
  const forecastMap = new Map(forecasts.map((item) => [item.sku, item]));
  const today = new Date();
  return catalog
    .filter((item) => item.currentStock <= item.reorderPoint)
    .map((item, index) => {
      const forecast = forecastMap.get(item.sku);
      const dailyDemand = (forecast?.predictedDemand || 60) / 30;
      const recommendedOrderQty = Math.max(0, Math.ceil(dailyDemand * 21 + item.safetyStock - item.currentStock));
      const orderDate = new Date(today);
      orderDate.setDate(today.getDate() + Math.max(1, index + 1));
      return {
        supplier: `${item.category} Supply Co.`,
        sku: item.sku,
        recommendedOrderQty,
        recommendedOrderDate: orderDate.toISOString().slice(0, 10),
        leadTimeDays: item.leadTimeDays
      };
    });
}

function buildSupplierManagement(catalog) {
  const supplierTemplates = {
    Accessories: { supplierName: 'NorthStar Supply', serviceLevel: 96, leadTimeDays: 5 },
    Peripherals: { supplierName: 'Vector Components', serviceLevel: 92, leadTimeDays: 7 },
    Office: { supplierName: 'Prime Workspace', serviceLevel: 94, leadTimeDays: 8 },
    Electronics: { supplierName: 'BluePeak Trading', serviceLevel: 89, leadTimeDays: 10 },
    'General Merchandise': { supplierName: 'Harbor Goods', serviceLevel: 90, leadTimeDays: 9 }
  };

  return catalog
    .map((item, index) => {
      const template = supplierTemplates[item.category] || supplierTemplates['General Merchandise'];
      const leadTimeDays = Math.max(3, Number(item.leadTimeDays || template.leadTimeDays) + (index % 3));
      const reliability = Math.max(0.72, Math.min(0.99, (template.serviceLevel / 100) - (index * 0.01)));
      const onTimeRate = Math.round(reliability * 100);
      const openPurchaseOrders = Math.max(0, Math.ceil((item.reorderPoint - item.currentStock + item.safetyStock) / 2));
      const riskLevel = leadTimeDays >= 10 || onTimeRate < 85 ? 'high' : leadTimeDays >= 7 || onTimeRate < 90 ? 'medium' : 'low';
      const performanceScore = Math.max(0, Math.min(100, Math.round((onTimeRate * 0.7) + ((100 - leadTimeDays * 2) * 0.3))));

      return {
        supplierName: template.supplierName,
        sku: item.sku,
        productName: item.productName,
        category: item.category,
        leadTimeDays,
        onTimeRate,
        reliability: Number(reliability.toFixed(2)),
        openPurchaseOrders,
        riskLevel,
        performanceScore,
        status: performanceScore >= 85 ? 'stable' : performanceScore >= 70 ? 'watch' : 'at-risk'
      };
    })
    .sort((left, right) => right.performanceScore - left.performanceScore);
}

function buildPurchaseOrders(catalog) {
  const forecasts = buildForecastsFromCatalog(catalog);
  const forecastMap = new Map(forecasts.map((item) => [item.sku, item]));
  const supplierData = buildSupplierManagement(catalog);
  const supplierMap = new Map(supplierData.map((item) => [item.sku, item]));

  return catalog
    .filter((item) => item.currentStock <= item.reorderPoint || item.currentStock <= item.safetyStock)
    .map((item, index) => {
      const forecast = forecastMap.get(item.sku);
      const supplier = supplierMap.get(item.sku) || {
        supplierName: `${item.category || 'General'} Supply Co.`,
        leadTimeDays: Number(item.leadTimeDays || 7),
        onTimeRate: 90,
        riskLevel: 'medium'
      };
      const demandCoverage = Math.max(1, Math.ceil((forecast?.predictedDemand || item.reorderPoint * 2) / 30));
      const orderQty = Math.max(
        0,
        Math.ceil(demandCoverage + item.safetyStock + item.reorderPoint - item.currentStock)
      );

      return {
        poId: `PO-${String(202400 + index + 1).padStart(6, '0')}`,
        supplier: supplier.supplierName,
        sku: item.sku,
        productName: item.productName,
        quantity: orderQty,
        unitCost: Math.max(8, Math.round((item.unitWeight || 1) * 24 + (item.currentStock || 10) * 0.14)),
        leadTimeDays: supplier.leadTimeDays,
        onTimeRate: supplier.onTimeRate,
        riskLevel: supplier.riskLevel,
        status: orderQty > 0 ? 'pending' : 'not-required',
        requiredBy: new Date(Date.now() + supplier.leadTimeDays * 86400000).toISOString().slice(0, 10)
      };
    })
    .filter((item) => item.quantity > 0);
}

function normalizePurchaseOrderStatus(order) {
  if (!order) return 'Pending';
  const orderedQuantity = Number(order.ordered_quantity ?? order.quantity ?? 0);
  const receivedQuantity = Number(order.received_quantity ?? 0);
  const isCancelled = Boolean(order.cancelled_at || order.cancelledAt || order.status === 'Cancelled');
  if (isCancelled) return 'Cancelled';
  if (receivedQuantity >= orderedQuantity && orderedQuantity > 0) return 'Completed';
  if (receivedQuantity > 0 && receivedQuantity < orderedQuantity) return 'Partially Received';

  const sentAt = order.sent_at || order.sentAt;
  const approvedAt = order.approved_at || order.approvedAt;
  const expectedDeliveryDate = order.expected_delivery_date || order.expectedDeliveryDate;
  const hasPassedDueDate = expectedDeliveryDate && new Date(expectedDeliveryDate) < new Date() && receivedQuantity < orderedQuantity;

  if (hasPassedDueDate) return 'Delayed';
  if (sentAt) return 'In Progress';
  if (approvedAt) return 'Approved';
  return 'Pending';
}

async function syncPurchaseOrderStatuses() {
  if (!pool) return [];

  const result = await query(`
    SELECT po.*, i.current_stock
    FROM purchase_orders po
    LEFT JOIN inventory_status i ON i.sku = po.sku
    ORDER BY po.created_at DESC
  `);

  const updates = [];
  for (const order of result.rows) {
    const status = normalizePurchaseOrderStatus(order);
    if (status !== order.status) {
      updates.push(
        query(
          `
            UPDATE purchase_orders
            SET status = $1,
                updated_at = NOW(),
                completed_at = CASE WHEN $1 = 'Completed' THEN NOW() ELSE completed_at END,
                cancelled_at = CASE WHEN $1 = 'Cancelled' THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END,
                status_reason = $2
            WHERE po_number = $3
          `,
          [status, `Auto-updated based on current inventory and delivery state for ${order.sku}.`, order.po_number]
        )
      );
    }
  }

  if (updates.length) {
    await Promise.all(updates);
  }

  return result.rows;
}

async function getPurchaseOrdersFromDb() {
  if (!pool) {
    return [];
  }

  await syncPurchaseOrderStatuses();

  const result = await query(`
    SELECT
      po.po_number as "poNumber",
      po.sku,
      po.supplier_name as "supplierName",
      po.ordered_quantity as "orderedQuantity",
      po.received_quantity as "receivedQuantity",
      po.status,
      po.status_reason as "statusReason",
      po.approved_at as "approvedAt",
      po.sent_at as "sentAt",
      po.expected_delivery_date as "expectedDeliveryDate",
      po.cancelled_at as "cancelledAt",
      po.completed_at as "completedAt",
      po.created_at as "createdAt",
      po.updated_at as "updatedAt",
      p.product_name as "productName",
      i.current_stock as "currentStock"
    FROM purchase_orders po
    LEFT JOIN products p ON p.sku = po.sku
    LEFT JOIN inventory_status i ON i.sku = po.sku
    ORDER BY po.created_at DESC
  `);

  return result.rows.map((row) => ({
    ...row,
    status: normalizePurchaseOrderStatus(row),
    quantity: Number(row.orderedQuantity || 0),
    requiredBy: row.expectedDeliveryDate ? new Date(row.expectedDeliveryDate).toISOString().slice(0, 10) : null,
    supplier: row.supplierName,
    productName: row.productName || row.sku,
    poId: row.poNumber
  }));
}

async function createPurchaseOrder(payload = {}) {
  const poNumber = String(payload.poNumber || `PO-${new Date().getFullYear()}${String(Date.now()).slice(-5)}`).trim().toUpperCase();
  const sku = String(payload.sku || '').trim().toUpperCase();
  const supplierName = String(payload.supplierName || 'Unknown Supplier').trim();
  const productName = String(payload.productName || sku || 'Unnamed Product').trim();
  const orderedQuantity = Math.max(1, Number(payload.orderedQuantity || 0));
  const receivedQuantity = Math.max(0, Number(payload.receivedQuantity || 0));
  const status = String(payload.status || 'Pending').trim();
  const expectedDeliveryDate = String(payload.expectedDeliveryDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)).trim();

  if (!sku) {
    throw new Error('SKU is required to create a purchase order');
  }

  if (!pool) {
    return {
      poNumber,
      poId: poNumber,
      sku,
      supplierName,
      productName,
      orderedQuantity,
      receivedQuantity,
      status,
      expectedDeliveryDate,
      quantity: orderedQuantity,
      supplier: supplierName,
      requiredBy: expectedDeliveryDate
    };
  }

  const result = await query(
    `
      INSERT INTO purchase_orders (
        po_number,
        sku,
        supplier_name,
        ordered_quantity,
        received_quantity,
        status,
        expected_delivery_date,
        approved_at,
        sent_at,
        created_at,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7,
        CASE WHEN $6 IN ('Approved', 'In Progress', 'Completed') THEN NOW() ELSE NULL END,
        CASE WHEN $6 IN ('In Progress', 'Completed') THEN NOW() ELSE NULL END,
        NOW(),
        NOW())
      RETURNING *
    `,
    [poNumber, sku, supplierName, orderedQuantity, receivedQuantity, status, expectedDeliveryDate]
  );

  await syncPurchaseOrderStatuses();
  return result.rows[0];
}

async function upsertPurchaseOrderFromStock(item, supplierName) {
  if (!pool) return null;

  const poNumber = `PO-${new Date().getFullYear()}${String(Date.now()).slice(-5)}`;
  const orderedQuantity = Math.max(
    1,
    Math.ceil((((item.reorderPoint || 0) + (item.safetyStock || 0)) - (item.currentStock || 0)) + ((item.reorderPoint || 0) * 0.3))
  );

  await query(
    `
      INSERT INTO purchase_orders (
        po_number,
        sku,
        supplier_name,
        ordered_quantity,
        received_quantity,
        status,
        expected_delivery_date,
        approved_at,
        sent_at,
        created_at,
        updated_at
      ) VALUES ($1, $2, $3, $4, 0, 'Pending', $5, NULL, NULL, NOW(), NOW())
      ON CONFLICT (po_number) DO NOTHING
    `,
    [poNumber, item.sku, supplierName, orderedQuantity, new Date(Date.now() + (item.leadTimeDays || 7) * 86400000).toISOString().slice(0, 10)]
  );

  await syncPurchaseOrderStatuses();
  return { poNumber, orderedQuantity };
}

async function receiveGoodsAgainstPo(poNumber, receivedQty) {
  if (!pool) return null;

  const poResult = await query(
    `SELECT po_number, sku, ordered_quantity, received_quantity, status FROM purchase_orders WHERE po_number = $1`,
    [poNumber]
  );

  if (!poResult.rows.length) {
    return null;
  }

  const order = poResult.rows[0];
  const nextReceived = Math.min(Number(order.ordered_quantity || 0), Number(order.received_quantity || 0) + Number(receivedQty || 0));

  await query(
    `
      UPDATE purchase_orders
      SET received_quantity = $1,
          status = CASE WHEN $1 >= ordered_quantity THEN 'Completed' WHEN $1 > 0 THEN 'Partially Received' ELSE status END,
          completed_at = CASE WHEN $1 >= ordered_quantity THEN NOW() ELSE completed_at END,
          updated_at = NOW()
      WHERE po_number = $2
    `,
    [nextReceived, poNumber]
  );

  await query(
    `
      INSERT INTO goods_receipts (po_number, sku, quantity_received, notes)
      VALUES ($1, $2, $3, 'Goods received via API')
    `,
    [poNumber, order.sku, Number(receivedQty || 0)]
  );

  if (nextReceived > 0) {
    await query(
      `
        UPDATE inventory_status
        SET current_stock = current_stock + $1,
            updated_at = NOW()
        WHERE sku = $2
      `,
      [Number(receivedQty || 0), order.sku]
    );
  }

  await syncPurchaseOrderStatuses();
  return { poNumber, receivedQuantity: nextReceived };
}

function buildSalesTrendsFromCatalog(catalog) {
  const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
  const focusCatalog = catalog.slice(0, 12);
  const totalStock = focusCatalog.reduce((sum, item) => sum + item.currentStock, 0);
  const totalValueSignal = focusCatalog.reduce(
    (sum, item) => sum + (item.currentStock + item.reorderPoint + item.safetyStock) * Math.max(item.unitWeight, 0.1),
    0
  );
  const newestItem = focusCatalog[0] || null;
  const newestItemSignal = newestItem
    ? (newestItem.currentStock * 14) + (newestItem.reorderPoint * 11) + (newestItem.safetyStock * 9) + (newestItem.leadTimeDays * 180)
    : 0;

  return months.map((month, index) => {
    const growthFactor = 0.9 + index * 0.12;
    const seasonalWave = [0.92, 0.98, 1.03, 0.96, 1.08, 1.15][index] || 1;
    const totalOrders = Math.max(100, Math.round((totalStock * 18 + newestItemSignal * 2 + focusCatalog.length * 90) * growthFactor * seasonalWave));
    const grossSales = Math.max(5000, Math.round((totalValueSignal * 95 + newestItemSignal * 160) * growthFactor * seasonalWave));
    return {
      month,
      totalOrders,
      grossSales
    };
  });
}

function buildDemandAnomalies(catalog) {
  const anomalies = [];
  for (const item of catalog) {
    const expectedMax = (item.reorderPoint + item.safetyStock) * 2.5;
    const turnoverSignal = item.reorderPoint > 0 ? item.currentStock / item.reorderPoint : 1;
    let anomalyType = null;
    let severity = 'low';
    let description = '';
    let recommendation = '';

    if (item.currentStock < item.safetyStock * 0.5 && item.safetyStock > 0) {
      anomalyType = 'critical_understock';
      severity = 'critical';
      description = `Stock (${item.currentStock}) is critically below safety stock (${item.safetyStock})`;
      recommendation = 'Trigger emergency replenishment immediately';
    } else if (item.currentStock < item.safetyStock && item.safetyStock > 0) {
      anomalyType = 'understock';
      severity = 'high';
      description = `Stock (${item.currentStock}) is below safety stock level (${item.safetyStock})`;
      recommendation = 'Expedite the next supplier order';
    } else if (item.reorderPoint > 0 && item.currentStock > expectedMax) {
      anomalyType = 'overstock_spike';
      severity = 'medium';
      description = `Stock (${item.currentStock}) is ${Math.round(turnoverSignal * 100 - 100)}% above the expected maximum`;
      recommendation = 'Review purchase orders; consider a promotional push to reduce excess';
    } else if (item.leadTimeDays > 14 && item.currentStock <= item.reorderPoint * 1.1 && item.reorderPoint > 0) {
      anomalyType = 'slow_supplier_risk';
      severity = 'high';
      description = `Long lead time (${item.leadTimeDays}d) with stock near reorder point (${item.reorderPoint})`;
      recommendation = 'Place order immediately to account for extended supplier lead time';
    } else if (item.currentStock > 0 && item.reorderPoint === 0 && item.safetyStock === 0) {
      anomalyType = 'missing_policy';
      severity = 'medium';
      description = 'No reorder policy defined (ROP = 0, safety stock = 0)';
      recommendation = 'Set reorder point and safety stock based on historical demand';
    }

    if (anomalyType) {
      anomalies.push({
        sku: item.sku,
        productName: item.productName,
        category: item.category,
        anomalyType,
        severity,
        description,
        recommendation,
        currentStock: item.currentStock,
        safetyStock: item.safetyStock,
        reorderPoint: item.reorderPoint,
        detectedAt: new Date().toISOString()
      });
    }
  }

  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  return anomalies.sort((left, right) => (severityOrder[left.severity] ?? 3) - (severityOrder[right.severity] ?? 3));
}

function buildProductClassification(catalog) {
  const seasonalKeywords = new Set(['seasonal', 'outdoor', 'garden', 'holiday', 'sports']);
  return catalog.map((item) => {
    const isSeasonal = seasonalKeywords.has((item.category || '').toLowerCase());
    const turnoverRatio = item.reorderPoint > 0
      ? Math.round((item.reorderPoint / Math.max(item.currentStock, 1)) * 100) / 100
      : 0;
    const dailyDemandProxy = Math.max(0.1, (item.reorderPoint + item.safetyStock) / Math.max(item.leadTimeDays || 1, 1));
    const coverageDays = Math.min(999, Math.round(item.currentStock / dailyDemandProxy));
    const overstockRatio = item.reorderPoint > 0 ? item.currentStock / item.reorderPoint : 10;

    let classification, classLabel, insight;
    if (item.currentStock === 0) {
      classification = 'out_of_stock'; classLabel = 'Out of Stock';
      insight = 'No stock on hand; immediate replenishment required';
    } else if (isSeasonal) {
      classification = 'seasonal'; classLabel = 'Seasonal';
      insight = 'Demand tied to seasonal patterns; plan seasonal buys ahead';
    } else if (item.reorderPoint === 0 || overstockRatio > 4) {
      classification = 'dead_stock'; classLabel = 'Dead Stock';
      insight = `${coverageDays >= 999 ? 'No demand signal' : `${coverageDays}-day coverage`}; consider liquidation or promotion`;
    } else if (turnoverRatio > 0.8) {
      classification = 'fast_moving'; classLabel = 'Fast Moving';
      insight = 'High demand velocity; prioritize bin proximity and safety stock';
    } else if (turnoverRatio < 0.3) {
      classification = 'slow_moving'; classLabel = 'Slow Moving';
      insight = 'Low turnover; review stock levels to avoid tying up working capital';
    } else {
      classification = 'normal'; classLabel = 'Normal';
      insight = 'Demand and stock levels are well balanced';
    }

    return { sku: item.sku, productName: item.productName, category: item.category, classification, classLabel, turnoverRatio, coverageDays, currentStock: item.currentStock, reorderPoint: item.reorderPoint, insight };
  });
}

const CATEGORY_RETURN_RATES = { Electronics: 0.09, Accessories: 0.05, Peripherals: 0.06, Office: 0.03 };
const CATEGORY_RETURN_REASONS = {
  Electronics: 'Defective or not as described',
  Accessories: 'Wrong size or compatibility issue',
  Peripherals: 'Defective or functionality mismatch',
  Office: 'Damaged in transit'
};

function buildReturnAnalytics(catalog) {
  const categoryMap = new Map();
  for (const item of catalog) {
    const cat = item.category || 'General';
    if (!categoryMap.has(cat)) categoryMap.set(cat, []);
    categoryMap.get(cat).push(item);
  }

  let totalReturns = 0;
  let totalFinancialImpact = 0;
  let totalVolume = 0;
  const categories = [];

  for (const [category, items] of categoryMap) {
    const returnRate = CATEGORY_RETURN_RATES[category] ?? 0.06;
    const monthlyVolume = items.reduce((sum, i) => {
      const daily = Math.max(1, Math.round((i.reorderPoint + i.safetyStock) / Math.max(i.leadTimeDays || 1, 1)));
      return sum + daily * 30;
    }, 0);
    const monthlyReturns = Math.round(monthlyVolume * returnRate);
    const avgItemValue = items.reduce((sum, i) => sum + Math.max(i.unitWeight, 0.1) * 45, 0) / items.length;
    const financialImpact = Math.round(monthlyReturns * avgItemValue);
    totalReturns += monthlyReturns;
    totalFinancialImpact += financialImpact;
    totalVolume += monthlyVolume;
    categories.push({
      category,
      skuCount: items.length,
      returnRate: Math.round(returnRate * 100),
      totalMonthlyVolume: monthlyVolume,
      estimatedMonthlyReturns: monthlyReturns,
      financialImpact,
      topReason: CATEGORY_RETURN_REASONS[category] ?? 'Customer preference / wrong item'
    });
  }

  const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
  const trend = months.map((month, index) => {
    const seasonalFactor = index === 2 ? 1.35 : 1.0 + index * 0.03;
    return {
      month,
      returns: Math.round(totalReturns * seasonalFactor),
      cancellations: Math.round(totalReturns * seasonalFactor * 0.4)
    };
  });

  return {
    summary: {
      totalMonthlyReturns: totalReturns,
      totalFinancialImpact,
      overallReturnRate: totalVolume > 0 ? Math.round((totalReturns / totalVolume) * 10000) / 100 : 0
    },
    categories,
    trend
  };
}

const WAREHOUSE_REGIONS = [
  { id: 'WH-001', name: 'North Hub', city: 'Detroit', region: 'North', demandShare: 0.35, capacityMultiplier: 1.2 },
  { id: 'WH-002', name: 'South Hub', city: 'Atlanta', region: 'South', demandShare: 0.30, capacityMultiplier: 1.0 },
  { id: 'WH-003', name: 'West Hub', city: 'Seattle', region: 'West', demandShare: 0.35, capacityMultiplier: 1.15 }
];

function buildMultiWarehouseForecast(catalog) {
  const globalForecasts = buildForecastsFromCatalog(catalog);
  const forecastMap = new Map(globalForecasts.map((f) => [f.sku, f]));
  return WAREHOUSE_REGIONS.map((wh) => {
    const skuForecasts = catalog.map((item) => {
      const globalDemand = (forecastMap.get(item.sku) || { predictedDemand: 60 }).predictedDemand;
      const localDemand = Math.round(globalDemand * wh.demandShare);
      const variance = Math.max(4, Math.round(localDemand * 0.1));
      return {
        sku: item.sku,
        productName: item.productName,
        predictedDemand: localDemand,
        confidenceLow: Math.max(0, localDemand - variance),
        confidenceHigh: localDemand + variance
      };
    });
    const totalDemand = skuForecasts.reduce((sum, f) => sum + f.predictedDemand, 0);
    const capacityUnits = Math.round(totalDemand * wh.capacityMultiplier * 1.3);
    const utilizationPct = capacityUnits > 0 ? Math.min(98, Math.round((totalDemand / capacityUnits) * 100)) : 0;
    return { ...wh, skuForecasts, totalPredictedDemand: totalDemand, capacityUnits, utilizationPct };
  });
}

function buildForecastConfidencePanel(catalog) {
  const forecasts = buildForecastsFromCatalog(catalog);
  const now = new Date().toISOString();

  const scored = forecasts.map((forecast) => {
    const item = catalog.find((row) => row.sku === forecast.sku);
    const leadTimeDays = Number(item?.leadTimeDays || 0);
    const currentStock = Number(item?.currentStock || 0);
    const reorderPoint = Number(item?.reorderPoint || 0);
    const safetyStock = Number(item?.safetyStock || 0);
    const dailyDemand = Math.max(1, forecast.predictedDemand / Math.max(forecast.horizonDays || 30, 1));
    const stockGap = Math.max(0, reorderPoint - currentStock);
    const range = Math.max(1, forecast.confidenceHigh - forecast.confidenceLow);

    // Convert SKU-specific signals into normalized risks (0 to 1).
    const leadTimeRisk = Math.min(1, leadTimeDays / 18);
    const stockGapRisk = Math.min(1, stockGap / Math.max(reorderPoint, 1));
    const safetyCoverageDays = safetyStock / dailyDemand;
    const safetyBufferRisk = Math.max(0, Math.min(1, (4.5 - safetyCoverageDays) / 4.5));
    const demandPressureRisk = Math.min(1, forecast.predictedDemand / Math.max((currentStock + safetyStock) * 5, 1));
    const modelSpreadRisk = Math.min(1, range / Math.max(forecast.predictedDemand, 1));

    const compositeRisk =
      leadTimeRisk * 0.27 +
      stockGapRisk * 0.27 +
      safetyBufferRisk * 0.2 +
      demandPressureRisk * 0.16 +
      modelSpreadRisk * 0.1;

    const baseConfidencePct = Math.max(52, Math.min(96, Math.round(96 - compositeRisk * 44)));

    const leadTimeImpact = Math.round(8 + leadTimeRisk * 34);
    const stockGapImpact = Math.round(8 + stockGapRisk * 34);
    const safetyStockImpact = Math.round(8 + safetyBufferRisk * 30);
    const demandPressureImpact = Math.round(8 + demandPressureRisk * 28);

    const topDrivers = [
      {
        name: 'Lead Time Volatility',
        impactPct: leadTimeImpact,
        detail: `Lead time of ${leadTimeDays} days increases uncertainty window`
      },
      {
        name: 'Safety Stock Buffer',
        impactPct: safetyStockImpact,
        detail: `Safety stock ${safetyStock} gives ~${Math.round(safetyCoverageDays * 10) / 10} demand-cover days`
      },
      {
        name: 'Current Stock Gap',
        impactPct: stockGapImpact,
        detail: `Gap to reorder point: ${stockGap} units`
      },
      {
        name: 'Demand Pressure',
        impactPct: demandPressureImpact,
        detail: `Predicted demand ${forecast.predictedDemand} vs available stock ${currentStock + safetyStock}`
      }
    ].sort((left, right) => right.impactPct - left.impactPct);

    return {
      sku: forecast.sku,
      productName: forecast.productName,
      predictedDemand: forecast.predictedDemand,
      confidenceLow: forecast.confidenceLow,
      confidenceHigh: forecast.confidenceHigh,
      confidencePct: baseConfidencePct,
      topDrivers,
      generatedAt: now
    };
  });

  // Guarantee distinct confidence percentages across SKUs so each item stands out in the UI.
  const used = new Set();
  for (const item of scored.sort((left, right) => left.sku.localeCompare(right.sku))) {
    let candidate = item.confidencePct;
    while (used.has(candidate) && candidate > 52) {
      candidate -= 1;
    }
    while (used.has(candidate) && candidate < 96) {
      candidate += 1;
    }
    item.confidencePct = candidate;
    used.add(candidate);
  }

  return scored;
}

function buildNotificationAlerts(catalog) {
  const alerts = [];
  const anomalies = buildDemandAnomalies(catalog);
  const now = new Date().toISOString();

  for (const item of catalog) {
    if (item.currentStock <= item.reorderPoint) {
      alerts.push({
        id: `low-stock-${item.sku}`,
        type: 'low_stock',
        severity: item.currentStock <= item.safetyStock ? 'high' : 'medium',
        sku: item.sku,
        productName: item.productName,
        title: `Low stock alert: ${item.sku}`,
        message: `${item.productName} is at ${item.currentStock} units (ROP ${item.reorderPoint})`,
        channels: ['email', 'whatsapp', 'slack'],
        status: 'pending',
        createdAt: now
      });
    }

    if (item.leadTimeDays >= 10 && item.currentStock <= item.reorderPoint * 1.15) {
      alerts.push({
        id: `shipment-delay-${item.sku}`,
        type: 'delayed_shipment_risk',
        severity: item.leadTimeDays >= 14 ? 'high' : 'medium',
        sku: item.sku,
        productName: item.productName,
        title: `Delayed shipment risk: ${item.sku}`,
        message: `Lead time is ${item.leadTimeDays} days with stock near threshold`,
        channels: ['email', 'slack'],
        status: 'pending',
        createdAt: now
      });
    }
  }

  for (const anomaly of anomalies) {
    alerts.push({
      id: `anomaly-${anomaly.sku}-${anomaly.anomalyType}`,
      type: 'anomaly_alert',
      severity: anomaly.severity,
      sku: anomaly.sku,
      productName: anomaly.productName,
      title: `Anomaly detected: ${anomaly.sku}`,
      message: anomaly.description,
      channels: ['slack', 'email'],
      status: 'pending',
      createdAt: now
    });
  }

  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  const data = alerts.sort((left, right) => (severityOrder[left.severity] ?? 3) - (severityOrder[right.severity] ?? 3));

  return {
    data,
    summary: {
      total: data.length,
      critical: data.filter((item) => item.severity === 'critical').length,
      high: data.filter((item) => item.severity === 'high').length,
      medium: data.filter((item) => item.severity === 'medium').length
    }
  };
}

function buildKpiScorecards(catalog) {
  const forecasts = buildForecastsFromCatalog(catalog);
  const anomalies = buildDemandAnomalies(catalog);
  const layout = buildWarehouseLayoutFromCatalog(catalog);
  const utilization = buildUtilizationFromLayout(layout);

  const avgPredictedDemand = forecasts.length
    ? forecasts.reduce((sum, item) => sum + item.predictedDemand, 0) / forecasts.length
    : 0;
  const avgCurrentStock = catalog.length
    ? catalog.reduce((sum, item) => sum + item.currentStock, 0) / catalog.length
    : 1;

  const lowStockCount = catalog.filter((item) => item.currentStock <= item.reorderPoint).length;
  const lowStockRatio = catalog.length ? lowStockCount / catalog.length : 0;
  const highRiskAnomalies = anomalies.filter((item) => item.severity === 'high' || item.severity === 'critical').length;
  const longLeadTimeCount = catalog.filter((item) => item.leadTimeDays >= 10).length;
  const currentUtilization = utilization.at(-1)?.utilizedCapacityPct || 70;

  const turnoverRatio = Math.max(0.1, Math.round((avgPredictedDemand / Math.max(avgCurrentStock, 1)) * 10) / 10);
  const serviceLevel = Math.max(70, Math.min(99.5, 98 - lowStockRatio * 20 - highRiskAnomalies * 1.4));
  const fulfillmentRate = Math.max(72, Math.min(99.5, 96 - longLeadTimeCount * 2.3 - lowStockRatio * 12));
  const forecastAccuracy = Math.max(65, Math.min(98, 91 - (highRiskAnomalies / Math.max(catalog.length, 1)) * 18 + (turnoverRatio > 1.2 ? 1.5 : 0)));

  const demandSignal = Math.max(-5, Math.min(5, (avgPredictedDemand / 200) - 3));
  const stockSignal = Math.max(-5, Math.min(5, 2.5 - lowStockRatio * 10));
  const leadSignal = Math.max(-5, Math.min(5, 3 - longLeadTimeCount * 1.5));
  const utilizationSignal = Math.max(-5, Math.min(5, (78 - Math.abs(78 - currentUtilization)) / 12));

  const toCard = (id, title, value, target, unit, weeklyTrendPct, subtitle) => {
    const roundedValue = Math.round(value * 10) / 10;
    const progressPct = target > 0
      ? Math.max(0, Math.min(120, Math.round((roundedValue / target) * 100)))
      : 100;
    return {
      id,
      title,
      value: roundedValue,
      unit,
      target,
      targetLabel: `${target}${unit}`,
      weeklyTrendPct: Math.round(weeklyTrendPct * 10) / 10,
      direction: weeklyTrendPct >= 0 ? 'up' : 'down',
      progressPct,
      status: roundedValue >= target ? 'on-track' : roundedValue >= target * 0.9 ? 'at-risk' : 'off-track',
      subtitle
    };
  };

  return [
    toCard(
      'forecast-accuracy',
      'Forecast Accuracy',
      forecastAccuracy,
      90,
      '%',
      demandSignal + stockSignal * 0.35,
      'How close current forecast is to expected demand behavior'
    ),
    toCard(
      'service-level',
      'Service Level',
      serviceLevel,
      97,
      '%',
      stockSignal + leadSignal * 0.4,
      'Percentage of orders that can be fulfilled without stockout'
    ),
    toCard(
      'fulfillment-rate',
      'Fulfillment Rate',
      fulfillmentRate,
      95,
      '%',
      leadSignal + demandSignal * 0.3,
      'Shipment completion quality across active SKUs'
    ),
    toCard(
      'inventory-turnover',
      'Inventory Turnover',
      turnoverRatio,
      1.4,
      'x',
      demandSignal * 0.8 + utilizationSignal * 0.6,
      'Velocity of stock movement relative to inventory held'
    )
  ];
}

async function query(sql, params = []) {
  if (!pool) return { rows: [] };
  return pool.query(sql, params);
}

function normalizeCatalogPayload(payload) {
  return {
    sku: String(payload.sku || '').trim().toUpperCase(),
    productName: String(payload.productName || '').trim(),
    category: String(payload.category || 'General Merchandise').trim(),
    currentStock: Number(payload.currentStock || 0),
    reorderPoint: Number(payload.reorderPoint || 0),
    safetyStock: Number(payload.safetyStock || 0),
    leadTimeDays: Number(payload.leadTimeDays || 0),
    unitVolume: Number(payload.unitVolume || 0.01),
    unitWeight: Number(payload.unitWeight || 0.1)
  };
}

function validateCatalogItem(item) {
  if (!item.sku || !item.productName) {
    return 'SKU and product name are required';
  }

  if ([item.currentStock, item.reorderPoint, item.safetyStock, item.leadTimeDays, item.unitVolume, item.unitWeight].some((value) => Number.isNaN(value))) {
    return 'Numeric fields must contain valid numbers';
  }

  if (item.currentStock < 0 || item.reorderPoint < 0 || item.safetyStock < 0 || item.leadTimeDays < 0) {
    return 'Stock and lead time values cannot be negative';
  }

  return null;
}

async function getCatalogItems() {
  if (!pool) {
    return memoryCatalog;
  }

  const result = await query(`
    SELECT p.id as "id",
           p.sku,
           p.product_name as "productName",
           p.category,
           p.unit_volume as "unitVolume",
           p.unit_weight as "unitWeight",
           COALESCE(i.current_stock, 0) as "currentStock",
           COALESCE(i.reorder_point, 0) as "reorderPoint",
           COALESCE(i.safety_stock, 0) as "safetyStock",
           COALESCE(i.lead_time_days, 0) as "leadTimeDays"
    FROM products p
    LEFT JOIN inventory_status i ON i.sku = p.sku
    ORDER BY p.id DESC
  `);

  return result.rows;
}

async function getForecastItems(catalog = []) {
  if (!pool) {
    return { data: catalog.length ? buildForecastsFromCatalog(catalog) : defaultForecast, source: 'memory-derived' };
  }

  if (!catalog.length) {
    const dbResult = await query(`
      SELECT df.sku,
             COALESCE(p.product_name, df.product_name) as "productName",
             df.warehouse_id as "warehouseId",
             df.horizon_days as "horizonDays",
             df.predicted_demand as "predictedDemand",
             df.confidence_low as "confidenceLow",
             df.confidence_high as "confidenceHigh",
             df.generated_at as "generatedAt"
      FROM demand_forecasts df
      INNER JOIN (
        SELECT sku, MAX(generated_at) as generated_at
        FROM demand_forecasts
        GROUP BY sku
      ) latest ON latest.sku = df.sku AND latest.generated_at = df.generated_at
      LEFT JOIN products p ON p.sku = df.sku
      WHERE p.sku IS NOT NULL
      ORDER BY df.sku
    `);

    if (dbResult.rows.length) {
      return { data: dbResult.rows, source: 'db-live' };
    }

    return { data: defaultForecast, source: 'derived-live' };
  }

  return { data: buildForecastsFromCatalog(catalog), source: 'derived-live' };
}

async function getSalesTrendItems(catalog = []) {
  if (!pool) {
    return { data: buildSalesTrendsFromCatalog(catalog), source: 'memory-derived' };
  }

  return { data: buildSalesTrendsFromCatalog(catalog), source: 'derived-live' };
}

async function upsertCatalogItem(item, previousSku = null) {
  if (!pool) {
    const currentSku = previousSku || item.sku;
    memoryCatalog = memoryCatalog.filter((entry) => entry.sku !== currentSku);
    memoryCatalog.push(item);
    memoryCatalog.sort((left, right) => left.sku.localeCompare(right.sku));
    persistCatalog(memoryCatalog);
    return item;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (previousSku && previousSku !== item.sku) {
      await client.query('DELETE FROM inventory_status WHERE sku = $1', [previousSku]);
      await client.query('DELETE FROM products WHERE sku = $1', [previousSku]);
    }

    await client.query(
      `
        INSERT INTO products (sku, product_name, category, unit_volume, unit_weight)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (sku)
        DO UPDATE SET
          product_name = EXCLUDED.product_name,
          category = EXCLUDED.category,
          unit_volume = EXCLUDED.unit_volume,
          unit_weight = EXCLUDED.unit_weight
      `,
      [item.sku, item.productName, item.category, item.unitVolume, item.unitWeight]
    );

    await client.query('DELETE FROM inventory_status WHERE sku = $1', [item.sku]);
    await client.query(
      `
        INSERT INTO inventory_status (sku, product_name, current_stock, reorder_point, safety_stock, lead_time_days)
        VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [item.sku, item.productName, item.currentStock, item.reorderPoint, item.safetyStock, item.leadTimeDays]
    );

    await client.query('COMMIT');
    return item;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function deleteCatalogItem(sku) {
  if (!pool) {
    const before = memoryCatalog.length;
    memoryCatalog = memoryCatalog.filter((item) => item.sku !== sku);
    persistCatalog(memoryCatalog);
    return before !== memoryCatalog.length;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM warehouse_bins WHERE sku = $1', [sku]);
    await client.query('DELETE FROM demand_forecasts WHERE sku = $1', [sku]);
    await client.query('DELETE FROM inventory_status WHERE sku = $1', [sku]);
    const deleted = await client.query('DELETE FROM products WHERE sku = $1', [sku]);
    await client.query('COMMIT');
    return deleted.rowCount > 0;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

app.get('/health', (_req, res) => {
  res.json({ service: 'api', status: 'ok', timestamp: new Date().toISOString() });
});

app.post('/api/forecast/run', async (_req, res) => {
  try {
    const response = await fetch(`${ML_SERVICE_URL}/forecast/run`, { method: 'POST' });
    if (!response.ok) {
      const text = await response.text();
      return res.status(502).json({ error: 'ML service failed', details: text });
    }

    const body = await response.json();
    res.json(body);
  } catch (error) {
    res.status(502).json({ error: 'ML service unavailable', details: String(error.message || error) });
  }
});

app.get('/api/forecast/latest', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const result = await getForecastItems(catalog);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch forecasts', details: String(error.message || error) });
  }
});

app.get('/api/inventory/health', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = catalog.map(({ sku, productName, currentStock, reorderPoint, safetyStock, leadTimeDays }) => ({
      sku,
      productName,
      currentStock,
      reorderPoint,
      safetyStock,
      leadTimeDays
    }));

    const lowStockAlerts = data.filter((item) => item.currentStock <= item.reorderPoint);
    res.json({ data, lowStockAlerts });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch inventory health', details: String(error.message || error) });
  }
});

app.get('/api/catalog/items', async (_req, res) => {
  try {
    const data = await getCatalogItems();
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch catalog items', details: String(error.message || error) });
  }
});

app.post('/api/catalog/items', async (req, res) => {
  try {
    const item = normalizeCatalogPayload(req.body || {});
    const validationError = validateCatalogItem(item);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const saved = await upsertCatalogItem(item);
    res.status(201).json({ data: saved });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create catalog item', details: String(error.message || error) });
  }
});

app.put('/api/catalog/items/:sku', async (req, res) => {
  try {
    const previousSku = String(req.params.sku || '').trim().toUpperCase();
    const item = normalizeCatalogPayload(req.body || {});
    const validationError = validateCatalogItem(item);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const saved = await upsertCatalogItem(item, previousSku);
    res.json({ data: saved });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update catalog item', details: String(error.message || error) });
  }
});

app.delete('/api/catalog/items/:sku', async (req, res) => {
  try {
    const deleted = await deleteCatalogItem(String(req.params.sku || '').trim().toUpperCase());
    if (!deleted) {
      return res.status(404).json({ error: 'Catalog item not found' });
    }

    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete catalog item', details: String(error.message || error) });
  }
});

app.get('/api/inventory/reorder-recommendations', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const forecasts = buildForecastsFromCatalog(catalog);
    const invMap = new Map(catalog.map((item) => [item.sku, item]));
    const recommendations = forecasts.map((item) => {
      const inv = invMap.get(item.sku) || { currentStock: 100, reorderPoint: 80, safetyStock: 25 };
      const dailyDemand = item.predictedDemand / item.horizonDays;
      const targetCoverDays = 21;
      const targetStock = Math.ceil(dailyDemand * targetCoverDays + inv.safetyStock);
      const reorderQty = Math.max(0, targetStock - inv.currentStock);
      return {
        sku: item.sku,
        predictedDemand: item.predictedDemand,
        currentStock: inv.currentStock,
        reorderPoint: inv.reorderPoint,
        recommendedOrderQty: reorderQty,
        urgency: inv.currentStock <= inv.reorderPoint ? 'high' : 'normal'
      };
    });

    res.json({ data: recommendations });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate reorder recommendations', details: String(error.message || error) });
  }
});

app.get('/api/warehouse/layout', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildWarehouseLayoutFromCatalog(catalog);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch warehouse layout', details: String(error.message || error) });
  }
});

app.get('/api/warehouse/slotting/recommendations', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const layout = buildWarehouseLayoutFromCatalog(catalog);
    const recommendations = buildSlottingRecommendations(catalog, layout);
    res.json({ data: recommendations });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch slotting recommendations', details: String(error.message || error) });
  }
});

app.get('/api/analytics/utilization', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const layout = buildWarehouseLayoutFromCatalog(catalog);
    const data = buildUtilizationFromLayout(layout);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch utilization analytics', details: String(error.message || error) });
  }
});

app.get('/api/analytics/sales-trends', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const result = await getSalesTrendItems(catalog);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch sales trend analytics', details: String(error.message || error) });
  }
});

app.get('/api/capacity/prediction', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const layout = buildWarehouseLayoutFromCatalog(catalog);
    const utilization = buildUtilizationFromLayout(layout);
    const forecastResult = await getForecastItems(catalog);
    const capacity = buildCapacityPrediction(utilization, catalog, forecastResult.data || []);
    res.json(capacity);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch capacity prediction', details: String(error.message || error) });
  }
});

app.get('/api/suppliers/restock-plan', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const forecasts = buildForecastsFromCatalog(catalog);
    const data = buildRestockPlan(catalog, forecasts);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch restock plan', details: String(error.message || error) });
  }
});

app.get('/api/suppliers/management', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildSupplierManagement(catalog);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch supplier management data', details: String(error.message || error) });
  }
});

app.get('/api/purchase-orders', async (_req, res) => {
  try {
    const data = await getPurchaseOrdersFromDb();
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch purchase orders', details: String(error.message || error) });
  }
});

app.post('/api/purchase-orders', async (req, res) => {
  try {
    const payload = req.body || {};
    const created = await createPurchaseOrder(payload);
    res.status(201).json({ data: created });
  } catch (error) {
    res.status(400).json({ error: 'Failed to create purchase order', details: String(error.message || error) });
  }
});

app.post('/api/purchase-orders/generate', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const lowStockItems = catalog.filter((item) => item.currentStock <= (item.reorderPoint || 0));

    if (!lowStockItems.length) {
      return res.status(200).json({ data: [], summary: { totalQty: 0, totalValue: 0, count: 0 } });
    }

    const generated = [];
    for (const item of lowStockItems) {
      const supplierName = item.category ? `${item.category} Supply Co.` : 'General Supply Co.';
      const created = await upsertPurchaseOrderFromStock(item, supplierName);
      if (created) {
        generated.push({ ...created, sku: item.sku, supplierName, productName: item.productName });
      }
    }

    const data = await getPurchaseOrdersFromDb();
    const summary = data.reduce((acc, item) => {
      acc.totalQty += Number(item.orderedQuantity || 0);
      acc.totalValue += Number(item.orderedQuantity || 0) * (Number(item.currentStock || 0) || 1);
      acc.count += 1;
      return acc;
    }, { totalQty: 0, totalValue: 0, count: 0 });

    res.status(201).json({ data, summary, generated });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate purchase orders', details: String(error.message || error) });
  }
});

app.post('/api/purchase-orders/:poNumber/approve', async (req, res) => {
  try {
    const { poNumber } = req.params;
    const result = await query(
      `UPDATE purchase_orders SET status = 'Approved', approved_at = COALESCE(approved_at, NOW()), sent_at = COALESCE(sent_at, NOW()), updated_at = NOW() WHERE po_number = $1 RETURNING *`,
      [poNumber]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    await syncPurchaseOrderStatuses();
    res.json({ data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to approve purchase order', details: String(error.message || error) });
  }
});

app.post('/api/purchase-orders/:poNumber/cancel', async (req, res) => {
  try {
    const { poNumber } = req.params;
    const result = await query(
      `UPDATE purchase_orders SET status = 'Cancelled', cancelled_at = COALESCE(cancelled_at, NOW()), updated_at = NOW() WHERE po_number = $1 RETURNING *`,
      [poNumber]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    await syncPurchaseOrderStatuses();
    res.json({ data: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to cancel purchase order', details: String(error.message || error) });
  }
});

app.post('/api/purchase-orders/:poNumber/receive', async (req, res) => {
  try {
    const { poNumber } = req.params;
    const quantity = Number(req.body?.quantity || 0);
    if (!quantity || quantity <= 0) {
      return res.status(400).json({ error: 'A positive quantity is required' });
    }

    const result = await receiveGoodsAgainstPo(poNumber, quantity);
    if (!result) {
      return res.status(404).json({ error: 'Purchase order not found' });
    }

    res.json({ data: result });
  } catch (error) {
    res.status(500).json({ error: 'Failed to receive goods', details: String(error.message || error) });
  }
});

app.get('/api/analytics/demand-anomalies', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildDemandAnomalies(catalog);
    res.json({ data, count: data.length });
  } catch (error) {
    res.status(500).json({ error: 'Failed to detect demand anomalies', details: String(error.message || error) });
  }
});

app.get('/api/analytics/product-classification', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildProductClassification(catalog);
    const summary = data.reduce((acc, item) => {
      acc[item.classification] = (acc[item.classification] || 0) + 1;
      return acc;
    }, {});
    res.json({ data, summary });
  } catch (error) {
    res.status(500).json({ error: 'Failed to classify products', details: String(error.message || error) });
  }
});

app.get('/api/analytics/return-analytics', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const result = buildReturnAnalytics(catalog);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to build return analytics', details: String(error.message || error) });
  }
});

app.get('/api/forecast/multi-warehouse', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildMultiWarehouseForecast(catalog);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate multi-warehouse forecasts', details: String(error.message || error) });
  }
});

app.get('/api/forecast/confidence', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildForecastConfidencePanel(catalog);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate forecast confidence panel', details: String(error.message || error) });
  }
});

app.get('/api/alerts/notifications', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const result = buildNotificationAlerts(catalog);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate notification alerts', details: String(error.message || error) });
  }
});

app.get('/api/kpi/scorecards', async (_req, res) => {
  try {
    const catalog = await getCatalogItems();
    const data = buildKpiScorecards(catalog);
    res.json({ data });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate KPI scorecards', details: String(error.message || error) });
  }
});

app.listen(PORT, () => {
  console.log(`API service running on port ${PORT}`);
});