export async function measureMs<T>(fn: () => Promise<T>): Promise<{ result: T; durationMs: number }> {
  const start = performance.now();
  const result = await fn();
  const durationMs = Number((performance.now() - start).toFixed(3));
  return { result, durationMs };
}
