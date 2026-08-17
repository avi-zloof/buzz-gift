import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../deeplink/deep_link.dart';
import '../relay/nostr_models.dart';
import '../relay/signed_event_relay.dart';

const _installationIdPrefsKey = 'buzz.device-push.installation-id.v1';
const _pendingTokenPrefsKey = 'buzz.device-push.pending-token.v1';
const _publishedTokenPrefsPrefix = 'buzz.device-push.published-token.v1';

/// Bridges native APNs registration to kind:30351 endpoint publish.
class DevicePushService {
  DevicePushService._();

  static final DevicePushService instance = DevicePushService._();

  static const _channel = MethodChannel('buzz/push');

  String? _pendingToken;
  void Function(Map<String, String> payload)? _onRemoteOpen;

  Future<void> initialize({
    required void Function(Map<String, String> payload) onRemoteOpen,
  }) async {
    _onRemoteOpen = onRemoteOpen;
    _channel.setMethodCallHandler(_handleMethodCall);
  }

  Future<String?> pendingToken(SharedPreferences prefs) async {
    return _pendingToken ?? prefs.getString(_pendingTokenPrefsKey);
  }

  Future<void> registerForRemoteNotificationsIfNeeded() async {
    if (!Platform.isIOS || kIsWeb) return;
    try {
      await _channel.invokeMethod<void>('registerForRemoteNotifications');
    } catch (error, stackTrace) {
      debugPrint('[DevicePush] register failed: $error\n$stackTrace');
    }
  }

  Future<void> publishEndpointIfNeeded({
    required SharedPreferences prefs,
    required SignedEventRelay relay,
    required String pubkey,
    String defaultTopic = 'com.eitanmedical.buzz',
  }) async {
    if (!Platform.isIOS || kIsWeb) return;
    final token = await pendingToken(prefs);
    if (token == null || token.isEmpty) return;

    final publishedKey = '$_publishedTokenPrefsPrefix:${pubkey.toLowerCase()}';
    if (prefs.getString(publishedKey) == token) return;

    final installationId = await _installationId(prefs);
    final content = jsonEncode({
      'v': 1,
      'transport': 'apns',
      'token': token,
      'topic': defaultTopic,
    });

    await relay.submit(
      kind: EventKind.devicePushEndpoint,
      content: content,
      tags: [
        ['d', installationId],
      ],
    );
    await prefs.setString(publishedKey, token);
  }

  Future<String> _installationId(SharedPreferences prefs) async {
    final existing = prefs.getString(_installationIdPrefsKey);
    if (existing != null && existing.isNotEmpty) return existing;
    final generated = _randomInstallationId();
    await prefs.setString(_installationIdPrefsKey, generated);
    return generated;
  }

  String _randomInstallationId() {
    final now = DateTime.now().microsecondsSinceEpoch.toRadixString(16);
    final random = Object.hashAll([
      now,
      identityHashCode(this),
    ]).toRadixString(16);
    return 'ios-$now$random';
  }

  Future<void> _handleMethodCall(MethodCall call) async {
    switch (call.method) {
      case 'apnsToken':
        final token = call.arguments as String?;
        if (token != null && token.isNotEmpty) {
          _pendingToken = token.toLowerCase();
        }
      case 'apnsRegisterFailed':
        debugPrint('[DevicePush] APNs registration failed: ${call.arguments}');
      case 'remoteNotificationOpened':
        final raw = call.arguments;
        if (raw is Map) {
          final payload = raw.map(
            (key, value) => MapEntry(key.toString(), value?.toString() ?? ''),
          );
          _dispatchRemoteOpen(payload);
        }
      default:
        break;
    }
  }

  void _dispatchRemoteOpen(Map<String, String> payload) {
    final channelId = payload['channelId'];
    final messageId = payload['messageId'];
    if (channelId != null &&
        channelId.isNotEmpty &&
        messageId != null &&
        messageId.isNotEmpty) {
      final link = parseMessageDeepLink(
        Uri.parse(
          buildMessageLink(
            channelId: channelId,
            messageId: messageId,
            threadRootId: payload['threadRootId'],
          ),
        ),
      );
      if (link != null) {
        _onRemoteOpen?.call(payload);
        return;
      }
    }
    _onRemoteOpen?.call(const {});
  }
}
