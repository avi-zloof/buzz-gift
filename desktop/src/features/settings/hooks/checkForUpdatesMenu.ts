/** Event emitted by the macOS app menu "Check for Updates…" item. */
export const CHECK_FOR_UPDATES_EVENT = "check-for-updates";

type Unlisten = () => void;

type ListenFn = (
  event: string,
  handler: () => void,
) => Promise<Unlisten> | Unlisten;

/**
 * Subscribe to the native macOS Check for Updates… app-menu event.
 * No-op on the web client. Matches the listen/dispose pattern in useTrayMenu.
 */
export function subscribeCheckForUpdatesMenu({
  isWeb,
  listen,
  checkForUpdate,
}: {
  isWeb: boolean;
  listen: ListenFn;
  checkForUpdate: () => void | Promise<void>;
}): Unlisten {
  if (isWeb) {
    return () => {};
  }

  let disposed = false;
  let unlisten: Unlisten | undefined;

  void Promise.resolve(
    listen(CHECK_FOR_UPDATES_EVENT, () => {
      void checkForUpdate();
    }),
  ).then((nextUnlisten) => {
    if (disposed) {
      nextUnlisten();
      return;
    }
    unlisten = nextUnlisten;
  });

  return () => {
    disposed = true;
    unlisten?.();
  };
}
