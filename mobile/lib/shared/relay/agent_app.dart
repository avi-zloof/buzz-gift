/// Intranet-gated named hostname. trycloudflare is never a published success.
const agentAppIntranetSuffix = '.aviz.co.il';

/// A channel member agent with a published App URL (kind:10100 `app_url`).
class ChannelAgentApp {
  final String pubkey;
  final String name;
  final String title;
  final String? tunnelUrl;

  const ChannelAgentApp({
    required this.pubkey,
    required this.name,
    required this.title,
    required this.tunnelUrl,
  });
}

bool isLoopbackAgentAppUrl(String url) {
  final parsed = Uri.tryParse(url);
  if (parsed == null) return false;
  if (parsed.scheme != 'http' && parsed.scheme != 'https') return false;
  final host = parsed.host.toLowerCase();
  return host == 'localhost' || host == '127.0.0.1' || host == '[::1]';
}

/// Intranet-gated named hostname. trycloudflare is never a published success.
bool isPolicyAgentAppUrl(String url) {
  final parsed = Uri.tryParse(url);
  if (parsed == null || parsed.scheme != 'https') return false;
  final host = parsed.host.toLowerCase();
  if (host.contains('trycloudflare.com')) return false;
  return host == 'aviz.co.il' || host.endsWith(agentAppIntranetSuffix);
}

/// Public https URL attached directly (no tunnel provisioning).
bool isPublicAgentAppUrl(String url) {
  final parsed = Uri.tryParse(url);
  if (parsed == null || parsed.scheme != 'https') return false;
  if (parsed.host.toLowerCase().contains('trycloudflare.com')) return false;
  return !isLoopbackAgentAppUrl(url);
}

bool isSafeAgentAppUrl(String url) {
  return isPolicyAgentAppUrl(url) ||
      isLoopbackAgentAppUrl(url) ||
      isPublicAgentAppUrl(url);
}

String? sanitizePublishedAppUrl(String? url) {
  if (url == null || url.trim().isEmpty) return null;
  final trimmed = url.trim();
  return isSafeAgentAppUrl(trimmed) ? trimmed : null;
}

bool isChannelMemberPubkey(String pubkey, Set<String> memberPubkeys) {
  return memberPubkeys.contains(pubkey.toLowerCase());
}

ChannelAgentApp? channelAgentAppFromRelayProfile({
  required String pubkey,
  required String name,
  required String? appUrl,
}) {
  final tunnelUrl = sanitizePublishedAppUrl(appUrl);
  if (tunnelUrl == null) return null;
  final trimmedName = name.trim();
  final resolvedName = trimmedName.isNotEmpty ? trimmedName : pubkey;
  return ChannelAgentApp(
    pubkey: pubkey.toLowerCase(),
    name: resolvedName,
    title: resolvedName,
    tunnelUrl: tunnelUrl,
  );
}

/// Channel members that are relay agents (kind:10100) with a published App URL.
///
/// Membership alone is enough — no `role === bot` gate (mirrors desktop).
List<ChannelAgentApp> listChannelAgentAppsFromRelayProfiles({
  required Iterable<({String pubkey, String name, String? appUrl})> relayAgents,
  required Set<String> memberPubkeys,
}) {
  final apps = <ChannelAgentApp>[];
  for (final agent in relayAgents) {
    if (!isChannelMemberPubkey(agent.pubkey, memberPubkeys)) continue;
    final app = channelAgentAppFromRelayProfile(
      pubkey: agent.pubkey,
      name: agent.name,
      appUrl: agent.appUrl,
    );
    if (app != null) apps.add(app);
  }
  return apps;
}

String channelAgentAppTabLabel(
  List<ChannelAgentApp> apps,
  ChannelAgentApp app,
) {
  if (apps.length == 1 &&
      app.tunnelUrl != null &&
      isPolicyAgentAppUrl(app.tunnelUrl!)) {
    return 'See tunnel';
  }
  final title = app.title.trim();
  return title.isNotEmpty ? title : app.name;
}
