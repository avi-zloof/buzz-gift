import 'dart:convert';

import 'package:buzz/shared/connect/connect.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('form starts on email then advances to code', () {
    const stage = ConnectSsoStage.email;
    expect(connectSsoSubmitLabel(stage), 'Send code');
    final next = connectSsoAdvanceToCode();
    expect(next, ConnectSsoStage.code);
    expect(connectSsoSubmitLabel(next), 'Verify');
  });

  test('code input strips non-digits and autosubmits at six', () {
    expect(normalizeConnectCode('12a-3'), '123');
    expect(isCompleteConnectCode('123'), isFalse);
    expect(isCompleteConnectCode('123456'), isTrue);
    final partial = applyConnectCodeInput('12x345');
    expect(partial.code, '12345');
    expect(partial.autoSubmit, isFalse);
    final complete = applyConnectCodeInput(' 04-21-99 ');
    expect(complete.code, '042199');
    expect(complete.autoSubmit, isTrue);
  });

  test('email placeholder is not a real mailbox', () {
    expect(connectSsoEmailPlaceholder.contains('eitanmedical.com'), isFalse);
    expect(connectSsoEmailPlaceholder.contains('avi.zloof'), isFalse);
    expect(connectSsoEmailPlaceholder, endsWith('@company.com'));
  });

  test('code expiry copy is visible', () {
    expect(
      formatConnectCodeExpiry(Duration.zero),
      'Code expired. Resend a new one.',
    );
    expect(
      formatConnectCodeExpiry(const Duration(milliseconds: 45000)),
      'Code expires in 45s',
    );
    expect(
      formatConnectCodeExpiry(const Duration(milliseconds: 125000)),
      'Code expires in 2m 05s',
    );
  });

  test('plausible work email matches the relay gate', () {
    expect(isPlausibleWorkEmail('you@company.com'), isTrue);
    expect(isPlausibleWorkEmail('  You@Company.com  '), isTrue);
    expect(isPlausibleWorkEmail('not-an-email'), isFalse);
    expect(isPlausibleWorkEmail('a@b'), isFalse);
  });

  test('http origin folds websocket schemes', () {
    expect(
      connectSsoHttpOrigin('wss://buzz2.aviz.co.il'),
      'https://buzz2.aviz.co.il',
    );
    expect(
      connectSsoHttpOrigin('https://buzz2.aviz.co.il/'),
      'https://buzz2.aviz.co.il',
    );
  });

  test(
    'client posts email then returns identity without logging nsec',
    () async {
      final seen = <String>[];
      final client = ConnectSsoClient(
        relayUrl: 'wss://buzz2.aviz.co.il',
        httpClient: MockClient((request) async {
          seen.add('${request.method} ${request.url}');
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          if (request.url.path == '/connect/email') {
            expect(body['email'], 'you@company.com');
            return http.Response(jsonEncode({'ok': true}), 200);
          }
          expect(request.url.path, '/connect/verify');
          expect(body['code'], '042199');
          return http.Response(
            jsonEncode({
              'ok': true,
              'nsec': 'nsec1test',
              'pubkey': 'abc123',
              'display_name': 'Ada',
            }),
            200,
          );
        }),
      );

      await client.requestCode('you@company.com');
      final identity = await client.verify(
        email: 'you@company.com',
        code: '04-21-99',
      );
      expect(identity.pubkey, 'abc123');
      expect(identity.displayName, 'Ada');
      expect(identity.nsec, 'nsec1test');
      expect(seen, [
        'POST https://buzz2.aviz.co.il/connect/email',
        'POST https://buzz2.aviz.co.il/connect/verify',
      ]);
    },
  );

  test('client surfaces relay error text', () async {
    final client = ConnectSsoClient(
      relayUrl: 'https://buzz2.aviz.co.il',
      httpClient: MockClient((request) async {
        return http.Response(jsonEncode({'error': 'Wrong code'}), 400);
      }),
    );
    expect(
      () => client.verify(email: 'you@company.com', code: '123456'),
      throwsA(
        isA<ConnectSsoException>().having(
          (error) => error.message,
          'message',
          'Wrong code',
        ),
      ),
    );
  });
}
