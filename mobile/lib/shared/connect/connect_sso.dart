/// Work-email SSO helpers. Keep these free of Flutter widgets so tests stay
/// cheap and the mobile flow can stay aligned with web INT-1287.
library;

enum ConnectSsoStage { email, code }

const connectSsoCodeLength = 6;
const connectSsoCodeTtl = Duration(minutes: 10);
const connectSsoEmailPlaceholder = 'you@company.com';

/// Live Eitan community. Override with `--dart-define=BUZZ_RELAY_URL=...`.
const defaultConnectSsoRelayUrl = String.fromEnvironment(
  'BUZZ_RELAY_URL',
  defaultValue: 'https://buzz2.aviz.co.il',
);

String connectSsoSubmitLabel(ConnectSsoStage stage) {
  return stage == ConnectSsoStage.email ? 'Send code' : 'Verify';
}

String normalizeConnectCode(String input) {
  final digits = input.replaceAll(RegExp(r'\D'), '');
  if (digits.length <= connectSsoCodeLength) return digits;
  return digits.substring(0, connectSsoCodeLength);
}

bool isCompleteConnectCode(String code) {
  return RegExp('^\\d{$connectSsoCodeLength}\$').hasMatch(code);
}

({String code, bool autoSubmit}) applyConnectCodeInput(String input) {
  final code = normalizeConnectCode(input);
  return (code: code, autoSubmit: isCompleteConnectCode(code));
}

ConnectSsoStage connectSsoAdvanceToCode() => ConnectSsoStage.code;

String formatConnectCodeExpiry(Duration remaining) {
  if (remaining <= Duration.zero) {
    return 'Code expired. Resend a new one.';
  }
  final totalSeconds = remaining.inMilliseconds == 0
      ? 0
      : ((remaining.inMilliseconds + 999) ~/ 1000);
  final minutes = totalSeconds ~/ 60;
  final seconds = totalSeconds % 60;
  if (minutes <= 0) {
    return 'Code expires in ${seconds}s';
  }
  return 'Code expires in ${minutes}m ${seconds.toString().padLeft(2, '0')}s';
}

bool isPlausibleWorkEmail(String raw) {
  final email = raw.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || email.contains(' ')) {
    return false;
  }
  final at = email.indexOf('@');
  if (at <= 0 || at != email.lastIndexOf('@')) {
    return false;
  }
  final local = email.substring(0, at);
  final domain = email.substring(at + 1);
  if (local.isEmpty || domain.isEmpty || !domain.contains('.')) {
    return false;
  }
  return !domain.startsWith('.') && !domain.endsWith('.');
}

/// Fold `ws(s)://` to `http(s)://` so `/connect/*` hits the relay HTTP surface.
String connectSsoHttpOrigin(String relayUrl) {
  final uri = Uri.tryParse(relayUrl.trim());
  if (uri == null || uri.host.isEmpty) {
    return relayUrl;
  }
  final scheme = switch (uri.scheme) {
    'wss' => 'https',
    'ws' => 'http',
    _ => uri.scheme.isEmpty ? 'https' : uri.scheme,
  };
  return Uri(
    scheme: scheme,
    host: uri.host,
    port: uri.hasPort ? uri.port : null,
  ).toString();
}
