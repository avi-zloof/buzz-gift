import 'package:hooks_riverpod/hooks_riverpod.dart';

import '../../shared/relay/relay.dart';

/// Channel websites from the latest kind:40150 event for a channel.
final channelWebsitesProvider = FutureProvider.autoDispose
    .family<List<ChannelWebsite>, String>((ref, channelId) async {
      final session = ref.watch(relaySessionProvider.notifier);
      final events = await session.fetchHistory(
        NostrFilters.channelWebsites(channelId),
      );
      if (events.isEmpty) return const [];
      return parseChannelWebsitesContent(events.first.content);
    });
