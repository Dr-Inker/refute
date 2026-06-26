/**
 * Map over items with a bounded number of concurrent workers, preserving order.
 * Never rejects on individual failures — fn is responsible for catching; this just
 * caps parallelism so a wide panel doesn't open N sockets at once.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workerCount = Math.max(1, Math.min(Math.floor(limit), items.length || 1));

  async function worker(): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= items.length) break;
      results[i] = await fn(items[i]!, i);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
