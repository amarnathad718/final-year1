import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

const emptyForm = {
  sku: '',
  productName: '',
  category: 'General Merchandise',
  currentStock: 0,
  reorderPoint: 0,
  safetyStock: 0,
  leadTimeDays: 0,
  unitVolume: 0.01,
  unitWeight: 0.1
};

const CATEGORY_OPTIONS = [
  'General Merchandise',
  'Accessories',
  'Peripherals',
  'Office',
  'Electronics'
];

const BASE_PRODUCT_OPTIONS = [
  'Wireless Mouse',
  'Mechanical Keyboard',
  'USB-C Hub',
  'Laptop Stand',
  'Small USB Cables',
  'Wireless Keyboard',
  'Laptop Stand Pro',
  'Bluetooth Speaker'
];

const PRODUCT_OPTIONS_BY_CATEGORY = {
  'General Merchandise': BASE_PRODUCT_OPTIONS,
  Accessories: ['Wireless Mouse', 'Mechanical Keyboard', 'Small USB Cables', 'USB Cable', 'Webcam Cover'],
  Peripherals: ['USB-C Hub', 'Wireless Keyboard', 'External SSD', 'Docking Station', 'HDMI Adapter'],
  Office: ['Laptop Stand', 'Laptop Stand Pro', 'Desk Organizer', 'Ergonomic Chair', 'Standing Desk Mat'],
  Electronics: ['Bluetooth Speaker', 'Noise Cancelling Headphones', 'Smart Plug', 'Tablet']
};

const DISPLAY_LIMITS = {
  inventoryHealth: 12,
  warehouseLayout: 12,
  slotting: 6,
  restock: 6,
  catalogItems: 40,
  demandAnomalies: 12,
  productClassification: 25,
  returnCategories: 8
};

