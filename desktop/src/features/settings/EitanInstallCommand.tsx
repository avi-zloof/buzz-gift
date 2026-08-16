import { Copy } from "lucide-react";

import { copyTextToClipboard } from "@/shared/lib/clipboard";
import { Button } from "@/shared/ui/button";

import { EITAN_INSTALL_COMMAND } from "./lib/eitanUpdates";

export function EitanInstallCommand({
  description = "In-app updates aren't available on this build. Install the latest version from Terminal:",
}: {
  description?: string;
}) {
  return (
    <div className="min-w-0 space-y-2" data-testid="eitan-install-command">
      <p className="text-sm font-normal text-muted-foreground">{description}</p>
      <code className="block break-all rounded-md bg-muted px-2 py-1.5 text-2xs">
        {EITAN_INSTALL_COMMAND}
      </code>
      <Button
        className="text-2xs"
        onClick={() => copyTextToClipboard(EITAN_INSTALL_COMMAND)}
        size="sm"
        type="button"
        variant="outline"
      >
        <Copy className="h-4 w-4" />
        Copy command
      </Button>
    </div>
  );
}
