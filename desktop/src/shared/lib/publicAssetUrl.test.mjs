import assert from "node:assert/strict";
import test from "node:test";

import { publicAssetUrl } from "./publicAssetUrl.ts";

test("publicAssetUrl prepends Vite base and strips a leading slash", () => {
  const base = import.meta.env.BASE_URL;
  assert.equal(
    publicAssetUrl("/onboarding/starter-team/fizz.png"),
    `${base}onboarding/starter-team/fizz.png`,
  );
  assert.equal(
    publicAssetUrl("landing/buzz-wordmark.png"),
    `${base}landing/buzz-wordmark.png`,
  );
});
