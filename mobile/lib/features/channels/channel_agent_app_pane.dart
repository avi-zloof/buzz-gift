import 'package:flutter/material.dart';
import 'package:flutter_hooks/flutter_hooks.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../shared/relay/relay.dart';
import '../../shared/theme/theme.dart';

class ChannelAgentAppPane extends HookConsumerWidget {
  final ChannelAgentApp app;

  const ChannelAgentAppPane({super.key, required this.app});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final embedUrl = app.tunnelUrl;
    final loadFailed = useState(false);

    if (embedUrl == null || !isSafeAgentAppUrl(embedUrl)) {
      return _EmptyState(app: app);
    }

    final controller = useMemoized(
      () {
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
          ..loadRequest(Uri.parse(embedUrl));
        return webController;
      },
      [embedUrl],
    );

    useEffect(() {
      loadFailed.value = false;
      return null;
    }, [embedUrl]);

    final isPublicEmbed = isPublicAgentAppUrl(embedUrl);

    return Column(
      children: [
        if (isPublicEmbed || loadFailed.value)
          Padding(
            padding: const EdgeInsets.fromLTRB(
              Grid.gutter,
              Grid.quarter,
              Grid.gutter,
              Grid.quarter,
            ),
            child: Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                onPressed: () => _openExternal(embedUrl),
                icon: const Icon(LucideIcons.externalLink, size: 16),
                label: Text('Open ${app.title}'),
              ),
            ),
          ),
        Expanded(
          child: loadFailed.value
              ? _EmptyState(
                  app: app,
                  message:
                      'This site cannot be embedded here. Open it in your browser instead.',
                )
              : WebViewWidget(controller: controller),
        ),
      ],
    );
  }

  Future<void> _openExternal(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}

class _EmptyState extends StatelessWidget {
  final ChannelAgentApp app;
  final String? message;

  const _EmptyState({required this.app, this.message});

  @override
  Widget build(BuildContext context) {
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
              app.name,
              style: context.textTheme.titleMedium,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: Grid.quarter),
            Text(
              message ??
                  'This agent is in the channel, but no App URL is published yet.',
              style: context.textTheme.bodyMedium?.copyWith(
                color: context.colors.onSurfaceVariant,
              ),
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}
