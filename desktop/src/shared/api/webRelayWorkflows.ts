import { getIdentity, signWebRelayEvent } from "@/shared/api/tauriIdentity";
import type {
  ApprovalActionResponse,
  RelayEvent,
  TriggerWorkflowResponse,
  Workflow,
  WorkflowApproval,
  WorkflowRun,
  WorkflowSaveResult,
} from "@/shared/api/types";
import {
  webRelayQuery,
  webRelaySubmitSignedEvent,
} from "@/shared/api/webRelayHttp";

const KIND_WORKFLOW_DEF = 30620;
const KIND_WORKFLOW_DELETE = 5;
const KIND_WORKFLOW_TRIGGER = 46020;
const KIND_APPROVAL_GRANT = 46030;
const KIND_APPROVAL_DENY = 46031;

function getTag(tags: string[][], name: string): string | null {
  return tags.find((tag) => tag[0] === name)?.[1] ?? null;
}

function parseDefinitionYaml(yaml: string): Record<string, unknown> {
  try {
    // Minimal YAML-to-object for workflow name extraction; full body is passed through.
    const lines = yaml.split("\n");
    const result: Record<string, unknown> = {};
    for (const line of lines) {
      const match = /^(\w+):\s*(.+)$/.exec(line.trim());
      if (match) {
        const [, key, value] = match;
        if (key && value) {
          result[key] = value.replace(/^["']|["']$/g, "");
        }
      }
    }
    return result;
  } catch {
    return {};
  }
}

function workflowFromEvent(ev: RelayEvent): Workflow {
  const id = getTag(ev.tags ?? [], "d") ?? "";
  const channelId = getTag(ev.tags ?? [], "h");
  const definition = parseDefinitionYaml(ev.content ?? "");
  const name =
    typeof definition.name === "string" && definition.name.trim().length > 0
      ? definition.name.trim()
      : id;
  const ts = ev.created_at;
  return {
    id,
    revision: ev.id,
    name,
    ownerPubkey: ev.pubkey,
    channelId: channelId ?? null,
    definition,
    status: "active",
    createdAt: ts,
    updatedAt: ts,
  };
}

export async function webGetChannelWorkflows(
  channelId: string,
): Promise<Workflow[]> {
  const events = await webRelayQuery([
    { kinds: [KIND_WORKFLOW_DEF], "#h": [channelId] },
  ]);
  return events.map(workflowFromEvent);
}

export async function webGetChannelsWorkflows(
  channelIds: string[],
): Promise<Workflow[]> {
  if (channelIds.length === 0) {
    return [];
  }
  const events = await webRelayQuery([
    { kinds: [KIND_WORKFLOW_DEF], "#h": channelIds },
  ]);
  return events.map(workflowFromEvent);
}

export async function webGetWorkflow(workflowId: string): Promise<Workflow> {
  const events = await webRelayQuery([
    { kinds: [KIND_WORKFLOW_DEF], "#d": [workflowId], limit: 1 },
  ]);
  const ev = events[0];
  if (!ev) {
    throw new Error("workflow not found");
  }
  return workflowFromEvent(ev);
}

export async function webCreateWorkflow(
  channelId: string,
  yamlDefinition: string,
): Promise<WorkflowSaveResult> {
  const workflowId = crypto.randomUUID();
  const signed = await signWebRelayEvent({
    kind: KIND_WORKFLOW_DEF,
    content: yamlDefinition,
    tags: [
      ["d", workflowId],
      ["h", channelId],
    ],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected workflow create");
  }

  let webhookSecret: string | null = null;
  try {
    const payload = JSON.parse(
      result.message.replace(/^response:/, "") || "{}",
    ) as { webhook_secret?: string };
    webhookSecret = payload.webhook_secret ?? null;
  } catch {
    webhookSecret = null;
  }

  const identity = await getIdentity();
  const now = Math.floor(Date.now() / 1_000);
  const definition = parseDefinitionYaml(yamlDefinition);
  const name =
    typeof definition.name === "string" && definition.name.trim().length > 0
      ? definition.name.trim()
      : workflowId;

  return {
    workflow: {
      id: workflowId,
      revision: signed.id,
      name,
      ownerPubkey: identity.pubkey,
      channelId,
      definition,
      status: "active",
      createdAt: now,
      updatedAt: now,
    },
    webhookSecret,
  };
}

export async function webUpdateWorkflow(
  workflowId: string,
  yamlDefinition: string,
): Promise<WorkflowSaveResult> {
  const prior = await webGetWorkflow(workflowId);
  const channelId = prior.channelId;
  if (!channelId) {
    throw new Error("workflow channel id not found");
  }

  const signed = await signWebRelayEvent({
    kind: KIND_WORKFLOW_DEF,
    content: yamlDefinition,
    tags: [
      ["d", workflowId],
      ["h", channelId],
    ],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected workflow update");
  }

  const now = Math.floor(Date.now() / 1_000);
  const definition = parseDefinitionYaml(yamlDefinition);
  const name =
    typeof definition.name === "string" && definition.name.trim().length > 0
      ? definition.name.trim()
      : workflowId;

  return {
    workflow: {
      ...prior,
      revision: signed.id,
      name,
      definition,
      updatedAt: now,
    },
    webhookSecret: null,
  };
}

export async function webDeleteWorkflow(
  workflowId: string,
  ownerPubkey: string,
): Promise<void> {
  const coord = `30620:${ownerPubkey.toLowerCase()}:${workflowId}`;
  const signed = await signWebRelayEvent({
    kind: KIND_WORKFLOW_DELETE,
    content: "",
    tags: [["a", coord]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected workflow delete");
  }
}

export async function webGetWorkflowRuns(): Promise<WorkflowRun[]> {
  return [];
}

export async function webGetRunApprovals(): Promise<WorkflowApproval[]> {
  return [];
}

export async function webTriggerWorkflow(
  workflowId: string,
): Promise<TriggerWorkflowResponse> {
  const signed = await signWebRelayEvent({
    kind: KIND_WORKFLOW_TRIGGER,
    content: "",
    tags: [["d", workflowId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected workflow trigger");
  }

  let runId = "";
  let status = "pending";
  try {
    const payload = JSON.parse(
      result.message.replace(/^response:/, "") || "{}",
    ) as { run_id?: string; status?: string };
    runId = payload.run_id ?? "";
    status = payload.status ?? status;
  } catch {
    runId = result.event_id;
  }

  return { runId, workflowId, status };
}

export async function webGrantApproval(
  token: string,
  note?: string,
): Promise<ApprovalActionResponse> {
  const signed = await signWebRelayEvent({
    kind: KIND_APPROVAL_GRANT,
    content: note ?? "",
    tags: [["t", token]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected approval grant");
  }
  return {
    token,
    status: "granted",
    runId: "",
    workflowId: "",
  };
}

export async function webDenyApproval(
  token: string,
  note?: string,
): Promise<ApprovalActionResponse> {
  const signed = await signWebRelayEvent({
    kind: KIND_APPROVAL_DENY,
    content: note ?? "",
    tags: [["t", token]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected approval deny");
  }
  return {
    token,
    status: "denied",
    runId: "",
    workflowId: "",
  };
}
