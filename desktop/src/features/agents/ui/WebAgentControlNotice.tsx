import { Info } from "lucide-react";

import { Card, CardContent } from "@/shared/ui/card";

type WebAgentControlNoticeProps = {
  variant: "directory" | "persona-start" | "allowlist-edit";
};

const COPY: Record<
  WebAgentControlNoticeProps["variant"],
  { title: string; body: string }
> = {
  directory: {
    title: "Relay agents are read-only on web",
    body: "Who-can-instruct settings (owner-only, anyone, selected people) are loaded from kind:10100 profile events. Editing allowlists or starting local harnesses requires Buzz desktop.",
  },
  "persona-start": {
    title: "Local agent start requires Buzz desktop",
    body: "The web client can @mention live relay agents (kind:10100) already channel members. To spawn a harness from a persona, install Buzz desktop — OS process control is not available in the browser.",
  },
  "allowlist-edit": {
    title: "Allowlist editing is desktop-only",
    body: "Respond-to and selected-people allowlists are republished with the agent harness on desktop. Web shows the current relay profile (kind:10100) read-only.",
  },
};

export function WebAgentControlNotice({
  variant,
}: WebAgentControlNoticeProps) {
  const { title, body } = COPY[variant];

  return (
    <Card data-testid={`web-agent-control-notice-${variant}`}>
      <CardContent className="flex items-start gap-3 py-4 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p className="font-medium text-foreground">{title}</p>
          <p>{body}</p>
        </div>
      </CardContent>
    </Card>
  );
}
