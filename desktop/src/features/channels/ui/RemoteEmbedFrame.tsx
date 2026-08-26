import type * as React from "react";

import { useOpaqueDesktopEmbed } from "@/features/channels/useOpaqueDesktopEmbed";

type RemoteEmbedFrameProps = {
  src: string;
  title: string;
  testId: string;
  onLoad?: React.ReactEventHandler<HTMLIFrameElement>;
};

/**
 * Fill the pane with an iframe that has a real used size on WKWebView.
 * Flex-item iframes often collapse to 0 height in Safari/Tauri.
 */
export function RemoteEmbedFrame({
  src,
  title,
  testId,
  onLoad,
}: RemoteEmbedFrameProps) {
  useOpaqueDesktopEmbed(true);

  return (
    <div className="relative min-h-0 flex-1 bg-background">
      <iframe
        className="absolute inset-0 h-full w-full border-0 bg-background"
        data-testid={testId}
        onLoad={onLoad}
        src={src}
        title={title}
      />
    </div>
  );
}
