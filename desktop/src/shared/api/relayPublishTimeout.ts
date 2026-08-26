/**
 * Bound an otherwise-unbounded await so a publish cannot hang past the
 * documented op timeout. Used for `waitForRateLimit()` and the send path
 * around `ensureConnected()` / `signRelayEvent()` (INT-1428).
 */

type TimeoutHandle = number;

export function raceTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
  setTimeoutFn: (fn: () => void, ms: number) => TimeoutHandle = (fn, ms) =>
    (typeof window === "undefined" ? setTimeout : window.setTimeout)(
      fn,
      ms,
    ) as unknown as TimeoutHandle,
  clearTimeoutFn: (id: TimeoutHandle) => void = (id) =>
    (typeof window === "undefined" ? clearTimeout : window.clearTimeout)(id),
): Promise<T> {
  if (timeoutMs <= 0) {
    return Promise.reject(new Error(timeoutMessage));
  }

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeoutFn(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeoutFn(timer);
        resolve(value);
      },
      (error) => {
        clearTimeoutFn(timer);
        reject(error);
      },
    );
  });
}
