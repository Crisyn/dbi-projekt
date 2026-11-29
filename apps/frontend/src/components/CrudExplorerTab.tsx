import { useState } from 'react';
import type {
  AggregationCategoryRow,
  EmbeddedOrder,
  FindMode,
  OrderStatus,
  TargetId,
  TargetStatus
} from '@dbi/shared';
import { BarChart3, Clock, Play, Plus, Search, Sprout, Trash2, Wrench } from 'lucide-react';
import { api } from '../api/client.ts';

interface CrudExplorerTabProps {
  activeTarget: TargetId;
  targetStatus?: TargetStatus;
  onStatusChange: () => void;
}

const FIND_MODES: Array<{ id: FindMode; label: string; desc: string }> = [
  { id: 'all', label: '1. Find (No Filter)', desc: 'find({}).limit(N)' },
  { id: 'filter', label: '2. Find + Filter', desc: 'status + country + minTotal' },
  { id: 'filter-projection', label: '3. Filter + Projection', desc: 'only summary fields' },
  { id: 'filter-projection-sort', label: '4. Filter + Proj + Sort', desc: 'sorted totalCents DESC' }
];

const SEED_SCALES = [10, 100, 1000, 10000, 100000];

export function CrudExplorerTab({ activeTarget, targetStatus, onStatusChange }: CrudExplorerTabProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastMetric, setLastMetric] = useState<{ label: string; durationMs: number; detail: string } | null>(null);

  const [findMode, setFindMode] = useState<FindMode>('all');
  const [filterStatus, setFilterStatus] = useState<OrderStatus>('PAID');
  const [filterCountry, setFilterCountry] = useState('AT');
  const [minTotalCents, setMinTotalCents] = useState(10000);
  const [limit, setLimit] = useState(25);

  const [orders, setOrders] = useState<Record<string, unknown>[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<Record<string, unknown> | null>(null);
  const [aggRows, setAggRows] = useState<AggregationCategoryRow[]>([]);

  const [newCity, setNewCity] = useState('Vienna');
  const [newCustomerName, setNewCustomerName] = useState('Jakob Tester');
  const [newCustomerCountry, setNewCustomerCountry] = useState('AT');
  const [newOrderStatus, setNewOrderStatus] = useState<OrderStatus>('PENDING');
  const [newPriceCents, setNewPriceCents] = useState(14900);

  const disabled = busy || !targetStatus?.connected;

  async function runAction<T>(label: string, fn: () => Promise<T>, summarize: (res: T) => { durationMs: number; detail: string }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      const summary = summarize(res);
      setLastMetric({ label, ...summary });
      onStatusChange();
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleSeed(count: number) {
    await runAction(
      `Seed ${count.toLocaleString()} orders`,
      () => api.seedTarget(activeTarget, count, true),
      (res) => ({
        durationMs: res.durationMs,
        detail: `${res.count.toLocaleString()} docs (${res.docsPerSecond.toLocaleString()} docs/s)`
      })
    );
    await handleFind();
  }

  async function handleFind() {
    const res = await runAction(
      `Read (${findMode})`,
      () =>
        api.findOrders(activeTarget, {
          mode: findMode,
          status: filterStatus,
          country: filterCountry,
          minTotalCents,
          limit
        }),
      (r) => ({
        durationMs: r.durationMs,
        detail: `Returned ${r.count} docs`
      })
    );
    if (res) {
      setOrders(res.items);
      setSelectedDoc(res.items[0] ?? null);
    }
  }

  async function handleCreate() {
    const suffix = Date.now();
    const payload: EmbeddedOrder = {
      orderNumber: `ORD-UI-${suffix}`,
      orderDate: new Date().toISOString(),
      status: newOrderStatus,
      shippingCity: newCity,
      totalCents: newPriceCents,
      auditVersion: 1,
      customer: {
        customerId: `cust-ui-${suffix % 1000}`,
        email: `${newCustomerName.toLowerCase().replace(/\s+/g, '.')}@example.com`,
        fullName: newCustomerName,
        country: newCustomerCountry,
        tier: 'PRO'
      },
      items: [
        {
          productId: 'prod-ui-001',
          sku: 'SKU-UI-001',
          name: 'Mechanical Keyboard',
          category: 'Office',
          quantity: 1,
          unitPriceCents: newPriceCents,
          lineTotalCents: newPriceCents,
          tags: ['Ergonomic', 'Bestseller']
        }
      ]
    };

    const res = await runAction(
      'Insert Single Order',
      () => api.createOrder(activeTarget, payload),
      (r) => ({
        durationMs: r.durationMs,
        detail: `Created ${r.order.orderNumber}`
      })
    );
    if (res) {
      await handleFind();
    }
  }

  async function handleUpdate(filtered: boolean) {
    await runAction(
      filtered ? 'Update (Filtered: PENDING + AT -> PAID)' : 'Update (Unfiltered: $inc auditVersion)',
      () => api.updateOrders(activeTarget, filtered),
      (r) => ({
        durationMs: r.durationMs,
        detail: `Modified ${r.modifiedCount.toLocaleString()} orders`
      })
    );
    await handleFind();
  }

  async function handleDelete() {
    await runAction(
      'Delete (Filtered: CANCELLED)',
      () => api.deleteOrders(activeTarget, 'CANCELLED'),
      (r) => ({
        durationMs: r.durationMs,
        detail: `Deleted ${r.deletedCount.toLocaleString()} orders`
      })
    );
    await handleFind();
  }

  async function handleAggregation() {
    const res = await runAction(
      'Aggregation (Revenue by Category)',
      () => api.runAggregation(activeTarget),
      (r) => ({
        durationMs: r.durationMs,
        detail: `${r.rows.length} categories aggregated`
      })
    );
    if (res) {
      setAggRows(res.rows);
    }
  }

  return (
    <div className="space-y-6">
      {!targetStatus?.connected && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          Target <strong>{targetStatus?.label ?? activeTarget}</strong> is currently offline or unconfigured:{' '}
          <span className="font-mono text-xs">{targetStatus?.error}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          <strong>Operation Error:</strong> {error}
        </div>
      )}

      {lastMetric && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-emerald-200">
            <Clock className="h-4 w-4 text-emerald-400" />
            <span className="font-semibold">{lastMetric.label}:</span>
            <span>{lastMetric.detail}</span>
          </div>
          <span className="rounded-md bg-emerald-500/20 px-2.5 py-1 font-mono text-sm font-semibold text-emerald-300">
            {lastMetric.durationMs.toFixed(3)} ms
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Seed & Mutation Actions */}
        <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sprout className="h-4 w-4 text-emerald-400" />
            1. Scalable Seed (10 – 100,000)
          </div>
          <div className="flex flex-wrap gap-2">
            {SEED_SCALES.map((scale) => (
              <button
                key={scale}
                type="button"
                disabled={disabled}
                onClick={() => handleSeed(scale)}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 hover:bg-emerald-600 hover:text-white disabled:opacity-40"
              >
                Seed {scale.toLocaleString()}
              </button>
            ))}
          </div>

          <hr className="border-slate-800" />

          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Plus className="h-4 w-4 text-sky-400" />
            2. Insert Single Order
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <input
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="Customer name"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            />
            <input
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              placeholder="City"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            />
            <select
              value={newOrderStatus}
              onChange={(e) => setNewOrderStatus(e.target.value as OrderStatus)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            >
              {(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'] as const).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={newPriceCents}
              onChange={(e) => setNewPriceCents(Number(e.target.value))}
              placeholder="Price (cents)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            />
            <input
              value={newCustomerCountry}
              onChange={(e) => setNewCustomerCountry(e.target.value)}
              placeholder="Country (AT)"
              className="col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            />
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={handleCreate}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Insert Order Document
          </button>

          <hr className="border-slate-800" />

          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Wrench className="h-4 w-4 text-amber-400" />
            3. Update &amp; Delete Operations
          </div>
          <div className="space-y-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleUpdate(true)}
              className="flex w-full items-center justify-between rounded-lg bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-200 ring-1 ring-amber-500/30 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <span>Update WITH Filter (PENDING &amp; AT → PAID)</span>
              <Play className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleUpdate(false)}
              className="flex w-full items-center justify-between rounded-lg bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-200 ring-1 ring-amber-500/30 hover:bg-amber-500/25 disabled:opacity-40"
            >
              <span>Update WITHOUT Filter ($inc auditVersion)</span>
              <Play className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleDelete}
              className="flex w-full items-center justify-between rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 ring-1 ring-rose-500/30 hover:bg-rose-500/25 disabled:opacity-40"
            >
              <span>Delete WITH Filter (status = CANCELLED)</span>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 4 Find Modes + Aggregation + Document Viewer */}
        <div className="space-y-4 lg:col-span-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Search className="h-4 w-4 text-emerald-400" />
                4. Read Operations (4 Find Variants) &amp; Aggregation
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleFind}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  Execute Find
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleAggregation}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Run Aggregation
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {FIND_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFindMode(m.id)}
                  className={`rounded-lg border p-2.5 text-left transition ${
                    findMode === m.id
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{m.label}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-400">{m.desc}</div>
                </button>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <label className="block">
                <span className="text-[11px] text-slate-400">Status</span>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value as OrderStatus)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                >
                  {(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'] as const).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Country</span>
                <input
                  value={filterCountry}
                  onChange={(e) => setFilterCountry(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Min Total (cents)</span>
                <input
                  type="number"
                  value={minTotalCents}
                  onChange={(e) => setMinTotalCents(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Limit</span>
                <input
                  type="number"
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                />
              </label>
            </div>
          </div>

          {aggRows.length > 0 && (
            <div className="rounded-xl border border-violet-500/30 bg-slate-900/60 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                Aggregation Results — Revenue by Product Category
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Category</th>
                      <th className="py-2 pr-4">Revenue</th>
                      <th className="py-2 pr-4">Line Items</th>
                      <th className="py-2 pr-4">Units Sold</th>
                      <th className="py-2">Avg Unit Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {aggRows.map((row) => (
                      <tr key={row.category}>
                        <td className="py-2 pr-4 font-medium text-slate-200">{row.category}</td>
                        <td className="py-2 pr-4 font-mono text-emerald-300">
                          €{(row.totalRevenueCents / 100).toLocaleString()}
                        </td>
                        <td className="py-2 pr-4 font-mono">{row.itemCount.toLocaleString()}</td>
                        <td className="py-2 pr-4 font-mono">{row.totalUnitsSold.toLocaleString()}</td>
                        <td className="py-2 font-mono">€{(row.avgUnitPriceCents / 100).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Results Table + JSON Document Inspector */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Query Result Rows ({orders.length})
                </h3>
                <span className="text-[11px] text-slate-500">Click row to inspect JSON</span>
              </div>
              <div className="mt-2 max-h-96 overflow-auto">
                {orders.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    Click <strong>Seed 100</strong> or <strong>Execute Find</strong> to load documents.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-900 text-slate-400">
                      <tr className="border-b border-slate-800">
                        <th className="py-2 pr-2">Order #</th>
                        <th className="py-2 pr-2">Customer</th>
                        <th className="py-2 pr-2">Status</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {orders.map((doc, idx) => {
                        const cust = (doc.customer ?? {}) as Record<string, unknown>;
                        const isSelected = selectedDoc === doc;
                        return (
                          <tr
                            key={String(doc._id ?? doc.orderNumber ?? idx)}
                            onClick={() => setSelectedDoc(doc)}
                            className={`cursor-pointer transition ${
                              isSelected ? 'bg-emerald-500/15' : 'hover:bg-slate-800/60'
                            }`}
                          >
                            <td className="py-2 pr-2 font-mono text-slate-200">
                              {String(doc.orderNumber ?? '-')}
                            </td>
                            <td className="py-2 pr-2 text-slate-300">
                              {String(cust.fullName ?? '-')}
                            </td>
                            <td className="py-2 pr-2">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                                {String(doc.status ?? '-')}
                              </span>
                            </td>
                            <td className="py-2 text-right font-mono text-emerald-300">
                              €{(Number(doc.totalCents ?? 0) / 100).toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Raw JSON Document Inspector
              </h3>
              <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-relaxed text-emerald-300">
                {selectedDoc ? JSON.stringify(selectedDoc, null, 2) : '// Select a row or run Execute Find'}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
