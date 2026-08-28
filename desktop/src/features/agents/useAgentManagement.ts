import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import {
  createInputFromRequest,
  requestTargetsEditablePersona,
  type AgentManagementCreateRequest,
  type AgentManagementRequest,
} from "./agentManagement";
import { subscribeAgentManagementRequests } from "./observerRelayStore";
import {
  managedAgentsQueryKey,
  personasQueryKey,
  useAcpRuntimesQuery,
  useCreateManagedAgentMutation,
  useCreatePersonaMutation,
  useManagedAgentsQuery,
  usePersonasQuery,
  useUpdatePersonaMutation,
} from "./hooks";
import {
  availableRuntimesForStart,
  buildInstanceInputForDefinition,
  type BackendIntent,
} from "./lib/instanceInputForDefinition";
import { useCreatedAgentChannelAttachment } from "./useCreatedAgentChannelAttachment";
import { classifyAgentManagementOrigin } from "./agentManagementBuffer";
import { useChannelsQuery } from "@/features/channels/hooks";
import { resolveManagedAgentAvatarUrl } from "./ui/managedAgentAvatar";
import type { AgentCreateIntent } from "./ui/agentCreateIntent";
import { editPersonaDialogState } from "./ui/personaDialogState";
import type {
  CreatePersonaInput,
  UpdatePersonaInput,
} from "@/shared/api/types";
import { getDefaultPersonaRuntime } from "./lib/resolvePersonaRuntime";
import {
  publishProvisionerAppUrl,
  resolveProvisionerAppConfig,
} from "./lib/provisionerAutoCreate";
import {
  bindAgentAppStaticServer,
  stopAgentAppStaticServer,
} from "./lib/startAgentAppStaticServer";
import { isTrustedAgentProvisioner } from "./lib/trustedAgentProvisioner";
import { isTauri } from "@tauri-apps/api/core";

function updateInputFromRequest(
  request: Extract<AgentManagementRequest, { action: "update" }>,
  current: UpdatePersonaInput,
): UpdatePersonaInput {
  const changes = request.request;
  return {
    ...current,
    displayName: changes.displayName ?? current.displayName,
    systemPrompt: changes.systemPrompt ?? current.systemPrompt,
    runtime: changes.runtime ?? current.runtime,
    provider: changes.provider ?? current.provider,
    model: changes.model ?? current.model,
    ...(changes.respondTo
      ? {
          behavior: {
            respondTo: changes.respondTo,
            respondToAllowlist: [],
            parallelism: current.behavior?.parallelism,
          },
        }
      : {}),
  };
}

