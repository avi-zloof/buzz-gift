import 'package:flutter/material.dart';
import 'package:flutter_hooks/flutter_hooks.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../shared/relay/relay.dart';
import '../../shared/theme/theme.dart';

class ChannelWebsitePane extends HookWidget {
  final ChannelWebsite website;

  const ChannelWebsitePane({super.key, required this.website});

  @override
  Widget build(BuildContext context) {
    final loadFailed = useState(false);

    final controller = useMemoized(() {
      final webController = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..setNavigationDelegate(
          NavigationDelegate(
            onWebResourceError: (_) {
              loadFailed.value = true;
            },
            onHttpError: (_) {
              loadFailed.value = true;
            },
          ),
        )
        ..loadRequest(Uri.parse(website.url));
      return webController;
    }, [website.url]);

    useEffect(() {
      loadFailed.value = false;
      return null;
    }, [website.url]);

    if (loadFailed.value) {
      return _BlockedState(website: website);
    }

    return WebViewWidget(controller: controller);
  }
}

class _BlockedState extends StatelessWidget {
  final ChannelWebsite website;

  const _BlockedState({required this.website});

  @override
  Widget build(BuildContext context) {
    final label = channelWebsiteTabLabel(website);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(Grid.gutter),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              LucideIcons.globe,
              size: 32,
              color: context.colors.onSurfaceVariant,
            ),
            const SizedBox(height: Grid.half),
            Text(
              label,
              style: context.textTheme.titleMedium,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: Grid.quarter),
            Text(
              'This site does not allow embedding in Buzz. Open it in your browser instead.',
              style: context.textTheme.bodyMedium?.copyWith(
                color: context.colors.onSurfaceVariant,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: Grid.half),
            TextButton.icon(
              onPressed: () => _openExternal(website.url),
              icon: const Icon(LucideIcons.externalLink, size: 16),
              label: Text('Open $label'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openExternal(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}

Future<void> openChannelWebsiteExternal(String url) async {
  final uri = Uri.tryParse(url);
  if (uri == null) return;
  await launchUrl(uri, mode: LaunchMode.externalApplication);
}
