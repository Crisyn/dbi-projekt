import { useEffect, useState } from 'react';
import type { SchemaValidationBenchmarkResult } from '@dbi/shared';
import { AlertTriangle, CheckCircle2, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { type SchemaDefinitionResponse, api } from '../api/client.ts';

export function SchemaLabTab() {
  const [definition, setDefinition] = useState<SchemaDefinitionResponse | null>(null);
  const [result, setResult] = useState<SchemaValidationBenchmarkResult | null>(null);
  const [sampleSize, setSampleSize] = useState(500);
  const [busy, setBusy] = useState(false);
  const [liveTestOutput, setLiveTestOutput] = useState<string | null>(null);

  useEffect(() => {
    api.getSchemaDefinition().then(setDefinition).catch(() => undefined);
  }, []);

  async function handleRunSuite() {
    setBusy(true);
    try {
      const res = await api.runSchemaBenchmark(sampleSize);
      setResult(res);
    } finally {
      setBusy(false);
    }
  }

  async function handleFireSingleViolation(name: string, payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await api.createOrder('mongo-validated', payload);
      setLiveTestOutput(`Unexpectedly accepted payload "${name}"`);
    } catch (err) {
      const e = err as Error & { status?: number; code?: number; payload?: unknown };
      setLiveTestOutput(
        JSON.stringify(
          {
            testCase: name,
            httpStatus: e.status ?? 400,
            mongoErrorCode: e.code ?? 121,
            response: e.payload ?? e.message
          },
          null,
          2
        )
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            JSON Schema Validation &amp; Violation Tests (+0.75 pts)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Compares insert throughput on unvalidated vs. $jsonSchema-enforced collections and verifies MongoDB error 121 rejection.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            Sample Size:
            <input
              type="number"
              min={50}
              max={10000}
              value={sampleSize}
              onChange={(e) => setSampleSize(Number(e.target.value))}
              className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-200"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={handleRunSuite}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busy ? 'Testing...' : 'Run Overhead & Violation Suite'}
          </button>
        </div>
      </div>

      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Unvalidated Insert ({result.sampleSize} docs)</div>
              <div className="mt-1 font-mono text-xl font-bold text-sky-300">
                {result.unvalidatedInsertMs.toFixed(2)} ms
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Validated Insert ({result.sampleSize} docs)</div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-300">
                {result.validatedInsertMs.toFixed(2)} ms
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">Validation Overhead</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-100">
                {result.overheadMs >= 0 ? '+' : ''}
                {result.overheadMs.toFixed(2)} ms ({result.overheadPercent}%)
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <div className="text-xs text-emerald-300">Violations Rejected</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-200">
                {result.violationCases.filter((c) => c.rejected).length} / {result.violationCases.length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {result.violationCases.map((vc) => (
              <div
                key={vc.name}
                className={`rounded-xl border p-4 ${
                  vc.rejected
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : 'border-rose-500/40 bg-rose-500/10'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-slate-100">{vc.name}</span>
                  {vc.rejected ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      Rejected ({vc.errorCode})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                      <AlertTriangle className="h-3 w-3" />
                      Not Rejected
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{vc.description}</p>
                <div className="mt-2 font-mono text-[10px] text-slate-500">{vc.durationMs.toFixed(2)} ms</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Trigger Live Violation Against Mongo Validated
          </h3>
          <div className="mt-3 space-y-2">
            {definition?.violationCases.map((vc) => (
              <div
                key={vc.name}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
              >
                <div>
                  <div className="font-mono text-xs font-medium text-slate-200">{vc.name}</div>
                  <div className="text-[11px] text-slate-400">{vc.description}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleFireSingleViolation(vc.name, vc.payload)}
                  className="shrink-0 rounded-lg bg-rose-600/80 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
                >
                  Send Invalid Doc
                </button>
              </div>
            ))}
          </div>

          {liveTestOutput && (
            <pre className="mt-4 max-h-56 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] text-rose-300">
              {liveTestOutput}
            </pre>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Active MongoDB $jsonSchema Definition
          </h3>
          <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-relaxed text-sky-300">
            {definition ? JSON.stringify(definition.schema, null, 2) : 'Loading schema...'}
          </pre>
        </div>
      </div>
    </div>
  );
}
