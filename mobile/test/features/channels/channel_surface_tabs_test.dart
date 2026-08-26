import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:buzz/features/channels/channel_surface_tabs.dart';
import 'package:buzz/shared/relay/relay.dart';
import 'package:buzz/shared/theme/theme.dart';

void main() {
  const website = ChannelWebsite(
    id: 'site-1',
    title: 'Atrium',
    url: 'https://example.com',
  );

  testWidgets('ChannelSurfaceTabs omits Chat chip and selects website tab', (
    tester,
  ) async {
    var surface = 'chat';
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: ChannelSurfaceTabs(
            websites: [website],
            apps: const [],
            surface: surface,
            onSurfaceChange: (next) => surface = next,
          ),
        ),
      ),
    );

    expect(find.text('Chat'), findsNothing);
    expect(find.text('Atrium'), findsOneWidget);

    await tester.tap(find.text('Atrium'));
    expect(surface, 'site-1');
  });

  testWidgets('ChannelSurfaceTabs selects agent app tab', (tester) async {
    final pubkey = 'aa' * 32;
    final apps = [
      ChannelAgentApp(
        pubkey: pubkey,
        name: 'Probe Agent',
        title: 'Probe Agent',
        tunnelUrl: 'https://google.com',
      ),
    ];
    var surface = 'chat';

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: ChannelSurfaceTabs(
            websites: const [],
            apps: apps,
            surface: surface,
            onSurfaceChange: (next) => surface = next,
          ),
        ),
      ),
    );

    expect(find.text('Probe Agent'), findsOneWidget);
    await tester.tap(find.text('Probe Agent'));
    expect(surface, pubkey);
  });
}
