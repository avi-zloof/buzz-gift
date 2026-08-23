import 'package:hooks_riverpod/hooks_riverpod.dart';

import '../../shared/mentions/agent_identity_provider.dart';
import '../../shared/relay/relay.dart';
import 'channel_management_provider.dart';

/// Channel-member relay agents (kind:10100) with a published `app_url`.
final channelAgentAppsProvider = Provider.autoDispose
    .family<List<ChannelAgentApp>, String>((ref, channelId) {
      final relayAgents =
          ref.watch(agentDirectoryProvider).asData?.value ??
          const <AgentDirectoryEntry>[];
      final members =
          ref.watch(channelMembersProvider(channelId)).asData?.value ??
          const <ChannelMember>[];
      final memberPubkeys = {
        for (final member in members) member.pubkey.toLowerCase(),
      };
      return listChannelAgentAppsFromRelayProfiles(
        relayAgents: [
          for (final agent in relayAgents)
            (
              pubkey: agent.pubkey,
              name: agent.displayName?.trim().isNotEmpty == true
                  ? agent.displayName!.trim()
                  : agent.pubkey,
              appUrl: agent.appUrl,
            ),
        ],
        memberPubkeys: memberPubkeys,
      );
    });
