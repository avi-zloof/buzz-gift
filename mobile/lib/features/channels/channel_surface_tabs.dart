import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../shared/relay/relay.dart';
import '../../shared/theme/theme.dart';

/// Inline website and agent-app tabs for the channel title row.
class ChannelSurfaceTabs extends StatelessWidget {
  final List<ChannelWebsite> websites;
  final List<ChannelAgentApp> apps;
  final String surface;
  final ValueChanged<String> onSurfaceChange;
  final VoidCallback? onRefreshWebsite;
  final VoidCallback? onOpenWebsiteExternal;

  const ChannelSurfaceTabs({
    super.key,
    required this.websites,
    required this.apps,
    required this.surface,
    required this.onSurfaceChange,
    this.onRefreshWebsite,
    this.onOpenWebsiteExternal,
  });

  @override
  Widget build(BuildContext context) {
    if (websites.isEmpty && apps.isEmpty) {
      return const SizedBox.shrink();
    }

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final website in websites) ...[
            _WebsiteTab(
              website: website,
              selected: surface == website.id,
              onTap: () => onSurfaceChange(website.id),
              onRefresh: surface == website.id ? onRefreshWebsite : null,
              onOpenExternal: surface == website.id
                  ? onOpenWebsiteExternal
                  : null,
            ),
            const SizedBox(width: Grid.quarter),
          ],
          for (final app in apps) ...[
            _AgentAppTab(
              label: channelAgentAppTabLabel(apps, app),
              selected: surface == app.pubkey,
              onTap: () => onSurfaceChange(app.pubkey),
            ),
            const SizedBox(width: Grid.quarter),
          ],
        ],
      ),
    );
  }
}

class _WebsiteTab extends StatelessWidget {
  final ChannelWebsite website;
  final bool selected;
  final VoidCallback onTap;
  final VoidCallback? onRefresh;
  final VoidCallback? onOpenExternal;

  const _WebsiteTab({
    required this.website,
    required this.selected,
    required this.onTap,
    this.onRefresh,
    this.onOpenExternal,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final label = channelWebsiteTabLabel(website);
    final favicon = channelWebsiteFaviconUrl(website.url);

    return IntrinsicHeight(
      child: Row(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Material(
            color: Colors.transparent,
            child: InkWell(
              onTap: onTap,
              child: Container(
                alignment: Alignment.center,
                padding: const EdgeInsets.symmetric(
                  horizontal: Grid.half,
                  vertical: Grid.quarter,
                ),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: selected ? colors.onSurface : Colors.transparent,
                      width: 2,
                    ),
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (favicon != null)
                      Image.network(
                        favicon,
                        width: 14,
                        height: 14,
                        errorBuilder: (_, _, _) => Icon(
                          LucideIcons.globe,
                          size: 14,
                          color: selected
                              ? colors.onSurface
                              : colors.onSurfaceVariant,
                        ),
                      )
                    else
                      Icon(
                        LucideIcons.globe,
                        size: 14,
                        color: selected
                            ? colors.onSurface
                            : colors.onSurfaceVariant,
                      ),
                    const SizedBox(width: Grid.quarter),
                    Text(
                      label,
                      style: context.textTheme.labelLarge?.copyWith(
                        color: selected
                            ? colors.onSurface
                            : colors.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (selected && onRefresh != null && onOpenExternal != null)
            PopupMenuButton<String>(
              padding: EdgeInsets.zero,
              icon: Icon(
                LucideIcons.ellipsisVertical,
                size: 16,
                color: colors.onSurfaceVariant,
              ),
              tooltip: '$label website tab menu',
              onSelected: (value) {
                switch (value) {
                  case 'refresh':
                    onRefresh!();
                  case 'external':
                    onOpenExternal!();
                }
              },
              itemBuilder: (context) => [
                const PopupMenuItem(
                  value: 'refresh',
                  child: ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(LucideIcons.rotateCw, size: 20),
                    title: Text('Refresh'),
                  ),
                ),
                const PopupMenuItem(
                  value: 'external',
                  child: ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(LucideIcons.externalLink, size: 20),
                    title: Text('Open in external browser'),
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _AgentAppTab extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _AgentAppTab({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Container(
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(
            horizontal: Grid.half,
            vertical: Grid.quarter,
          ),
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                color: selected ? colors.onSurface : Colors.transparent,
                width: 2,
              ),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                LucideIcons.globe,
                size: 14,
                color: selected ? colors.onSurface : colors.onSurfaceVariant,
              ),
              const SizedBox(width: Grid.quarter),
              Text(
                label,
                style: context.textTheme.labelLarge?.copyWith(
                  color: selected ? colors.onSurface : colors.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