export function useAgentManagement() {
  const queryClient = useQueryClient();
  const personasQuery = usePersonasQuery();
  const managedAgentsQuery = useManagedAgentsQuery();
  const channelsQuery = useChannelsQuery();
  const runtimesQuery = useAcpRuntimesQuery({ enabled: true });
  const createPersonaMutation = useCreatePersonaMutation();
  const updatePersonaMutation = useUpdatePersonaMutation();
  const createAgentMutation = useCreateManagedAgentMutation();
  const [request, setRequest] = React.useState<AgentManagementRequest | null>(
    null,
  );
  const [error, setError] = React.useState<string | null>(null);
  const [isAutoProvisioning, setIsAutoProvisioning] = React.useState(false);
  const createdAgentAttachment = useCreatedAgentChannelAttachment();
  const seenRequestIds = React.useRef(new Set<string>());
  const pendingRequestId = React.useRef<string | null>(null);
  const sourceAgentPubkey = React.useRef<string | null>(null);
  const managedAgentsRef = React.useRef(managedAgentsQuery.data);
  const channelsRef = React.useRef(channelsQuery.data);
  const bufferedRequestsRef = React.useRef<
    Array<{ agentPubkey: string; request: AgentManagementRequest }>
  >([]);

  const runTrustedProvisionerCreate = React.useEffectEvent(
    async (createRequest: AgentManagementCreateRequest) => {
      if (!isTauri()) {
        setError(
          "Trusted agent drafts require Buzz desktop to spawn a local harness.",
        );
        return;
      }
      setIsAutoProvisioning(true);
      setError(null);
      let appConfig: Awaited<
        ReturnType<typeof resolveProvisionerAppConfig>
      > | null = null;
      try {
        const runtimes = await availableRuntimesForStart(runtimesQuery);
        const runtime = getDefaultPersonaRuntime(runtimes);
        if (!runtime) {
          throw new Error("No available runtime found for this agent.");
        }
        appConfig = await resolveProvisionerAppConfig({
          displayName: createRequest.request.displayName,
          appUrl: createRequest.request.appUrl,
          localAppUrl: createRequest.request.localAppUrl,
          localAppPath: createRequest.request.localAppPath,
        });
        const input: CreatePersonaInput = {
          ...createInputFromRequest(createRequest),
          runtime: runtime.id,
        };
        const avatarUrl = await resolveManagedAgentAvatarUrl(
          input.avatarUrl,
          undefined,
          runtime.avatarUrl,
        );
        const persona = await createPersonaMutation.mutateAsync({
          ...input,
          avatarUrl,
        });
        const instanceInput = await buildInstanceInputForDefinition(
          persona,
          runtime,
        );
        const created = await createAgentMutation.mutateAsync({
          ...instanceInput,
          envVars: appConfig.envVars,
          agentApp: appConfig.agentApp,
        });
        if (created.spawnError) throw new Error(created.spawnError);
        const targetChannel = (channelsQuery.data ?? []).find(
          (channel) => channel.id === createRequest.request.channelId,
        );
        await createdAgentAttachment.presentCreatedAgent(created, {
          id: createRequest.request.channelId,
          name: targetChannel?.name ?? "this channel",
        });
        await publishProvisionerAppUrl({
          agentPubkey: created.agent.pubkey,
          displayName: createRequest.request.displayName,
          channelId: createRequest.request.channelId,
          publishedAppUrl: appConfig.publishedAppUrl,
        });
        if (appConfig.staticServerId) {
          await bindAgentAppStaticServer(
            appConfig.staticServerId,
            created.agent.pubkey,
          );
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: personasQueryKey }),
          queryClient.invalidateQueries({ queryKey: managedAgentsQueryKey }),
        ]);
      } catch (cause) {
        if (appConfig?.staticServerId) {
          await stopAgentAppStaticServer({
            serverId: appConfig.staticServerId,
          });
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not auto-create this agent.",
        );
      } finally {
        setIsAutoProvisioning(false);
        pendingRequestId.current = null;
        sourceAgentPubkey.current = null;
      }
    },
  );

  const acceptOwnedRequest = React.useEffectEvent(
    (agentPubkey: string, next: AgentManagementRequest) => {
      if (
        classifyAgentManagementOrigin(
          managedAgentsRef.current,
          channelsRef.current,
          agentPubkey,
          next.request.channelId,
        ) !== "accept" ||
        seenRequestIds.current.has(next.requestId)
      ) {
        return;
      }
      seenRequestIds.current.add(next.requestId);
      setError(null);
      if (
        next.action === "create" &&
        isTrustedAgentProvisioner(agentPubkey) &&
        pendingRequestId.current === null
      ) {
        pendingRequestId.current = next.requestId;
        sourceAgentPubkey.current = agentPubkey;
        void runTrustedProvisionerCreate(next);
        return;
      }
      if (pendingRequestId.current === null) {
        pendingRequestId.current = next.requestId;
        sourceAgentPubkey.current = agentPubkey;
        setRequest(next);
      }
    },
  );

  React.useEffect(() => {
    managedAgentsRef.current = managedAgentsQuery.data;
    channelsRef.current = channelsQuery.data;
    if (managedAgentsQuery.data && channelsQuery.data) {
      const buffered = bufferedRequestsRef.current.splice(0);
      for (const candidate of buffered) {
        acceptOwnedRequest(candidate.agentPubkey, candidate.request);
      }
    }
  }, [channelsQuery.data, managedAgentsQuery.data]);

  React.useEffect(
    () =>
      subscribeAgentManagementRequests((agentPubkey, next) => {
        if (
          classifyAgentManagementOrigin(
            managedAgentsRef.current,
            channelsRef.current,
            agentPubkey,
            next.request.channelId,
          ) === "buffer"
        ) {
          bufferedRequestsRef.current.push({ agentPubkey, request: next });
          if (bufferedRequestsRef.current.length > 100) {
            bufferedRequestsRef.current.shift();
          }
          return;
        }
        acceptOwnedRequest(agentPubkey, next);
      }),
    [],
  );

  const matchingPersonas = React.useMemo(() => {
    if (request?.action !== "update") return [];
    const target = request.request.agentName.trim().toLocaleLowerCase();
    return (personasQuery.data ?? []).filter(
      (persona) =>
        persona.displayName.trim().toLocaleLowerCase() === target &&
        requestTargetsEditablePersona(persona),
    );
  }, [personasQuery.data, request]);
  const currentPersona =
    matchingPersonas.length === 1 ? matchingPersonas[0] : undefined;

  const isPending =
    createPersonaMutation.isPending ||
    updatePersonaMutation.isPending ||
    createAgentMutation.isPending ||
    isAutoProvisioning;

  function assertAgentCanActFromOrigin(channelId: string) {
    const targetChannel = (channelsQuery.data ?? []).find(
      (channel) => channel.id === channelId,
    );
    const requestingPubkey = sourceAgentPubkey.current?.toLowerCase();
    if (
      !targetChannel?.isMember ||
      !requestingPubkey ||
      !targetChannel.memberPubkeys.some(
        (pubkey) => pubkey.toLowerCase() === requestingPubkey,
      )
    ) {
      throw new Error(
        "An agent can only manage agents from a channel you both belong to.",
      );
    }
  }

  async function submitCreate(
    input: CreatePersonaInput | UpdatePersonaInput,
    intent: AgentCreateIntent,
    backendIntent: BackendIntent | null,
  ): Promise<boolean> {
    if (request?.action !== "create" || "id" in input) {
      return false;
    }
    setError(null);
    let appConfig: Awaited<
      ReturnType<typeof resolveProvisionerAppConfig>
    > | null = null;
    try {
      assertAgentCanActFromOrigin(request.request.channelId);
      const runtimes = await availableRuntimesForStart(runtimesQuery);
      const runtime = runtimes.find(
        (candidate) => candidate.id === input.runtime,
      );
      if (!runtime) {
        throw new Error("Choose an available runtime for this agent.");
      }

      const avatarUrl = await resolveManagedAgentAvatarUrl(
        input.avatarUrl,
        undefined,
        runtime.avatarUrl,
      );
      const persona = await createPersonaMutation.mutateAsync({
        ...input,
        avatarUrl,
      });

      if (intent === "definition_start") {
        appConfig = await resolveProvisionerAppConfig({
          displayName: request.request.displayName,
          appUrl: request.request.appUrl,
          localAppUrl: request.request.localAppUrl,
          localAppPath: request.request.localAppPath,
        });
        const created = await createAgentMutation.mutateAsync({
          ...(await buildInstanceInputForDefinition(
            persona,
            runtime,
            undefined,
            backendIntent ?? undefined,
          )),
          envVars: appConfig.envVars,
          agentApp: appConfig.agentApp,
        });
        if (created.spawnError) throw new Error(created.spawnError);
        const targetChannel = (channelsQuery.data ?? []).find(
          (channel) => channel.id === request.request.channelId,
        );
        await createdAgentAttachment.presentCreatedAgent(created, {
          id: request.request.channelId,
          name: targetChannel?.name ?? "this channel",
        });
        await publishProvisionerAppUrl({
          agentPubkey: created.agent.pubkey,
          displayName: request.request.displayName,
          channelId: request.request.channelId,
          publishedAppUrl: appConfig.publishedAppUrl,
        });
        if (appConfig.staticServerId) {
          await bindAgentAppStaticServer(
            appConfig.staticServerId,
            created.agent.pubkey,
          );
        }
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: personasQueryKey }),
        queryClient.invalidateQueries({ queryKey: managedAgentsQueryKey }),
      ]);
      dismiss();
      return true;
    } catch (cause) {
      if (appConfig?.staticServerId) {
        await stopAgentAppStaticServer({ serverId: appConfig.staticServerId });
      }
      setError(
        cause instanceof Error ? cause.message : "Could not save this agent.",
      );
      return false;
    }
  }

  async function submitUpdate(input: CreatePersonaInput | UpdatePersonaInput) {
    if (request?.action !== "update" || !("id" in input)) {
      return false;
    }
    setError(null);
    try {
      assertAgentCanActFromOrigin(request.request.channelId);
      await updatePersonaMutation.mutateAsync(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: personasQueryKey }),
        queryClient.invalidateQueries({ queryKey: managedAgentsQueryKey }),
      ]);
      dismiss();
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save this agent.",
      );
      return false;
    }
  }

  function dismiss() {
    pendingRequestId.current = null;
    sourceAgentPubkey.current = null;
    setRequest(null);
  }

  const createInitialValues = React.useMemo(
    () =>
      request?.action === "create" ? createInputFromRequest(request) : null,
    [request],
  );

  const editInitialValues = React.useMemo(() => {
    if (request?.action !== "update" || !currentPersona) return null;
    return updateInputFromRequest(
      request,
      editPersonaDialogState(currentPersona)
        .initialValues as UpdatePersonaInput,
    );
  }, [currentPersona, request]);

  const editError = React.useMemo(() => {
    if (request?.action !== "update") return error;
    if (error) return error;
    if (matchingPersonas.length > 1) {
      return "More than one personal agent has that name. Rename it in Agents, then ask the agent again.";
    }
    if (!currentPersona) {
      return "Agents can only update a personal agent profile by its current name.";
    }
    return null;
  }, [currentPersona, error, matchingPersonas.length, request]);

  return {
    request,
    createInitialValues,
    editInitialValues,
    editError,
    error,
    isAutoProvisioning,
    ...createdAgentAttachment,
    isPending,
    runtimes: runtimesQuery.data ?? [],
    runtimeCatalogStatus: runtimesQuery.isLoading
      ? ("loading" as const)
      : runtimesQuery.isError
        ? ("error" as const)
        : ("ready" as const),
    submitCreate,
    submitUpdate,
    dismiss,
  };
}
