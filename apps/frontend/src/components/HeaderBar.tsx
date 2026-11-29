import type { TargetId, TargetStatus } from '@dbi/shared';
import { Database, Layers, RefreshCw, ShieldCheck, Cloud, Server } from 'lucide-react';

interface HeaderBarProps {
  statuses: TargetStatus[];
  activeTarget: TargetId;
  onSelectTarget: (target: TargetId) => void;
  onToggleIndexes: (target: TargetId, enabled: boolean) => void;
  onRefresh: () => void;
  loading: boolean;
}

const TARGET_ICONS: Record<TargetId, typeof Database> = {
  'mongo-embedded': Database,
  'mongo-referencing': Layers,
  'mongo-validated': ShieldCheck,
  'mongo-cloud': Cloud,
  relational: Server
};

export function HeaderBar({
  statuses,
  activeTarget,
  onSelectTarget,
  onToggleIndexes,
  onRefresh,
  loading
}: HeaderBarProps) {
  const current = statuses.find((s) => s.target === activeTarget);

  return (
    <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                <Database className="h-4 w-4" />
              </span>
              <h1 className="text-lg font-semibold tracking-tight text-slate-50">
                DBI Benchmark &amp; MongoDB CRUD Workbench
              </h1>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Embedded vs. Referencing vs. JSON-Schema vs. Atlas Cloud vs. Relational SQL
            </p>
          </div>

          <div className="flex items-center gap-2">
            {current && current.connected && (
              <button
                type="button"
                disabled={loading}
                onClick={() => onToggleIndexes(current.target, !current.indexesEnabled)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  current.indexesEnabled
                    ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40 hover:bg-amber-500/25'
                    : 'bg-slate-800 text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    current.indexesEnabled ? 'bg-amber-400' : 'bg-slate-500'
                  }`}
                />
                Indexes: {current.indexesEnabled ? 'ON (Click to Drop)' : 'OFF (Click to Create)'}
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {statuses.map((st) => {
            const Icon = TARGET_ICONS[st.target];
            const isActive = st.target === activeTarget;
            return (
              <button
                key={st.target}
                type="button"
                onClick={() => onSelectTarget(st.target)}
                className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                  isActive
                    ? 'border-emerald-500/60 bg-emerald-500/10 shadow-sm shadow-emerald-950/50'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Icon className="h-3.5 w-3.5 text-slate-400" />
                    <span className="truncate">{st.label}</span>
                  </span>
                  <span
                    title={st.error ?? (st.connected ? 'Connected' : 'Offline')}
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      !st.configured
                        ? 'bg-slate-600'
                        : st.connected
                          ? 'bg-emerald-400'
                          : 'bg-rose-500'
                    }`}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>{st.connected ? `${st.orderCount.toLocaleString()} orders` : st.configured ? 'Offline' : 'Unconfigured'}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      st.indexesEnabled
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {st.indexesEnabled ? `${st.indexNames.length} idx` : 'no idx'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
