import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';

import '../../shared/relay/relay.dart';

/// A single typing indicator entry.
@immutable
class TypingEntry {
  final String pubkey;
  final String? threadHeadId;
  final int expiresAtMs;
  final int firstSeenAtMs;

  const TypingEntry({
    required this.pubkey,
    this.threadHeadId,
    required this.expiresAtMs,
    this.firstSeenAtMs = 0,
  });
}

/// Tracks who is currently typing in a specific channel.
///
/// Subscribes to kind:20002 (typing indicator) events via websocket.
/// Entries expire after 8 seconds (matching the desktop TTL).
class ChannelTypingNotifier extends Notifier<List<TypingEntry>> {
  static const _ttlMs = 8000;
  static const _pruneIntervalMs = 1000;

  final String channelId;
  void Function()? _unsubscribe;
  Timer? _pruneTimer;

  ChannelTypingNotifier(this.channelId);

  @override
  List<TypingEntry> build() {
    final sessionState = ref.watch(relaySessionProvider);

    ref.onDispose(() {
      _unsubscribe?.call();
      _unsubscribe = null;
      _pruneTimer?.cancel();
      _pruneTimer = null;
    });

    if (sessionState.status == SessionStatus.connected) {
      _subscribeLive();
    }

    return [];
  }

  void _subscribeLive() async {
    final session = ref.read(relaySessionProvider.notifier);
    _unsubscribe = await session.subscribe(
      NostrFilter(
        kinds: [EventKind.typingIndicator],
        tags: {
          '#h': [channelId],
        },
        limit: 10,
      ),
      _handleTypingEvent,
    );
  }

  void _handleTypingEvent(NostrEvent event) {
    final now = DateTime.now().millisecondsSinceEpoch;
    final threadHeadId = event.getTagValue('e');
    final pubkey = event.pubkey;

    final existingIndex = state.indexWhere(
      (e) =>
          e.pubkey.toLowerCase() == pubkey.toLowerCase() &&
          e.threadHeadId == threadHeadId,
    );
    final firstSeenAtMs = existingIndex >= 0
        ? state[existingIndex].firstSeenAtMs
        : (event.createdAt * 1000 <= now &&
                  event.createdAt * 1000 > now - _ttlMs
              ? event.createdAt * 1000
              : now);

    final entry = TypingEntry(
      pubkey: pubkey,
      threadHeadId: threadHeadId,
      expiresAtMs: now + _ttlMs,
      firstSeenAtMs: firstSeenAtMs,
    );

    final updated = [
      for (var i = 0; i < state.length; i++)
        if (i != existingIndex) state[i],
      entry,
    ];

    state = updated;
    _ensurePruneTimer();
  }

  /// Clear typing entries for a specific pubkey or all entries.
  void clear([String? pubkey]) {
    if (pubkey == null) {
      state = [];
    } else {
      final normalized = pubkey.toLowerCase();
      state = state.where((e) => e.pubkey.toLowerCase() != normalized).toList();
    }
    if (state.isEmpty) {
      _pruneTimer?.cancel();
      _pruneTimer = null;
    }
  }

  void _ensurePruneTimer() {
    _pruneTimer ??= Timer.periodic(
      const Duration(milliseconds: _pruneIntervalMs),
      (_) => _prune(),
    );
  }

  void _prune() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final pruned = state.where((e) => e.expiresAtMs > now).toList();
    state = pruned;

    if (pruned.isEmpty) {
      _pruneTimer?.cancel();
      _pruneTimer = null;
    }
  }
}

final channelTypingProvider =
    NotifierProvider.family<ChannelTypingNotifier, List<TypingEntry>, String>(
      ChannelTypingNotifier.new,
    );
