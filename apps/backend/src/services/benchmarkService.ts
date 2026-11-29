import type {
  AggregationBenchmarkResult,
  ScaleWriteTiming,
  TargetId,
  TargetStep3Result
} from '@dbi/shared';
import type { RelationalAdapter } from './relationalAdapter.js';
import { getMongoTarget, isMongoTarget } from './targetRegistry.js';

export interface BenchmarkRunRecord {
  id: string;
  createdAt: string;
  scales: number[];
  indexEnabled: boolean;
  results: TargetStep3Result[];
}

function emptyStep3Result(target: TargetId, indexEnabled: boolean, error: string): TargetStep3Result {
  return {
    target,
    available: false,
    error,
    indexesEnabled: indexEnabled,
    writeScales: [],
    finds: {
      noFilter: { operation: 'find-no-filter', durationMs: 0, recordCount: 0 },
      withFilter: { operation: 'find-with-filter', durationMs: 0, recordCount: 0 },
      filterProjection: { operation: 'find-filter-projection', durationMs: 0, recordCount: 0 },
      filterProjectionSort: { operation: 'find-filter-projection-sort', durationMs: 0, recordCount: 0 }
    },
    updates: {
      withFilter: { operation: 'update-with-filter', durationMs: 0, recordCount: 0 },
      withoutFilter: { operation: 'update-without-filter', durationMs: 0, recordCount: 0 }
    },
    deleteWithFilter: { operation: 'delete-with-filter', durationMs: 0, recordCount: 0 },
    totalDurationMs: 0
  };
}

export class BenchmarkService {
  private readonly history: BenchmarkRunRecord[] = [];

  constructor(private readonly relationalAdapter: RelationalAdapter) {}

  getHistory(): BenchmarkRunRecord[] {
    return this.history;
  }

  clearHistory(): void {
    this.history.length = 0;
  }

  async runStep3ForTarget(
    target: TargetId,
    scales: number[],
    indexEnabled: boolean
  ): Promise<TargetStep3Result> {
    if (!isMongoTarget(target)) {
      return this.relationalAdapter.runStep3(scales, indexEnabled);
    }

    const repo = getMongoTarget(target);
    const status = await repo.getStatus();
    if (!status.configured || !status.connected) {
      return emptyStep3Result(target, indexEnabled, status.error ?? 'Target is unavailable');
    }

    await repo.setIndexes(indexEnabled);

    const writeScales: ScaleWriteTiming[] = [];
    for (const scale of scales) {
      const seeded = await repo.seed(scale, true, 42);
      writeScales.push({
        scale,
        durationMs: seeded.durationMs,
        docsPerSecond: seeded.docsPerSecond
      });
    }

    const [findNoFilter, findWithFilter, findFilterProj, findFilterProjSort] = [
      await repo.findOrders({ mode: 'all', limit: 100 }),
      await repo.findOrders({ mode: 'filter', status: 'PAID', country: 'AT', minTotalCents: 10000, limit: 100 }),
      await repo.findOrders({
        mode: 'filter-projection',
        status: 'PAID',
        country: 'AT',
        minTotalCents: 10000,
        limit: 100
      }),
      await repo.findOrders({
        mode: 'filter-projection-sort',
        status: 'PAID',
        country: 'AT',
        minTotalCents: 10000,
        limit: 100
      })
    ];

    const updateFiltered = await repo.updateOrders(true);
    const updateUnfiltered = await repo.updateOrders(false);
    const deleteFiltered = await repo.deleteOrders('CANCELLED');

    const totalDurationMs = Number(
      (
        writeScales.reduce((acc, s) => acc + s.durationMs, 0) +
        findNoFilter.durationMs +
        findWithFilter.durationMs +
        findFilterProj.durationMs +
        findFilterProjSort.durationMs +
        updateFiltered.durationMs +
        updateUnfiltered.durationMs +
        deleteFiltered.durationMs
      ).toFixed(3)
    );

    return {
      target,
      available: true,
      indexesEnabled: indexEnabled,
      writeScales,
      finds: {
        noFilter: { operation: 'find-no-filter', durationMs: findNoFilter.durationMs, recordCount: findNoFilter.count },
        withFilter: {
          operation: 'find-with-filter',
          durationMs: findWithFilter.durationMs,
          recordCount: findWithFilter.count
        },
        filterProjection: {
          operation: 'find-filter-projection',
          durationMs: findFilterProj.durationMs,
          recordCount: findFilterProj.count
        },
        filterProjectionSort: {
          operation: 'find-filter-projection-sort',
          durationMs: findFilterProjSort.durationMs,
          recordCount: findFilterProjSort.count
        }
      },
      updates: {
        withFilter: {
          operation: 'update-with-filter',
          durationMs: updateFiltered.durationMs,
          recordCount: updateFiltered.modifiedCount
        },
        withoutFilter: {
          operation: 'update-without-filter',
          durationMs: updateUnfiltered.durationMs,
          recordCount: updateUnfiltered.modifiedCount
        }
      },
      deleteWithFilter: {
        operation: 'delete-with-filter',
        durationMs: deleteFiltered.durationMs,
        recordCount: deleteFiltered.deletedCount
      },
      totalDurationMs
    };
  }

