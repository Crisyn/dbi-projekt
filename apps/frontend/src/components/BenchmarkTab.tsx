import { useState } from 'react';
import type { AggregationBenchmarkResult, TargetId, TargetStatus } from '@dbi/shared';
import { BarChart3, Download, Play, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { type BenchmarkRunRecord, api } from '../api/client.ts';

interface BenchmarkTabProps {
  statuses: TargetStatus[];
  onRefreshStatus: () => void;
}

const ALL_SCALES = [100, 1000, 100000] as const;
const SERIES_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7', '#f43f5e', '#22d3ee'];

type IndexStrategy = 'without' | 'with' | 'both';

export function BenchmarkTab({ statuses, onRefreshStatus }: BenchmarkTabProps) {
  const [selectedTargets, setSelectedTargets] = useState<TargetId[]>(['mongo-embedded', 'mongo-referencing']);
  const [selectedScales, setSelectedScales] = useState<number[]>([100, 1000]);
  const [indexStrategy, setIndexStrategy] = useState<IndexStrategy>('both');

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<BenchmarkRunRecord[]>([]);
  const [aggResults, setAggResults] = useState<AggregationBenchmarkResult[]>([]);

  function toggleTarget(target: TargetId) {
    setSelectedTargets((prev) =>
      prev.includes(target) ? (prev.length > 1 ? prev.filter((t) => t !== target) : prev) : [...prev, target]
    );
  }

  function toggleScale(scale: number) {
    setSelectedScales((prev) =>
      prev.includes(scale)
        ? prev.length > 1
          ? prev.filter((s) => s !== scale)
          : prev
        : [...prev, scale].sort((a, b) => a - b)
    );
  }

  async function handleRunStep3() {
    setRunning(true);
    setError(null);
    try {
      const modes = indexStrategy === 'both' ? [false, true] : [indexStrategy === 'with'];
      const executed: BenchmarkRunRecord[] = [];
      for (const indexEnabled of modes) {
        const res = await api.runStep3(selectedTargets, selectedScales, indexEnabled);
        executed.push(res);
      }
      setRuns((prev) => [...executed.reverse(), ...prev]);
      onRefreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleRunAggregation() {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runAggregationComparison(selectedTargets);
      setAggResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ runs, aggregation: aggResults }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dbi-benchmarks-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Flatten the latest runs (up to 2 if "both" was run) for side-by-side charting
  const latestBatch = runs.slice(0, indexStrategy === 'both' && runs.length >= 2 ? 2 : 1);
  const seriesEntries = latestBatch.flatMap((run) =>
    run.results
      .filter((r) => r.available)
      .map((r) => ({
        key: `${r.target} (${r.indexesEnabled ? 'idx' : 'no-idx'})`,
        result: r
      }))
  );

  const writeChartData = selectedScales.map((scale) => {
    const row: Record<string, string | number> = { name: `${scale.toLocaleString()} docs` };
    for (const entry of seriesEntries) {
      const match = entry.result.writeScales.find((w) => w.scale === scale);
      row[entry.key] = match ? match.durationMs : 0;
    }
    return row;
  });

  const crudOps: Array<{ label: string; pick: (r: BenchmarkRunRecord['results'][number]) => number }> = [
    { label: 'Find 1 (All)', pick: (r) => r.finds.noFilter.durationMs },
    { label: 'Find 2 (Filter)', pick: (r) => r.finds.withFilter.durationMs },
    { label: 'Find 3 (Filter+Proj)', pick: (r) => r.finds.filterProjection.durationMs },
    { label: 'Find 4 (Filter+Proj+Sort)', pick: (r) => r.finds.filterProjectionSort.durationMs },
    { label: 'Update (Filter)', pick: (r) => r.updates.withFilter.durationMs },
    { label: 'Update (All)', pick: (r) => r.updates.withoutFilter.durationMs },
    { label: 'Delete (Filter)', pick: (r) => r.deleteWithFilter.durationMs }
  ];

  const crudChartData = crudOps.map((op) => {
    const row: Record<string, string | number> = { name: op.label };
    for (const entry of seriesEntries) {
      row[entry.key] = op.pick(entry.result);
    }
    return row;
  });

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Step 3 Benchmark Suite &amp; Variant Comparison
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Sequentially benchmarks write scaling (100 / 1,000 / 100,000), 4 Finds, 2 Updates, and 1 Delete across selected targets.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/benchmarks/history?format=csv"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
            <button
              type="button"
              onClick={exportJson}
              disabled={runs.length === 0 && aggResults.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div>
            <div className="text-xs font-semibold text-slate-300">1. Targets to Compare</div>
            <div className="mt-2 space-y-1.5">
              {statuses.map((st) => (
                <label
                  key={st.target}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedTargets.includes(st.target)}
                      onChange={() => toggleTarget(st.target)}
                      className="accent-emerald-500"
                    />
                    <span className="text-slate-200">{st.label}</span>
                  </span>
                  <span className={st.connected ? 'text-emerald-400' : 'text-slate-500'}>
                    {st.connected ? 'Ready' : st.configured ? 'Offline' : 'Unconfigured'}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-300">2. Write Scales (Orders)</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALL_SCALES.map((scale) => (
                <button
                  key={scale}
                  type="button"
                  onClick={() => toggleScale(scale)}
                  className={`rounded-lg border px-3 py-2 font-mono text-xs transition ${
                    selectedScales.includes(scale)
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400'
                  }`}
                >
                  {scale.toLocaleString()}
                </button>
              ))}
            </div>

            <div className="mt-4 text-xs font-semibold text-slate-300">3. Index Variant</div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'without', label: 'No Index' },
                  { id: 'with', label: 'With Index' },
                  { id: 'both', label: 'Compare Both' }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIndexStrategy(opt.id)}
                  className={`rounded-lg border px-2 py-2 text-xs font-medium transition ${
                    indexStrategy === opt.id
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-end gap-2">
            <button
              type="button"
              disabled={running}
              onClick={handleRunStep3}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {running ? 'Running Benchmarks...' : 'Run Step 3 Suite'}
            </button>
            <button
              type="button"
              disabled={running}
              onClick={handleRunAggregation}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              Run Aggregation Comparison
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {seriesEntries.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              Write Scaling Runtimes (ms — Lower is Faster)
            </h3>
            <div className="mt-3 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={writeChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} unit=" ms" />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  {seriesEntries.map((entry, idx) => (
                    <Bar
                      key={entry.key}
                      dataKey={entry.key}
                      fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      radius={[4, 4, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <BarChart3 className="h-4 w-4 text-sky-400" />
              CRUD Operations Comparison (4 Finds, 2 Updates, 1 Delete — ms)
            </h3>
            <div className="mt-3 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={crudChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} interval={0} angle={-15} textAnchor="end" height={50} />
                  <YAxis stroke="#94a3b8" fontSize={11} unit=" ms" />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  {seriesEntries.map((entry, idx) => (
                    <Bar
                      key={entry.key}
                      dataKey={entry.key}
                      fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      radius={[4, 4, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {aggResults.length > 0 && (
        <div className="rounded-xl border border-violet-500/30 bg-slate-900/60 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
            Aggregation Pipeline Runtime Comparison
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {aggResults.map((res) => (
              <div key={res.target} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="text-xs font-semibold text-slate-200">{res.target}</div>
                {res.available ? (
                  <>
                    <div className="mt-1 font-mono text-lg font-bold text-violet-300">
                      {res.durationMs.toFixed(3)} ms
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {res.rows.length} categories · {res.indexesEnabled ? 'Indexed' : 'No Index'}
                    </div>
                  </>
                ) : (
                  <div className="mt-1 text-xs text-amber-300">{res.error}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {runs.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Detailed Runtime Matrix (All Recorded Runs)
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2 pr-3">Index</th>
                  <th className="py-2 pr-3">Write Scales</th>
                  <th className="py-2 pr-3">Find 1 (All)</th>
                  <th className="py-2 pr-3">Find 2 (Filter)</th>
                  <th className="py-2 pr-3">Find 3 (Proj)</th>
                  <th className="py-2 pr-3">Find 4 (Sort)</th>
                  <th className="py-2 pr-3">Upd (Filter)</th>
                  <th className="py-2 pr-3">Upd (All)</th>
                  <th className="py-2 pr-3">Delete</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {runs.flatMap((run) =>
                  run.results.map((r) => (
                    <tr key={`${run.id}-${r.target}-${String(r.indexesEnabled)}`}>
                      <td className="py-2 pr-3 font-medium text-slate-200">{r.target}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            r.indexesEnabled
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {r.indexesEnabled ? 'ON' : 'OFF'}
                        </span>
                      </td>
                      {r.available ? (
                        <>
                          <td className="py-2 pr-3 font-mono text-[11px] text-slate-300">
                            {r.writeScales.map((w) => `${w.scale}:${w.durationMs.toFixed(1)}ms`).join(' · ')}
                          </td>
                          <td className="py-2 pr-3 font-mono">{r.finds.noFilter.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 pr-3 font-mono">{r.finds.withFilter.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 pr-3 font-mono">{r.finds.filterProjection.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 pr-3 font-mono">{r.finds.filterProjectionSort.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 pr-3 font-mono">{r.updates.withFilter.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 pr-3 font-mono">{r.updates.withoutFilter.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 pr-3 font-mono">{r.deleteWithFilter.durationMs.toFixed(2)}ms</td>
                          <td className="py-2 text-right font-mono font-semibold text-emerald-300">
                            {r.totalDurationMs.toFixed(2)}ms
                          </td>
                        </>
                      ) : (
                        <td colSpan={9} className="py-2 text-amber-300">
                          Unavailable: {r.error}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
