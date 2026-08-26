import { isTauri } from "@tauri-apps/api/core";
import * as React from "react";

import { invokeTauri } from "@/shared/api/tauri";

/** Nested website panes share one WKWebView flag; count open embeds. */
let opaqueEmbedDepth = 0;

async function setDrawsBackground(draws: boolean) {
  try {
    await invokeTauri("set_main_webview_draws_background", { draws });
  } catch (error) {
    console.warn("set_main_webview_draws_background failed", error);
  }
}

/**
 * macOS Tauri only: make the parent WKWebView opaque while an iframe is
 * mounted. Transparent WKWebView (`drawsBackground=false`) does not paint
 * iframes, so the DMG website tab is blank while web/mobile are fine.
 */
export function useOpaqueDesktopEmbed(active: boolean) {
  React.useEffect(() => {
    if (!active || !isTauri()) return;
    opaqueEmbedDepth += 1;
    if (opaqueEmbedDepth === 1) {
      void setDrawsBackground(true);
    }
    return () => {
      opaqueEmbedDepth = Math.max(0, opaqueEmbedDepth - 1);
      if (opaqueEmbedDepth === 0) {
        void setDrawsBackground(false);
      }
    };
  }, [active]);
}
