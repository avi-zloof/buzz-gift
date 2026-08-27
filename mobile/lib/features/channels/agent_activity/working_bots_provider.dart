import 'package:hooks_riverpod/hooks_riverpod.dart';

import '../../../shared/mentions/agent_identity_provider.dart';
import '../../../shared/profile/user_cache_provider.dart';
import '../channel_management_provider.dart';
import '../channel_typing_provider.dart';

/// Derived provider that computes which bot members in a channel are currently
/// typing (i.e. "working"). Returns a set of lowercase pubkeys.
///
/// Combines channel member roles, relay agent directory, and profile ownership
/// so remote and allowlisted agents are recognized as working.
final workingBotPubkeysProvider = Provider.autoDispose
    .family<Set<String>, String>((ref, channelId) {
      final typingEntries = ref.watch(channelTypingProvider(channelId));
      final membersAsync = ref.watch(channelMembersProvider(channelId));
      final allMembers = membersAsync.asData?.value ?? const <ChannelMember>[];
      final knownAgents = ref.watch(knownAgentPubkeysProvider);
      final userCache = ref.watch(userCacheProvider);

      final botPubkeys = <String>{
        for (final m in allMembers)
          if (m.isBot) m.pubkey.toLowerCase(),
        for (final pk in knownAgents) pk.toLowerCase(),
      };

      return <String>{
        for (final e in typingEntries)
          if (botPubkeys.contains(e.pubkey.toLowerCase()) ||
              userCache[e.pubkey.toLowerCase()]?.isAgent == true)
            e.pubkey.toLowerCase(),
      };
    });
