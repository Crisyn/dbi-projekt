# K6 Step 3 Benchmark Suite (Extra Points)

`step3-benchmark.js` drives the full Step 3 scaling benchmark (`100`, `1,000`, `100,000` writes + 4 Finds + 2 Updates + 1 Delete) across both `indexEnabled=false` and `indexEnabled=true`, followed by concurrent Virtual User load across all 4 Find modes and the Aggregation query.

## Run with Docker Compose

1. Start MongoDB and the backend API:
   ```bash
   docker compose up -d mongo
   npm run dev:backend
   ```
2. Run the K6 benchmark:
   ```bash
   mkdir -p k6/results
   npm run k6:step3
   ```

## Include Relational DB & Cloud Atlas

Once your teammate's relational API is running on `:4001`, run:
```bash
K6_TARGETS="mongo-embedded,mongo-referencing,relational" docker compose --profile benchmark run --rm -e K6_TARGETS k6 run /scripts/step3-benchmark.js
```

## Quick Smoke Run (Smaller Scale)

```bash
K6_SCALES="100,1000" K6_ITERATIONS=5 docker compose --profile benchmark run --rm -e K6_SCALES -e K6_ITERATIONS k6 run /scripts/step3-benchmark.js
```
