import { useCallback, useEffect, useState } from 'react';
import type { TargetId, TargetStatus } from '@dbi/shared';
import { BarChart3, Database, ShieldCheck } from 'lucide-react';
import { api } from './api/client.ts';
import { BenchmarkTab } from './components/BenchmarkTab.tsx';
import { CrudExplorerTab } from './components/CrudExplorerTab.tsx';
import { HeaderBar } from './components/HeaderBar.tsx';
import { SchemaLabTab } from './components/SchemaLabTab.tsx';

type TabId = 'crud' | 'benchmarks' | 'schema';

export function App() {
  const [statuses, setStatuses] = useState<TargetStatus[]>([]);
  const [activeTarget, setActiveTarget] = useState<TargetId>('mongo-embedded');
  const [activeTab, setActiveTab] = useState<TabId>('crud');
  const [loading, setLoading] = useState(false);

  const refreshHealth = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getHealth();
      setStatuses(res.targets);
    } catch {
      // Backend offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  async function handleToggleIndexes(target: TargetId, enabled: boolean) {
    setLoading(true);
    try {
      await api.setIndexes(target, enabled);
      await refreshHealth();
    } finally {
      setLoading(false);
    }
  }

  const currentStatus = statuses.find((s) => s.target === activeTarget);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <HeaderBar
        statuses={statuses}
        activeTarget={activeTarget}
        onSelectTarget={setActiveTarget}
        onToggleIndexes={handleToggleIndexes}
        onRefresh={refreshHealth}
        loading={loading}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('crud')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'crud'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Database className="h-4 w-4" />
            CRUD &amp; JSON Explorer
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('benchmarks')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'benchmarks'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Step 3 Benchmarks &amp; Comparison
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('schema')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'schema'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            JSON Schema Validator Lab
          </button>
        </div>

        {activeTab === 'crud' && (
          <CrudExplorerTab
            activeTarget={activeTarget}
            targetStatus={currentStatus}
            onStatusChange={refreshHealth}
          />
        )}
        {activeTab === 'benchmarks' && (
          <BenchmarkTab statuses={statuses} onRefreshStatus={refreshHealth} />
        )}
        {activeTab === 'schema' && <SchemaLabTab />}
      </main>
    </div>
  );
}
export default App;
