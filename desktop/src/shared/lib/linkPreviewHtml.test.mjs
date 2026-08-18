import assert from "node:assert/strict";
import test from "node:test";

import {
  extractImageUrl,
  extractLinkPreviewMetadataFromHtml,
} from "./linkPreviewHtml.ts";

test("extractLinkPreviewMetadataFromHtml prefers OpenGraph fields", () => {
  const html = `<meta content="Buzz" property="og:site_name">
    <meta content="Rich previews &amp; cards" property="og:title">
    <meta content="Safe &amp; useful previews" property="og:description">
    <title>Fallback</title>`;
  assert.deepEqual(extractLinkPreviewMetadataFromHtml(html), {
    title: "Rich previews & cards",
    siteName: "Buzz",
    description: "Safe & useful previews",
  });
});

test("extractImageUrl resolves relative OpenGraph image URLs", () => {
  const html =
    '<meta content="/assets/preview.png" property="og:image">';
  assert.equal(
    extractImageUrl(html, "https://example.com/docs/page"),
    "https://example.com/assets/preview.png",
  );
});