async function apiGet(path) {
  const response = await fetch(`${API_BASE_URL}${path}`);
  if (!response.ok) {
    throw new Error(`Failed request for ${path}`);
  }
  return response.json();
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  if (!response.ok) {
    let message = `Failed request for ${path}`;
    try {
      const body = await response.json();
      message = body.error || body.details || message;
    } catch {
      // Ignore JSON parse failure for empty responses.
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

function StatCard({ title, value, subtitle }) {
  return (
    <div className="card">
      <p className="text-sm text-slate-500">{title}</p>
      <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
    </div>
  );
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isNightMode, setIsNightMode] = useState(() => {
    const stored = localStorage.getItem('themeMode');
    if (stored === 'night') return true;
    if (stored === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [forecasts, setForecasts] = useState([]);
  const [inventoryHealth, setInventoryHealth] = useState([]);
  const [lowStockAlerts, setLowStockAlerts] = useState([]);
  const [warehouseLayout, setWarehouseLayout] = useState([]);
  const [slotting, setSlotting] = useState([]);
  const [utilization, setUtilization] = useState([]);
  const [salesTrends, setSalesTrends] = useState([]);
  const [capacity, setCapacity] = useState([]);
  const [restock, setRestock] = useState([]);
  const [catalogItems, setCatalogItems] = useState([]);
  const [demandAnomalies, setDemandAnomalies] = useState([]);
  const [productClassification, setProductClassification] = useState([]);
  const [returnAnalytics, setReturnAnalytics] = useState(null);
  const [multiWarehouseForecast, setMultiWarehouseForecast] = useState([]);
  const [notificationAlerts, setNotificationAlerts] = useState([]);
  const [notificationSummary, setNotificationSummary] = useState({ total: 0, critical: 0, high: 0, medium: 0 });
  const [supplierManagement, setSupplierManagement] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [purchaseOrderForm, setPurchaseOrderForm] = useState({
    poNumber: '',
    sku: '',
    productName: '',
    supplierName: '',
    orderedQuantity: 50,
    receivedQuantity: 0,
    status: 'Pending',
    expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  });
  const [receiveQuantities, setReceiveQuantities] = useState({});
  const [purchaseOrderError, setPurchaseOrderError] = useState('');
  const [purchaseOrderLoading, setPurchaseOrderLoading] = useState(false);
  const [forecastConfidence, setForecastConfidence] = useState([]);
  const [kpiScorecards, setKpiScorecards] = useState([]);
  const [catalogForm, setCatalogForm] = useState(emptyForm);
  const [editingSku, setEditingSku] = useState('');
  const [lastChangedSku, setLastChangedSku] = useState(() => localStorage.getItem('lastChangedSku') || '');
  const [catalogActionError, setCatalogActionError] = useState('');
  const [catalogActionLoading, setCatalogActionLoading] = useState(false);

  async function refreshDashboardData() {
    const [
      forecastRes,
      inventoryRes,
      layoutRes,
      slottingRes,
      utilizationRes,
      salesRes,
      capacityRes,
      restockRes,
      catalogRes,
      anomaliesRes,
      classificationRes,
      returnRes,
      multiWhRes,
      notificationsRes,
      supplierRes,
      purchaseOrdersRes,
      forecastConfidenceRes,
      kpiRes
    ] = await Promise.all([
      apiGet('/api/forecast/latest'),
      apiGet('/api/inventory/health'),
      apiGet('/api/warehouse/layout'),
      apiGet('/api/warehouse/slotting/recommendations'),
      apiGet('/api/analytics/utilization'),
      apiGet('/api/analytics/sales-trends'),
      apiGet('/api/capacity/prediction'),
      apiGet('/api/suppliers/restock-plan'),
      apiGet('/api/catalog/items'),
      apiGet('/api/analytics/demand-anomalies'),
      apiGet('/api/analytics/product-classification'),
      apiGet('/api/analytics/return-analytics'),
      apiGet('/api/forecast/multi-warehouse'),
      apiGet('/api/alerts/notifications'),
      apiGet('/api/suppliers/management'),
      apiGet('/api/purchase-orders'),
      apiGet('/api/forecast/confidence'),
      apiGet('/api/kpi/scorecards')
    ]);

    setForecasts(forecastRes.data || []);
    setInventoryHealth(inventoryRes.data || []);
    setLowStockAlerts(inventoryRes.lowStockAlerts || []);
    setWarehouseLayout(layoutRes.data || []);
    setSlotting(slottingRes.data || []);
    setUtilization(utilizationRes.data || []);
    setSalesTrends(salesRes.data || []);
    setCapacity(capacityRes.data || []);
    setRestock(restockRes.data || []);
    setCatalogItems(catalogRes.data || []);
    setDemandAnomalies(anomaliesRes.data || []);
    setProductClassification(classificationRes.data || []);
    setReturnAnalytics(returnRes || null);
    setMultiWarehouseForecast(multiWhRes.data || []);
    setNotificationAlerts(notificationsRes.data || []);
    setNotificationSummary(notificationsRes.summary || { total: 0, critical: 0, high: 0, medium: 0 });
    setSupplierManagement(supplierRes.data || []);
    setPurchaseOrders(purchaseOrdersRes.data || []);
    setForecastConfidence(forecastConfidenceRes.data || []);
    setKpiScorecards(kpiRes.data || []);
  }

  useEffect(() => {
    let mounted = true;

    async function loadDashboard() {
      try {
        const [
          forecastRes,
          inventoryRes,
          layoutRes,
          slottingRes,
          utilizationRes,
          salesRes,
          capacityRes,
          restockRes,
          catalogRes,
          anomaliesRes,
          classificationRes,
          returnRes,
          multiWhRes,
          notificationsRes,
          supplierRes,
          purchaseOrdersRes,
          forecastConfidenceRes,
          kpiRes
        ] = await Promise.all([
          apiGet('/api/forecast/latest'),
          apiGet('/api/inventory/health'),
          apiGet('/api/warehouse/layout'),
          apiGet('/api/warehouse/slotting/recommendations'),
          apiGet('/api/analytics/utilization'),
          apiGet('/api/analytics/sales-trends'),
          apiGet('/api/capacity/prediction'),
          apiGet('/api/suppliers/restock-plan'),
          apiGet('/api/catalog/items'),
          apiGet('/api/analytics/demand-anomalies'),
          apiGet('/api/analytics/product-classification'),
          apiGet('/api/analytics/return-analytics'),
          apiGet('/api/forecast/multi-warehouse'),
          apiGet('/api/alerts/notifications'),
          apiGet('/api/suppliers/management'),
          apiGet('/api/purchase-orders'),
          apiGet('/api/forecast/confidence'),
          apiGet('/api/kpi/scorecards')
        ]);

        if (!mounted) return;

        setForecasts(forecastRes.data || []);
        setInventoryHealth(inventoryRes.data || []);
        setLowStockAlerts(inventoryRes.lowStockAlerts || []);
        setWarehouseLayout(layoutRes.data || []);
        setSlotting(slottingRes.data || []);
        setUtilization(utilizationRes.data || []);
        setSalesTrends(salesRes.data || []);
        setCapacity(capacityRes.data || []);
        setRestock(restockRes.data || []);
        setCatalogItems(catalogRes.data || []);
        setDemandAnomalies(anomaliesRes.data || []);
        setProductClassification(classificationRes.data || []);
        setReturnAnalytics(returnRes || null);
        setMultiWarehouseForecast(multiWhRes.data || []);
        setNotificationAlerts(notificationsRes.data || []);
        setNotificationSummary(notificationsRes.summary || { total: 0, critical: 0, high: 0, medium: 0 });
        setSupplierManagement(supplierRes.data || []);
        setPurchaseOrders(purchaseOrdersRes.data || []);
        setForecastConfidence(forecastConfidenceRes.data || []);
        setKpiScorecards(kpiRes.data || []);
      } catch (err) {
        if (mounted) {
          setError(err.message || 'Failed to load dashboard data');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    loadDashboard();
    return () => {
      mounted = false;
    };
  }, []);

  function handleStartServicesClick() {
    // Trigger registered protocol handler which should run start-local.ps1
    window.location.href = 'aisupplychain://start';
    setTimeout(() => {
      // attempt reload after a short delay to allow services to come up
      window.location.reload();
    }, 8000);
  }

  useEffect(() => {
    localStorage.setItem('themeMode', isNightMode ? 'night' : 'light');
  }, [isNightMode]);

  const stats = useMemo(() => {
    const avgForecast = forecasts.length
      ? Math.round(forecasts.reduce((sum, item) => sum + Number(item.predictedDemand || 0), 0) / forecasts.length)
      : 0;

    const totalOccupancy = warehouseLayout.reduce(
      (acc, item) => {
        acc.occupied += Number(item.occupiedUnits || 0);
        acc.capacity += Number(item.capacityUnits || 0);
        return acc;
      },
      { occupied: 0, capacity: 0 }
    );

    const occupancyPct = totalOccupancy.capacity
      ? Math.round((totalOccupancy.occupied / totalOccupancy.capacity) * 100)
      : 0;

    return {
      avgForecast,
      lowStockCount: lowStockAlerts.length,
      occupancyPct,
      openRestockPlans: restock.length
    };
  }, [forecasts, warehouseLayout, lowStockAlerts, restock]);

  const productNameOptions = useMemo(() => {
    const selectedCategory = catalogForm.category || 'General Merchandise';
    const defaults = PRODUCT_OPTIONS_BY_CATEGORY[selectedCategory] || [];
    const fromCatalog = catalogItems
      .filter((item) => (item.category || 'General Merchandise') === selectedCategory)
      .map((item) => item.productName)
      .filter(Boolean);

    const merged = Array.from(new Set([...BASE_PRODUCT_OPTIONS, ...defaults, ...fromCatalog]));
    if (catalogForm.productName && !merged.includes(catalogForm.productName)) {
      merged.push(catalogForm.productName);
    }
    return merged.sort((left, right) => left.localeCompare(right));
  }, [catalogForm.category, catalogForm.productName, catalogItems]);

  const forecastChartData = useMemo(() => {
    if (!forecasts.length) return [];

    const normalized = forecasts.map((item) => ({
      ...item,
      predictedDemand: Math.max(1, Number(item.predictedDemand || 0)),
      confidenceHigh: Math.max(1, Number(item.confidenceHigh || 0))
    }));

    const maxVisible = 8;
    const top = normalized.slice(0, maxVisible);

    if (lastChangedSku && !top.some((item) => item.sku === lastChangedSku)) {
      const changed = normalized.find((item) => item.sku === lastChangedSku);
      if (changed) {
        top[top.length - 1] = changed;
      }
    }

    return top;
  }, [forecasts, lastChangedSku]);

  const visibleInventoryHealth = useMemo(
    () => inventoryHealth.slice(0, DISPLAY_LIMITS.inventoryHealth),
    [inventoryHealth]
  );

  const visibleWarehouseLayout = useMemo(
    () => warehouseLayout.slice(0, DISPLAY_LIMITS.warehouseLayout),
    [warehouseLayout]
  );

  const visibleSlotting = useMemo(
    () => slotting.slice(0, DISPLAY_LIMITS.slotting),
    [slotting]
  );

  const visibleRestock = useMemo(
    () => restock.slice(0, DISPLAY_LIMITS.restock),
    [restock]
  );

  const visibleCatalogItems = useMemo(
    () => {
      const ordered = [...catalogItems];
      if (lastChangedSku) {
        ordered.sort((left, right) => {
          if (left.sku === lastChangedSku) return -1;
          if (right.sku === lastChangedSku) return 1;
          return left.sku.localeCompare(right.sku);
        });
      } else {
        ordered.sort((left, right) => left.sku.localeCompare(right.sku));
      }

      return ordered.slice(0, DISPLAY_LIMITS.catalogItems);
    },
    [catalogItems, lastChangedSku]
  );

  const visibleDemandAnomalies = useMemo(
    () => demandAnomalies.slice(0, DISPLAY_LIMITS.demandAnomalies),
    [demandAnomalies]
  );

  const visibleProductClassification = useMemo(
    () => productClassification.slice(0, DISPLAY_LIMITS.productClassification),
    [productClassification]
  );

  const visibleReturnCategories = useMemo(
    () => (returnAnalytics?.categories || []).slice(0, DISPLAY_LIMITS.returnCategories),
    [returnAnalytics]
  );

  function resetCatalogForm() {
    setCatalogForm(emptyForm);
    setEditingSku('');
    setCatalogActionError('');
  }

  function startEditCatalogItem(item) {
    setEditingSku(item.sku);
    setCatalogForm({
      sku: item.sku,
      productName: item.productName,
      category: item.category || 'General Merchandise',
      currentStock: item.currentStock,
      reorderPoint: item.reorderPoint,
      safetyStock: item.safetyStock,
      leadTimeDays: item.leadTimeDays,
      unitVolume: item.unitVolume ?? 0.01,
      unitWeight: item.unitWeight ?? 0.1
    });
    setCatalogActionError('');
  }

  async function handleCatalogSubmit(event) {
    event.preventDefault();
    setCatalogActionLoading(true);
    setCatalogActionError('');

    try {
      const method = editingSku ? 'PUT' : 'POST';
      const path = editingSku ? `/api/catalog/items/${editingSku}` : '/api/catalog/items';

      const response = await apiRequest(path, {
        method,
        body: JSON.stringify({
          ...catalogForm,
          currentStock: Number(catalogForm.currentStock),
          reorderPoint: Number(catalogForm.reorderPoint),
          safetyStock: Number(catalogForm.safetyStock),
          leadTimeDays: Number(catalogForm.leadTimeDays),
          unitVolume: Number(catalogForm.unitVolume),
          unitWeight: Number(catalogForm.unitWeight)
        })
      });

      const changedSku = String(response?.data?.sku || catalogForm.sku || '').trim().toUpperCase();
      if (changedSku) {
        setLastChangedSku(changedSku);
        localStorage.setItem('lastChangedSku', changedSku);
      }

      await refreshDashboardData();
      resetCatalogForm();
    } catch (err) {
      setCatalogActionError(err.message || 'Failed to save catalog item');
    } finally {
      setCatalogActionLoading(false);
    }
  }

  async function handleDeleteCatalogItem(sku) {
    setCatalogActionLoading(true);
    setCatalogActionError('');

    try {
      await apiRequest(`/api/catalog/items/${sku}`, { method: 'DELETE' });
      await refreshDashboardData();
      if (lastChangedSku === sku) {
        setLastChangedSku('');
        localStorage.removeItem('lastChangedSku');
      }
      if (editingSku === sku) {
        resetCatalogForm();
      }
    } catch (err) {
      setCatalogActionError(err.message || 'Failed to delete catalog item');
    } finally {
      setCatalogActionLoading(false);
    }
  }

  function handleFormChange(event) {
    const { name, value } = event.target;
    setCatalogForm((current) => ({
      ...current,
      [name]: value
    }));
  }

  function handlePurchaseOrderFormChange(event) {
    const { name, value } = event.target;
    setPurchaseOrderForm((current) => ({
      ...current,
      [name]: value
    }));
  }

  async function handleCreatePurchaseOrder(event) {
    event.preventDefault();
    setPurchaseOrderLoading(true);
    setPurchaseOrderError('');

    try {
      const payload = {
        ...purchaseOrderForm,
        sku: String(purchaseOrderForm.sku || '').trim().toUpperCase(),
        productName: String(purchaseOrderForm.productName || '').trim(),
        supplierName: String(purchaseOrderForm.supplierName || '').trim(),
        orderedQuantity: Number(purchaseOrderForm.orderedQuantity || 0),
        receivedQuantity: Number(purchaseOrderForm.receivedQuantity || 0),
        status: String(purchaseOrderForm.status || 'Pending').trim()
      };

      if (!payload.sku || !payload.supplierName) {
        throw new Error('SKU and supplier name are required');
      }

      await apiRequest('/api/purchase-orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      setPurchaseOrderForm({
        poNumber: '',
        sku: '',
        productName: '',
        supplierName: '',
        orderedQuantity: 50,
        receivedQuantity: 0,
        status: 'Pending',
        expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
      });
      await refreshDashboardData();
    } catch (err) {
      setPurchaseOrderError(err.message || 'Failed to add purchase order');
    } finally {
      setPurchaseOrderLoading(false);
    }
  }

  async function handleApprovePurchaseOrder(poNumber) {
    try {
      setPurchaseOrderError('');
      await apiRequest(`/api/purchase-orders/${poNumber}/approve`, { method: 'POST' });
      await refreshDashboardData();
    } catch (err) {
      setPurchaseOrderError(err.message || 'Failed to approve purchase order');
    }
  }

  async function handleCancelPurchaseOrder(poNumber) {
    try {
      setPurchaseOrderError('');
      await apiRequest(`/api/purchase-orders/${poNumber}/cancel`, { method: 'POST' });
      await refreshDashboardData();
    } catch (err) {
      setPurchaseOrderError(err.message || 'Failed to cancel purchase order');
    }
  }

  async function handleReceivePurchaseOrder(poNumber) {
    try {
      setPurchaseOrderError('');
      const quantity = Number(receiveQuantities[poNumber] || 0);
      if (!quantity || quantity <= 0) {
        throw new Error('Enter a positive quantity before receiving goods');
      }

      await apiRequest(`/api/purchase-orders/${poNumber}/receive`, {
        method: 'POST',
        body: JSON.stringify({ quantity })
      });

      setReceiveQuantities((current) => ({ ...current, [poNumber]: 0 }));
      await refreshDashboardData();
    } catch (err) {
      setPurchaseOrderError(err.message || 'Failed to receive goods');
    }
  }

  if (loading) {
    return <div className="p-6 text-slate-700">Loading AI supply chain dashboard...</div>;
  }

  if (error) {
    return <div className="p-6 text-red-600">{error}</div>;
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-xl w-full text-center">
          <h2 className="text-2xl font-semibold mb-2">Services are not running</h2>
          <p className="text-sm text-slate-600 mb-4">The dashboard cannot reach the local API. You can start the local project services now and retry.</p>
          <div className="flex gap-3 justify-center">
            <button onClick={handleStartServicesClick} className="px-4 py-2 bg-indigo-600 text-white rounded">Start services</button>
            <button onClick={() => window.location.reload()} className="px-4 py-2 border rounded">Retry now</button>
          </div>
          <p className="mt-4 text-xs text-slate-500">If you haven't registered the local protocol yet, run <strong>register-protocol.ps1</strong> once in the project root.</p>
        </div>
      </div>
    );
  }

  return (
    <main className={`min-h-screen p-6 transition-colors duration-300 ${isNightMode ? 'theme-dark bg-slate-950' : 'bg-slate-50'}`}>
      <header className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">AI-Powered Inventory & Warehouse Optimization</h1>
            <p className="text-sm text-slate-600">
              Unified forecasting, inventory control, warehouse slotting, and capacity intelligence.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsNightMode((current) => !current)}
            className="group rounded-full border border-slate-300 bg-white px-2 py-2 text-slate-700 shadow-sm transition-colors hover:bg-slate-100"
            aria-label={isNightMode ? 'Switch to light mode' : 'Switch to night mode'}
            title={isNightMode ? 'Switch to light mode' : 'Switch to night mode'}
          >
            <span className="relative inline-flex h-7 w-14 items-center rounded-full bg-slate-200 px-1 transition-colors group-hover:bg-slate-300">
              <span className={`absolute text-xs transition-opacity ${isNightMode ? 'left-2 opacity-100' : 'left-2 opacity-30'}`} aria-hidden="true">☾</span>
              <span className={`absolute text-xs transition-opacity ${isNightMode ? 'right-2 opacity-30' : 'right-2 opacity-100'}`} aria-hidden="true">☀</span>
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${isNightMode ? 'translate-x-0' : 'translate-x-7'}`}
                aria-hidden="true"
              />
            </span>
          </button>
        </div>
      </header>

      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Avg Predicted Demand (30d)" value={stats.avgForecast} subtitle="Per SKU" />
        <StatCard title="Low Stock Alerts" value={stats.lowStockCount} subtitle="Immediate action required" />
        <StatCard title="Warehouse Occupancy" value={`${stats.occupancyPct}%`} subtitle="Current space usage" />
        <StatCard title="Restock Plans" value={stats.openRestockPlans} subtitle="Supplier recommendations" />
      </section>

      <section className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {kpiScorecards.map((kpi) => (
          <div key={kpi.id} className="card">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-800">{kpi.title}</p>
                <p className="text-xs text-slate-500">Target: {kpi.targetLabel}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                kpi.status === 'on-track' ? 'bg-emerald-100 text-emerald-700' :
                kpi.status === 'at-risk' ? 'bg-amber-100 text-amber-700' :
                'bg-rose-100 text-rose-700'
              }`}>{kpi.status}</span>
            </div>

            <div className="mb-2 flex items-end justify-between gap-2">
              <p className="text-2xl font-bold text-slate-900">{kpi.value}{kpi.unit}</p>
              <p className={`text-xs font-semibold ${kpi.direction === 'up' ? 'text-emerald-600' : 'text-rose-600'}`}>
                {kpi.direction === 'up' ? '▲' : '▼'} {Math.abs(kpi.weeklyTrendPct)}% this week
              </p>
            </div>

            <div className="h-2 rounded-full bg-slate-200">
              <div
                className={`h-2 rounded-full ${kpi.progressPct >= 100 ? 'bg-emerald-500' : kpi.progressPct >= 90 ? 'bg-amber-500' : 'bg-rose-500'}`}
                style={{ width: `${Math.min(100, kpi.progressPct)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">{kpi.subtitle}</p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Demand Forecasting</h2>
          <p className="mb-3 text-xs text-slate-500">Predicted SKU demand with confidence interval.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={forecastChartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="sku" />
                <YAxis scale="log" domain={['dataMin', 'dataMax']} allowDataOverflow />
                <Tooltip />
                <Legend />
                <Bar dataKey="predictedDemand" fill="#0ea5e9" />
                <Bar dataKey="confidenceHigh" fill="#93c5fd" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Sales Trend Analytics</h2>
          <p className="mb-3 text-xs text-slate-500">Orders and gross sales by month.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={salesTrends}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis yAxisId="left" />
                <YAxis yAxisId="right" orientation="right" />
                <Tooltip />
                <Legend />
                <Line yAxisId="left" type="monotone" dataKey="totalOrders" stroke="#0f766e" strokeWidth={2} />
                <Line yAxisId="right" type="monotone" dataKey="grossSales" stroke="#f97316" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Space Utilization Analytics</h2>
          <p className="mb-3 text-xs text-slate-500">Utilized vs dead space percentage.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={utilization}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Area type="monotone" dataKey="utilizedCapacityPct" stackId="1" stroke="#6366f1" fill="#818cf8" />
                <Area type="monotone" dataKey="deadSpacePct" stackId="1" stroke="#dc2626" fill="#fca5a5" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Storage Capacity Prediction</h2>
          <p className="mb-3 text-xs text-slate-500">Projected utilization based on forecasted inflow.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={capacity}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="projectedUtilizationPct" stroke="#7c3aed" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Inventory Optimization</h2>
          <p className="mb-3 text-xs text-slate-500">Current stock vs reorder point. Displaying {Math.min(inventoryHealth.length, DISPLAY_LIMITS.inventoryHealth)} of {inventoryHealth.length} items.</p>
          <div className="space-y-2 text-sm">
            {visibleInventoryHealth.map((item) => (
              <div key={item.sku} className="rounded-lg border border-slate-200 p-2">
                <p className="font-medium text-slate-800">{item.sku} - {item.productName}</p>
                <p className="text-slate-600">Stock: {item.currentStock} | ROP: {item.reorderPoint} | Safety: {item.safetyStock}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Warehouse Layout View</h2>
          <p className="mb-3 text-xs text-slate-500">Rack/bin occupancy snapshot. Displaying {Math.min(warehouseLayout.length, DISPLAY_LIMITS.warehouseLayout)} of {warehouseLayout.length} bins.</p>
          <div className="space-y-2 text-sm">
            {visibleWarehouseLayout.map((item) => (
              <div key={item.bin} className="rounded-lg border border-slate-200 p-2">
                <p className="font-medium text-slate-800">{item.zone} / {item.rack} / {item.bin}</p>
                <p className="text-slate-600">{item.occupiedUnits} / {item.capacityUnits} units | SKU: {item.sku}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Optimization Recommendations</h2>
          <p className="mb-3 text-xs text-slate-500">Slotting and supplier restock actions. Showing top {DISPLAY_LIMITS.slotting} + {DISPLAY_LIMITS.restock}.</p>
          <div className="mb-3 space-y-2 text-sm">
            {visibleSlotting.map((item, index) => (
              <div key={`${item.sku}-${index}`} className="rounded-lg border border-slate-200 p-2">
                <p className="font-medium text-slate-800">{item.sku} → {item.recommendedBin || item.recommended_zone || 'Zone A'}</p>
                <p className="text-slate-600">{item.reason}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2 text-sm">
            {visibleRestock.map((item, index) => (
              <div key={`${item.sku}-${index}`} className="rounded-lg border border-slate-200 p-2">
                <p className="font-medium text-slate-800">{item.supplier} - {item.sku}</p>
                <p className="text-slate-600">Order {item.recommendedOrderQty} on {item.recommendedOrderDate}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.1fr_1.9fr]">
        <div className="card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Catalog Manager</h2>
              <p className="mb-3 text-xs text-slate-500">Add, edit, and delete inventory items directly from the dashboard.</p>
            </div>
            {editingSku ? (
              <button
                type="button"
                onClick={resetCatalogForm}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"
              >
                Cancel Edit
              </button>
            ) : null}
          </div>

          <form onSubmit={handleCatalogSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-sm text-slate-600">
              SKU
              <input name="sku" value={catalogForm.sku} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-600">
              Product Name
              <select name="productName" value={catalogForm.productName} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2">
                <option value="">Select Product</option>
                {productNameOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-600">
              Category
              <select name="category" value={catalogForm.category} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2">
                {CATEGORY_OPTIONS.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-600">
              Current Stock
              <input name="currentStock" type="number" value={catalogForm.currentStock} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-600">
              Reorder Point
              <input name="reorderPoint" type="number" value={catalogForm.reorderPoint} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-600">
              Safety Stock
              <input name="safetyStock" type="number" value={catalogForm.safetyStock} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-600">
              Lead Time Days
              <input name="leadTimeDays" type="number" value={catalogForm.leadTimeDays} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-600">
              Unit Volume
              <input name="unitVolume" type="number" step="0.0001" value={catalogForm.unitVolume} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm text-slate-600 sm:col-span-2">
              Unit Weight
              <input name="unitWeight" type="number" step="0.0001" value={catalogForm.unitWeight} onChange={handleFormChange} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>

            {catalogActionError ? <p className="sm:col-span-2 text-sm text-red-600">{catalogActionError}</p> : null}

            <div className="sm:col-span-2 flex gap-3">
              <button
                type="submit"
                disabled={catalogActionLoading}
                className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              >
                {editingSku ? 'Save Changes' : 'Add Item'}
              </button>
              <button
                type="button"
                onClick={resetCatalogForm}
                disabled={catalogActionLoading}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-60"
              >
                Reset
              </button>
            </div>
          </form>
        </div>

        <div className="card overflow-hidden">
          <h2 className="text-lg font-semibold text-slate-900">Managed Inventory Items</h2>
          <p className="mb-3 text-xs text-slate-500">Operational CRUD view for your product catalog and inventory settings. Displaying {Math.min(catalogItems.length, DISPLAY_LIMITS.catalogItems)} of {catalogItems.length} items.</p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">SKU</th>
                  <th className="px-3 py-2 font-medium">Product</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 font-medium">Stock</th>
                  <th className="px-3 py-2 font-medium">ROP</th>
                  <th className="px-3 py-2 font-medium">Lead Time</th>
                  <th className="px-3 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleCatalogItems.map((item) => (
                  <tr key={item.sku} className="border-t border-slate-200">
                    <td className="px-3 py-2 font-medium text-slate-900">{item.sku}</td>
                    <td className="px-3 py-2 text-slate-700">{item.productName}</td>
                    <td className="px-3 py-2 text-slate-700">{item.category}</td>
                    <td className="px-3 py-2 text-slate-700">{item.currentStock}</td>
                    <td className="px-3 py-2 text-slate-700">{item.reorderPoint}</td>
                    <td className="px-3 py-2 text-slate-700">{item.leadTimeDays} days</td>
                    <td className="px-3 py-2">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => startEditCatalogItem(item)}
                          className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCatalogItem(item.sku)}
                          className="rounded-md bg-red-600 px-3 py-1 text-xs font-medium text-white"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Demand Anomaly Detection + Product Classification */}
      <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Demand Anomaly Detection</h2>
          <p className="mb-3 text-xs text-slate-500">Unusual stock spikes, supplier risks, and suspicious inventory movements. Displaying {Math.min(demandAnomalies.length, DISPLAY_LIMITS.demandAnomalies)} of {demandAnomalies.length} anomalies.</p>
          {demandAnomalies.length === 0 ? (
            <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700">&#10003; No anomalies detected across all SKUs.</p>
          ) : (
            <div className="space-y-2">
              {visibleDemandAnomalies.map((anomaly) => (
                <div
                  key={anomaly.sku}
                  className={`rounded-lg border p-3 ${
                    anomaly.severity === 'critical' ? 'border-red-300 bg-red-50' :
                    anomaly.severity === 'high' ? 'border-orange-300 bg-orange-50' :
                    'border-yellow-300 bg-yellow-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{anomaly.sku} &mdash; {anomaly.productName}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold uppercase ${
                      anomaly.severity === 'critical' ? 'bg-red-600 text-white' :
                      anomaly.severity === 'high' ? 'bg-orange-500 text-white' :
                      'bg-yellow-400 text-slate-900'
                    }`}>{anomaly.severity}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-700">{anomaly.description}</p>
                  <p className="mt-0.5 text-xs text-slate-500">&#8594; {anomaly.recommendation}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Product Classification</h2>
          <p className="mb-3 text-xs text-slate-500">SKU movement analysis: fast-moving, slow-moving, dead stock, seasonal. Displaying {Math.min(productClassification.length, DISPLAY_LIMITS.productClassification)} of {productClassification.length} SKUs.</p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">SKU</th>
                  <th className="px-3 py-2 font-medium">Product</th>
                  <th className="px-3 py-2 font-medium">Class</th>
                  <th className="px-3 py-2 font-medium">Turnover</th>
                  <th className="px-3 py-2 font-medium">Coverage</th>
                </tr>
              </thead>
              <tbody>
                {visibleProductClassification.map((item) => (
                  <tr key={item.sku} className="border-t border-slate-200">
                    <td className="px-3 py-2 font-medium text-slate-900">{item.sku}</td>
                    <td className="px-3 py-2 text-slate-700">{item.productName}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        item.classification === 'fast_moving' ? 'bg-green-100 text-green-800' :
                        item.classification === 'slow_moving' ? 'bg-yellow-100 text-yellow-800' :
                        item.classification === 'dead_stock' ? 'bg-red-100 text-red-800' :
                        item.classification === 'seasonal' ? 'bg-blue-100 text-blue-800' :
                        item.classification === 'out_of_stock' ? 'bg-red-700 text-white' :
                        'bg-slate-100 text-slate-700'
                      }`}>{item.classLabel}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{item.turnoverRatio}x</td>
                    <td className="px-3 py-2 text-slate-700">{item.coverageDays}d</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {productClassification.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.entries(
                productClassification.reduce((acc, i) => {
                  acc[i.classLabel] = (acc[i.classLabel] || 0) + 1;
                  return acc;
                }, {})
              ).map(([label, count]) => (
                <span key={label} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
                  {label}: {count}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Return & Cancellation Analytics */}
      <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1fr_2fr]">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Return &amp; Cancellation Analytics</h2>
          <p className="mb-3 text-xs text-slate-500">Estimated return rates, cancellation volume, and financial impact per category.</p>
          {returnAnalytics && (
            <>
              <div className="mb-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-slate-50 p-2">
                  <p className="text-xs text-slate-500">Monthly Returns</p>
                  <p className="text-lg font-bold text-slate-900">{returnAnalytics.summary.totalMonthlyReturns.toLocaleString()}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <p className="text-xs text-slate-500">Financial Impact</p>
                  <p className="text-lg font-bold text-slate-900">${returnAnalytics.summary.totalFinancialImpact.toLocaleString()}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <p className="text-xs text-slate-500">Return Rate</p>
                  <p className="text-lg font-bold text-slate-900">{returnAnalytics.summary.overallReturnRate}%</p>
                </div>
              </div>
              <div className="space-y-2 text-sm">
                {visibleReturnCategories.map((cat) => (
                  <div key={cat.category} className="rounded-lg border border-slate-200 p-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-800">{cat.category}</span>
                      <span className="text-xs text-slate-500">{cat.returnRate}% return rate</span>
                    </div>
                    <p className="text-slate-600">{cat.estimatedMonthlyReturns} returns/mo &middot; ${cat.financialImpact.toLocaleString()} impact</p>
                    <p className="text-xs text-slate-500">{cat.topReason}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Returns &amp; Cancellations Trend</h2>
          <p className="mb-3 text-xs text-slate-500">Monthly return and cancellation volume over the past 6 months.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={returnAnalytics?.trend || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="returns" stroke="#ef4444" strokeWidth={2} name="Returns" />
                <Line type="monotone" dataKey="cancellations" stroke="#f97316" strokeWidth={2} name="Cancellations" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Multi-Warehouse Forecasting */}
      <section className="mt-4">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Multi-Warehouse Demand Forecasting</h2>
          <p className="mb-4 text-xs text-slate-500">Predicted 30-day demand split by regional warehouse hub (North / South / West).</p>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {multiWarehouseForecast.map((wh) => (
              <div key={wh.id} className="rounded-lg border border-slate-200 p-3">
                <p className="font-semibold text-slate-900">{wh.name}</p>
                <p className="text-xs text-slate-500">{wh.city} &middot; {wh.region} Region</p>
                <p className="mt-2 text-2xl font-bold text-sky-700">{wh.totalPredictedDemand.toLocaleString()}</p>
                <p className="text-xs text-slate-500">units predicted (30d)</p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-2 flex-1 rounded-full bg-slate-200">
                    <div
                      className="h-2 rounded-full bg-sky-500"
                      style={{ width: `${wh.utilizationPct}%` }}
                    />
                  </div>
                  <span className="text-xs font-medium text-slate-700">{wh.utilizationPct}% util</span>
                </div>
              </div>
            ))}
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={multiWarehouseForecast.map((wh) => ({ name: wh.city, 'Predicted Demand': wh.totalPredictedDemand, 'Warehouse Capacity': wh.capacityUnits }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Bar dataKey="Predicted Demand" fill="#0ea5e9" />
                <Bar dataKey="Warehouse Capacity" fill="#c7d2fe" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Supplier Management</h2>
          <p className="mb-3 text-xs text-slate-500">Supplier lead time, reliability, risk, and purchase order health.</p>
          <div className="space-y-2 text-sm">
            {(supplierManagement || []).slice(0, 8).map((supplier) => (
              <div key={`${supplier.supplierName}-${supplier.sku}`} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-slate-900">{supplier.supplierName}</p>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    supplier.riskLevel === 'high' ? 'bg-red-100 text-red-700' :
                    supplier.riskLevel === 'medium' ? 'bg-orange-100 text-orange-700' :
                    'bg-emerald-100 text-emerald-700'
                  }`}>{supplier.riskLevel}</span>
                </div>
                <p className="text-slate-600">{supplier.productName} ({supplier.sku})</p>
                <p className="text-slate-600">Lead time: {supplier.leadTimeDays}d • On-time: {supplier.onTimeRate}% • Reliability: {supplier.reliability}</p>
                <p className="text-xs text-slate-500">Open POs: {supplier.openPurchaseOrders} • Performance score: {supplier.performanceScore}/100</p>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Purchase Orders</h2>
          <p className="mb-3 text-xs text-slate-500">Create a purchase order manually and see the latest status update in real time.</p>

          <form onSubmit={handleCreatePurchaseOrder} className="mb-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="text-xs font-medium text-slate-600">
                SKU
                <input
                  type="text"
                  name="sku"
                  value={purchaseOrderForm.sku}
                  onChange={handlePurchaseOrderFormChange}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                  placeholder="SKU-1001"
                />
              </label>

              <label className="text-xs font-medium text-slate-600">
                Product Name
                <input
                  type="text"
                  name="productName"
                  value={purchaseOrderForm.productName}
                  onChange={handlePurchaseOrderFormChange}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                  placeholder="Wireless Mouse"
                />
              </label>

              <label className="text-xs font-medium text-slate-600">
                Supplier
                <input
                  type="text"
                  name="supplierName"
                  value={purchaseOrderForm.supplierName}
                  onChange={handlePurchaseOrderFormChange}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                  placeholder="Alpha Supply"
                />
              </label>

              <label className="text-xs font-medium text-slate-600">
                Status
                <select
                  name="status"
                  value={purchaseOrderForm.status}
                  onChange={handlePurchaseOrderFormChange}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                >
                  <option value="Pending">Pending</option>
                  <option value="Approved">Approved</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Partially Received">Partially Received</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                  <option value="Delayed">Delayed</option>
                </select>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Ordered Qty
                <input
                  type="number"
                  min="1"
                  name="orderedQuantity"
                  value={purchaseOrderForm.orderedQuantity}
                  onChange={handlePurchaseOrderFormChange}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                />
              </label>

              <label className="text-xs font-medium text-slate-600">
                Received Qty
                <input
                  type="number"
                  min="0"
                  name="receivedQuantity"
                  value={purchaseOrderForm.receivedQuantity}
                  onChange={handlePurchaseOrderFormChange}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-slate-600">
              Expected Delivery Date
              <input
                type="date"
                name="expectedDeliveryDate"
                value={purchaseOrderForm.expectedDeliveryDate}
                onChange={handlePurchaseOrderFormChange}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              />
            </label>

            {purchaseOrderError ? (
              <p className="text-xs text-red-600">{purchaseOrderError}</p>
            ) : null}

            <button
              type="submit"
              disabled={purchaseOrderLoading}
              className="rounded-md bg-sky-600 px-3 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {purchaseOrderLoading ? 'Saving...' : 'Add Purchase Order'}
            </button>
          </form>

          <div className="space-y-2 text-sm">
            {(purchaseOrders || []).slice(0, 8).map((order) => {
              const poNumber = order.poId || order.poNumber;
              const statusClass = order.status === 'Cancelled'
                ? 'bg-red-100 text-red-700'
                : order.status === 'Completed'
                  ? 'bg-emerald-100 text-emerald-700'
                  : order.status === 'Delayed'
                    ? 'bg-amber-100 text-amber-700'
                    : order.status === 'Partially Received'
                      ? 'bg-orange-100 text-orange-700'
                      : order.status === 'Approved' || order.status === 'In Progress'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-slate-200 text-slate-700';

              return (
                <div key={poNumber} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-slate-900">{poNumber}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusClass}`}>{order.status}</span>
                  </div>
                  <p className="text-slate-600">{order.supplier || order.supplierName} • {order.sku}</p>
                  <p className="text-slate-600">Qty: {order.quantity || order.orderedQuantity} • Required by: {order.requiredBy || order.expectedDeliveryDate || 'N/A'}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApprovePurchaseOrder(poNumber)}
                      className="rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelPurchaseOrder(poNumber)}
                      className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                    >
                      Cancel
                    </button>

                    <div className="ml-auto flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        value={receiveQuantities[poNumber] ?? 0}
                        onChange={(event) => setReceiveQuantities((current) => ({
                          ...current,
                          [poNumber]: Number(event.target.value || 0)
                        }))}
                        className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-800"
                        placeholder="Qty"
                      />
                      <button
                        type="button"
                        onClick={() => handleReceivePurchaseOrder(poNumber)}
                        className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        Receive
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Real Notification Center</h2>
          <p className="mb-3 text-xs text-slate-500">Low stock, anomaly, and delayed shipment alerts with channel routing.</p>

          <div className="mb-3 grid grid-cols-4 gap-2 text-center">
            <div className="rounded-lg bg-slate-50 p-2">
              <p className="text-xs text-slate-500">Total</p>
              <p className="text-lg font-bold text-slate-900">{notificationSummary.total}</p>
            </div>
            <div className="rounded-lg bg-red-50 p-2">
              <p className="text-xs text-red-600">Critical</p>
              <p className="text-lg font-bold text-red-700">{notificationSummary.critical}</p>
            </div>
            <div className="rounded-lg bg-orange-50 p-2">
              <p className="text-xs text-orange-600">High</p>
              <p className="text-lg font-bold text-orange-700">{notificationSummary.high}</p>
            </div>
            <div className="rounded-lg bg-yellow-50 p-2">
              <p className="text-xs text-yellow-700">Medium</p>
              <p className="text-lg font-bold text-yellow-800">{notificationSummary.medium}</p>
            </div>
          </div>

          <div className="max-h-96 space-y-2 overflow-y-auto pr-1 text-sm">
            {notificationAlerts.length === 0 ? (
              <p className="rounded-lg border border-slate-200 p-3 text-slate-600">No active alerts right now.</p>
            ) : (
              notificationAlerts.slice(0, 12).map((alert) => (
                <div key={alert.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="font-medium text-slate-900">{alert.title}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium uppercase ${
                      alert.severity === 'critical' ? 'bg-red-600 text-white' :
                      alert.severity === 'high' ? 'bg-orange-500 text-white' :
                      'bg-yellow-200 text-yellow-900'
                    }`}>{alert.severity}</span>
                  </div>
                  <p className="text-slate-600">{alert.message}</p>
                  <p className="mt-1 text-xs text-slate-500">Channels: {(alert.channels || []).join(' • ')}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold text-slate-900">Forecast Confidence Panel</h2>
          <p className="mb-3 text-xs text-slate-500">Top model drivers explain why each SKU demand forecast is moving.</p>

          <div className="max-h-[32rem] space-y-3 overflow-y-auto pr-1">
            {forecastConfidence.map((item) => (
              <div key={item.sku} className="rounded-lg border border-slate-200 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{item.sku} - {item.productName}</p>
                    <p className="text-xs text-slate-500">Predicted demand: {item.predictedDemand} (CI {item.confidenceLow} - {item.confidenceHigh})</p>
                  </div>
                  <span className="rounded-full bg-sky-100 px-2 py-1 text-xs font-semibold text-sky-800">
                    Confidence {item.confidencePct}%
                  </span>
                </div>

                <div className="space-y-2">
                  {(item.topDrivers || []).slice(0, 3).map((driver) => (
                    <div key={`${item.sku}-${driver.name}`}>
                      <div className="mb-1 flex items-center justify-between text-xs text-slate-600">
                        <span>{driver.name}</span>
                        <span>{driver.impactPct}% impact</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200">
                        <div className="h-2 rounded-full bg-sky-500" style={{ width: `${Math.min(100, driver.impactPct)}%` }} />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{driver.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
