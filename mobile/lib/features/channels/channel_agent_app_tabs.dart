import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../shared/relay/relay.dart';
import '../../shared/theme/theme.dart';

/// Height of the tab strip below the channel title row.
const channelAgentAppTabsHeight = 36.0;

class ChannelAgentAppTabs extends StatelessWidget {
  final List<ChannelAgentApp> apps;
  final String surface;
  final ValueChanged<String> onSurfaceChange;

  const ChannelAgentAppTabs({
    super.key,
    required this.apps,
    required this.surface,
    required this.onSurfaceChange,
  });

  @override
  Widget build(BuildContext context) {
    if (apps.isEmpty) return const SizedBox.shrink();

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: Grid.gutter),
      child: Row(
        children: [
          _TabChip(
            icon: LucideIcons.hash,
            label: 'Chat',
            selected: surface == 'chat',
            onTap: () => onSurfaceChange('chat'),
          ),
          for (final app in apps) ...[
            const SizedBox(width: Grid.quarter),
            _TabChip(
              icon: LucideIcons.globe,
              label: channelAgentAppTabLabel(apps, app),
              selected: surface == app.pubkey,
              onTap: () => onSurfaceChange(app.pubkey),
            ),
          ],
        ],
      ),
    );
  }
}

class _TabChip extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _TabChip({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Material(
      color: selected ? colors.secondaryContainer : Colors.transparent,
      borderRadius: BorderRadius.circular(Radii.full),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(Radii.full),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: Grid.half,
            vertical: Grid.quarter,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                icon,
                size: 14,
                color: selected
                    ? colors.onSecondaryContainer
                    : colors.onSurfaceVariant,
              ),
              const SizedBox(width: Grid.quarter),
              Text(
                label,
                style: context.textTheme.labelLarge?.copyWith(
                  color: selected
                      ? colors.onSecondaryContainer
                      : colors.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
