import 'package:buzz/features/connect/connect_sso_page.dart';
import 'package:buzz/shared/connect/connect.dart';
import 'package:buzz/shared/widgets/tappable_flapping_bee.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../helpers/widget_helpers.dart';

class _FakeConnectSsoClient extends ConnectSsoClient {
  _FakeConnectSsoClient() : super(relayUrl: 'https://example.test');

  String? lastEmail;
  int requestCount = 0;

  @override
  Future<void> requestCode(String email) async {
    lastEmail = email;
    requestCount += 1;
  }

  @override
  Future<ConnectSsoIdentity> verify({
    required String email,
    required String code,
  }) {
    throw const ConnectSsoException('not used');
  }
}

void main() {
  testWidgets('renders work-email SSO on the Eitan onboarding surface', (
    tester,
  ) async {
    await tester.pumpWidget(
      WidgetHelpers.testable(child: const ConnectSsoPage()),
    );

    expect(find.byType(TappableFlappingBee), findsOneWidget);
    expect(find.text('Welcome to Eitan-Buzz'), findsOneWidget);
    expect(
      find.text('Use your work email. We’ll send a 6-digit code.'),
      findsOneWidget,
    );
    expect(find.text('Send code'), findsOneWidget);
    expect(find.byKey(const Key('connect-sso-email')), findsOneWidget);
    expect(find.byKey(const Key('connect-sso-code')), findsNothing);
  });

  testWidgets('advances to the 6-digit field after sending a code', (
    tester,
  ) async {
    final client = _FakeConnectSsoClient();
    await tester.pumpWidget(
      WidgetHelpers.testable(
        overrides: [connectSsoClientProvider.overrideWith((ref) => client)],
        child: const ConnectSsoPage(),
      ),
    );

    await tester.enterText(
      find.byKey(const Key('connect-sso-email')),
      'you@company.com',
    );
    await tester.tap(find.byKey(const Key('connect-sso-submit')));
    await tester.pump();

    expect(client.requestCount, 1);
    expect(client.lastEmail, 'you@company.com');
    expect(find.text('Verify'), findsOneWidget);
    expect(find.byKey(const Key('connect-sso-code')), findsOneWidget);
    expect(find.text('Resend code'), findsOneWidget);
    expect(find.text('Use a different email'), findsOneWidget);
  });
}
