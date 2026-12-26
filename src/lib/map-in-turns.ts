const TURN_MS = 20;

/** `Array.map` for slow work on the server: it pauses about every 20 ms so other requests are answered in between. */
export async function mapInTurns<T, R>(items: T[], change: (item: T) => R): Promise<R[]> {
  const output: R[] = [];
  let turn = performance.now();
  for (const item of items) {
    if (performance.now() - turn > TURN_MS) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      turn = performance.now();
    }
    output.push(change(item));
  }
  return output;
}
