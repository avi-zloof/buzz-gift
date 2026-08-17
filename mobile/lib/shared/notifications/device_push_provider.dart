import 'dart:io';

import 'package:hooks_riverpod/hooks_riverpod.dart';

import '../auth/auth.dart';
import '../deeplink/deep_link.dart';
import '../deeplink/pending_deep_link_provider.dart';
import '../relay/relay.dart';
import '../theme/theme_provider.dart';
import 'device_push_service.dart';
import 'local_notifications_service.dart';

/// Initializes remote-notification open handling once per app boot.
final devicePushDeepLinkInitProvider = Provider<void>((ref) {
  DevicePushService.instance.initialize(
    onRemoteOpen: (payload) {
      final channelId = payload['channelId'];
      final messageId = payload['messageId'];
      if (channelId != null &&
          channelId.isNotEmpty &&
          messageId != null &&
          messageId.isNotEmpty) {
        ref
            .read(pendingDeepLinkProvider.notifier)
            .parkLink(
              MessageDeepLink(
                channelId: channelId,
                messageId: messageId,
                threadRootId: payload['threadRootId'],
              ),
            );
      }
    },
  );
});

/// Registers for remote notifications and publishes kind:30351 when ready.
final devicePushRegistrationProvider = Provider<void>((ref) {
  ref.watch(devicePushDeepLinkInitProvider);
  if (!Platform.isIOS) return;

  final auth = ref.watch(authProvider).value;
  if (auth?.status != AuthStatus.authenticated) return;

  final community = auth?.community;
  final nsec = community?.nsec;
  if (community == null || nsec == null || nsec.isEmpty) return;

  final session = ref.watch(relaySessionProvider);
  if (session.status != SessionStatus.connected) return;

  ref.watch(_devicePushSyncProvider);
});

final _devicePushSyncProvider = FutureProvider<void>((ref) async {
  final auth = ref.watch(authProvider).value;
  final community = auth?.community;
  final nsec = community?.nsec;
  if (community == null || nsec == null || nsec.isEmpty) return;

  final relay = SignedEventRelay(
    session: ref.read(relaySessionProvider.notifier),
    nsec: nsec,
  );
  final pubkey = relay.pubkey;
  if (pubkey == null) return;

  final prefs = ref.read(savedPrefsProvider);
  await LocalNotificationsService.instance.requestPermissionsIfNeeded();
  await DevicePushService.instance.registerForRemoteNotificationsIfNeeded();

  // APNs token delivery is async; retry briefly after registration.
  for (var attempt = 0; attempt < 6; attempt++) {
    await DevicePushService.instance.publishEndpointIfNeeded(
      prefs: prefs,
      relay: relay,
      pubkey: pubkey,
    );
    final publishedKey =
        'buzz.device-push.published-token.v1:${pubkey.toLowerCase()}';
    final pending = await DevicePushService.instance.pendingToken(prefs);
    if (pending != null && prefs.getString(publishedKey) == pending) {
      return;
    }
    await Future<void>.delayed(const Duration(seconds: 2));
  }
});