  async runStep3Suite(
    targets: TargetId[],
    scales: number[],
    indexEnabled: boolean
  ): Promise<BenchmarkRunRecord> {
    const results: TargetStep3Result[] = [];
    for (const target of targets) {
      results.push(await this.runStep3ForTarget(target, scales, indexEnabled));
    }

    const record: BenchmarkRunRecord = {
      id: `run-${Date.now()}`,
      createdAt: new Date().toISOString(),
      scales,
      indexEnabled,
      results
    };

    this.history.unshift(record);
    if (this.history.length > 30) {
      this.history.pop();
    }
    return record;
  }

  async runAggregationComparison(targets: TargetId[]): Promise<AggregationBenchmarkResult[]> {
    const results: AggregationBenchmarkResult[] = [];
    for (const target of targets) {
      if (!isMongoTarget(target)) {
        results.push(await this.relationalAdapter.runAggregation());
        continue;
      }

      const repo = getMongoTarget(target);
      const status = await repo.getStatus();
      if (!status.configured || !status.connected) {
        results.push({
          target,
          available: false,
          error: status.error ?? 'Target is unavailable',
          indexesEnabled: false,
          durationMs: 0,
          rows: []
        });
        continue;
      }

      const agg = await repo.runAggregation();
      results.push({
        target,
        available: true,
        indexesEnabled: agg.indexesEnabled,
        durationMs: agg.durationMs,
        rows: agg.rows
      });
    }
    return results;
  }

  exportHistoryCsv(): string {
    const header = [
      'runId',
      'createdAt',
      'target',
      'indexesEnabled',
      'available',
      'scales',
      'writeMsTotal',
      'findNoFilterMs',
      'findWithFilterMs',
      'findFilterProjectionMs',
      'findFilterProjectionSortMs',
      'updateWithFilterMs',
      'updateWithoutFilterMs',
      'deleteWithFilterMs',
      'totalDurationMs'
    ].join(',');

    const lines: string[] = [header];
    for (const run of this.history) {
      for (const res of run.results) {
        const writeMsTotal = res.writeScales.reduce((s, w) => s + w.durationMs, 0).toFixed(3);
        lines.push(
          [
            run.id,
            run.createdAt,
            res.target,
            res.indexesEnabled,
            res.available,
            `"${res.writeScales.map((w) => `${w.scale}:${w.durationMs}ms`).join('|')}"`,
            writeMsTotal,
            res.finds.noFilter.durationMs,
            res.finds.withFilter.durationMs,
            res.finds.filterProjection.durationMs,
            res.finds.filterProjectionSort.durationMs,
            res.updates.withFilter.durationMs,
            res.updates.withoutFilter.durationMs,
            res.deleteWithFilter.durationMs,
            res.totalDurationMs
          ].join(',')
        );
      }
    }
    return lines.join('\n');
  }
}
