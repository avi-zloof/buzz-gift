import { useQuery } from "@tanstack/react-query";

import { getIdentity } from "@/shared/api/tauriIdentity";

export function useIdentityQuery() {
  return useQuery({
    queryKey: ["identity"],
    queryFn: getIdentity,
    staleTime: Number.POSITIVE_INFINITY,
    // Missing native backend cannot be fixed by retrying; also avoids the
    // focusManager pause trap when the window is unfocused during retry.
    retry: false,
  });
}
