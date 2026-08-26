import 'dart:convert';

/// Channel website entry from kind:40150 JSON `{websites:[{id,title,url}]}`.
class ChannelWebsite {
  final String id;
  final String title;
  final String url;

  const ChannelWebsite({
    required this.id,
    required this.title,
    required this.url,
  });
}

const maxChannelWebsites = 12;
const maxChannelWebsiteTitleLen = 80;
const maxChannelWebsiteUrlLen = 2048;

bool isEmbeddableChannelWebsiteUrl(String url) {
  final uri = Uri.tryParse(url.trim());
  if (uri == null || !uri.hasScheme) return false;
  final scheme = uri.scheme.toLowerCase();
  if (scheme != 'https' && scheme != 'http') return false;
  final host = uri.host.toLowerCase();
  if (host == 'localhost' || host == '127.0.0.1' || host == '[::1]') {
    return scheme == 'http' || scheme == 'https';
  }
  return scheme == 'https';
}

String? normalizeChannelWebsiteUrl(String raw) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return null;
  final withScheme =
      RegExp(r'^[a-z][a-z0-9+.-]*:', caseSensitive: false).hasMatch(trimmed)
      ? trimmed
      : 'https://$trimmed';
  if (!isEmbeddableChannelWebsiteUrl(withScheme)) return null;
  if (withScheme.length > maxChannelWebsiteUrlLen) return null;
  return withScheme;
}

String channelWebsiteTabLabel(ChannelWebsite website) {
  final title = website.title.trim();
  if (title.isNotEmpty) return title;
  final host = Uri.tryParse(website.url)?.host;
  if (host != null && host.isNotEmpty) return host;
  return 'Website';
}

String? channelWebsiteFaviconUrl(String url) {
  final host = Uri.tryParse(url)?.host;
  if (host == null || host.isEmpty) return null;
  return 'https://www.google.com/s2/favicons?domain=${Uri.encodeComponent(host)}&sz=32';
}

List<ChannelWebsite> parseChannelWebsitesContent(String content) {
  final trimmed = content.trim();
  if (trimmed.isEmpty) return const [];
  try {
    final parsed = jsonDecode(trimmed) as Map<String, dynamic>;
    final entries = parsed['websites'];
    if (entries is! List) return const [];
    final out = <ChannelWebsite>[];
    final seen = <String>{};
    for (final entry in entries) {
      if (entry is! Map) continue;
      final id = (entry['id'] as String?)?.trim() ?? '';
      final title = (entry['title'] as String?)?.trim() ?? '';
      final normalizedTitle = title.length > maxChannelWebsiteTitleLen
          ? title.substring(0, maxChannelWebsiteTitleLen)
          : title;
      final url = entry['url'] is String
          ? normalizeChannelWebsiteUrl(entry['url'] as String)
          : null;
      if (id.isEmpty || url == null || seen.contains(id)) continue;
      seen.add(id);
      out.add(ChannelWebsite(id: id, title: normalizedTitle, url: url));
      if (out.length >= maxChannelWebsites) break;
    }
    return out;
  } on FormatException {
    return const [];
  }
}

String serializeChannelWebsites(List<ChannelWebsite> websites) {
  return jsonEncode({
    'websites': [
      for (final site in websites)
        {'id': site.id, 'title': site.title, 'url': site.url},
    ],
  });
}
