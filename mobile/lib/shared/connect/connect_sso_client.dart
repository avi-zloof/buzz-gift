import 'dart:convert';

import 'package:http/http.dart' as http;

import 'connect_sso.dart';

class ConnectSsoException implements Exception {
  const ConnectSsoException(this.message);

  final String message;

  @override
  String toString() => message;
}

class ConnectSsoIdentity {
  const ConnectSsoIdentity({
    required this.nsec,
    required this.pubkey,
    required this.displayName,
  });

  final String nsec;
  final String pubkey;
  final String displayName;
}

/// Talks to relay `POST /connect/email` and `POST /connect/verify`.
class ConnectSsoClient {
  ConnectSsoClient({http.Client? httpClient, String? relayUrl})
    : _http = httpClient ?? http.Client(),
      origin = connectSsoHttpOrigin(relayUrl ?? defaultConnectSsoRelayUrl);

  final http.Client _http;
  final String origin;

  Future<void> requestCode(String email) async {
    final normalized = email.trim().toLowerCase();
    if (!isPlausibleWorkEmail(normalized)) {
      throw const ConnectSsoException('Enter a valid work email');
    }
    final data = await _post('/connect/email', {'email': normalized});
    if (data['ok'] != true) {
      throw ConnectSsoException(_errorMessage(data, 'Could not send code'));
    }
  }

  Future<ConnectSsoIdentity> verify({
    required String email,
    required String code,
  }) async {
    final normalized = email.trim().toLowerCase();
    final digits = normalizeConnectCode(code);
    if (!isCompleteConnectCode(digits)) {
      throw const ConnectSsoException('Enter the 6-digit code');
    }
    final data = await _post('/connect/verify', {
      'email': normalized,
      'code': digits,
    });
    final nsec = data['nsec'];
    final pubkey = data['pubkey'];
    if (data['ok'] != true || nsec is! String || pubkey is! String) {
      throw ConnectSsoException(_errorMessage(data, 'Wrong code'));
    }
    if (nsec.isEmpty || pubkey.isEmpty) {
      throw const ConnectSsoException('Wrong code');
    }
    final displayName = data['display_name'];
    return ConnectSsoIdentity(
      nsec: nsec,
      pubkey: pubkey,
      displayName: displayName is String ? displayName : '',
    );
  }

  Future<Map<String, dynamic>> _post(
    String path,
    Map<String, String> body,
  ) async {
    final response = await _http.post(
      Uri.parse('$origin$path'),
      headers: const {'Content-Type': 'application/json'},
      body: jsonEncode(body),
    );
    final data = _decode(response.body);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ConnectSsoException(
        _errorMessage(data, 'Could not complete sign-in'),
      );
    }
    return data;
  }

  Map<String, dynamic> _decode(String body) {
    try {
      final decoded = jsonDecode(body);
      if (decoded is Map<String, dynamic>) return decoded;
      if (decoded is Map) {
        return decoded.map((key, value) => MapEntry(key.toString(), value));
      }
    } catch (_) {
      // Fall through to empty.
    }
    return const {};
  }

  String _errorMessage(Map<String, dynamic> data, String fallback) {
    final error = data['error'];
    if (error is String && error.trim().isNotEmpty) return error;
    return fallback;
  }
}
