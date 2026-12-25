/**
 * Applies items one at a time, in order. An item that fails is reported and the rest still run: Baileys hands over
 * updates in batches, and one it can't process must not take the others with it (see #81).
 */
export async function applyEach<T>(
  items: Iterable<T>,
  apply: (item: T) => Promise<void>,
  onError: (error: any, item: T) => void,
): Promise<void> {
  for (const item of items) {
    try {
      await apply(item);
    } catch (error) {
      onError(error, item);
    }
  }
}
