import 'package:flutter_test/flutter_test.dart';

import 'package:buzz/shared/relay/agent_app.dart';

void main() {
  const luf =
      '16e073431aef82ae06d7ab95b104ffb03d6dc15e1c1f285d5b29a8d0b535ca12';
  final other = 'aa' * 32;

  test(
    'only intranet https, public https, and loopback http app URLs embed',
    () {
      expect(isPolicyAgentAppUrl('https://buzz-app-x.aviz.co.il'), isTrue);
      expect(isSafeAgentAppUrl('https://buzz-app-x.aviz.co.il/path'), isTrue);
      expect(isSafeAgentAppUrl('http://127.0.0.1:8088/'), isTrue);
      expect(isSafeAgentAppUrl('https://google.com'), isTrue);
      expect(isSafeAgentAppUrl('https://example.trycloudflare.com'), isFalse);
      expect(isSafeAgentAppUrl('http://evil.example'), isFalse);
    },
  );

  test(
    'lists relay agent profiles with app_url for any channel member role',
    () {
      final apps = listChannelAgentAppsFromRelayProfiles(
        relayAgents: [
          (pubkey: luf, name: 'Luf-Probe-828', appUrl: 'https://google.com'),
        ],
        memberPubkeys: {luf},
      );
      expect(apps, hasLength(1));
      expect(apps.first.tunnelUrl, 'https://google.com');
      expect(apps.first.title, 'Luf-Probe-828');
    },
  );

  test('channelAgentAppTabLabel uses agent title for public URLs', () {
    final apps = listChannelAgentAppsFromRelayProfiles(
      relayAgents: [
        (pubkey: luf, name: 'Luf-Probe-828', appUrl: 'https://google.com'),
        (pubkey: other, name: 'google-agent', appUrl: 'https://google.com'),
      ],
      memberPubkeys: {luf, other},
    );
    expect(channelAgentAppTabLabel(apps, apps[0]), 'Luf-Probe-828');
    expect(channelAgentAppTabLabel(apps, apps[1]), 'google-agent');
  });

  test('ignores relay agents that are not channel members', () {
    final apps = listChannelAgentAppsFromRelayProfiles(
      relayAgents: [
        (pubkey: luf, name: 'Luf-Probe-828', appUrl: 'https://google.com'),
      ],
      memberPubkeys: {},
    );
    expect(apps, isEmpty);
  });
}
