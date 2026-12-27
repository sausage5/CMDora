/**
 * Sends values one at a time, merging whatever arrives while a send is in
 * flight. Backend calls run in parallel, so this is what keeps them in order.
 */
export function createSerialSender<T>(
  send: (value: T) => Promise<unknown>,
  merge: (pending: T, next: T) => T,
  onError: (error: unknown) => void,
): (value: T) => void {
  let pending: { value: T } | undefined;
  let sending = false;

  async function drain() {
    sending = true;
    while (pending) {
      const { value } = pending;
      pending = undefined;
      try {
        await send(value);
      } catch (error) {
        onError(error);
      }
    }
    sending = false;
  }

  return (value) => {
    pending = { value: pending ? merge(pending.value, value) : value };
    if (!sending) void drain();
  };
}
