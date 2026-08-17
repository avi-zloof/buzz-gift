part of '../compose_bar.dart';

/// Channel composer text field isolated from bar-wide rebuilds.
///
/// Parent [ComposeBar] rebuilds on live provider events, expansion animation
/// ticks, and attachment state. Recreating [TextField.contextMenuBuilder]
/// while the iOS edit menu is visible dismisses and re-presents it (flicker).
/// This widget keeps a stable menu builder and only refreshes it when clipboard
/// image availability actually changes.
class _ComposeTextField extends HookConsumerWidget {
  final TextEditingController controller;
  final FocusNode focusNode;
  final String resolvedHint;
  final VoidCallback onSend;
  final ValueChanged<KeyboardInsertedContent> onContentInserted;
  final Future<void> Function() onPasteImage;

  const _ComposeTextField({
    required this.controller,
    required this.focusNode,
    required this.resolvedHint,
    required this.onSend,
    required this.onContentInserted,
    required this.onPasteImage,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final clipboardHasImage = useState(false);
    final onPasteImageRef = useRef(onPasteImage);
    onPasteImageRef.value = onPasteImage;

    useEffect(() {
      if (defaultTargetPlatform != TargetPlatform.iOS) return null;

      var disposed = false;
      Future<void> refreshClipboardAvailability() async {
        final hasImage = await ref
            .read(mediaUploadServiceProvider)
            .clipboardHasImage();
        if (!disposed &&
            context.mounted &&
            clipboardHasImage.value != hasImage) {
          clipboardHasImage.value = hasImage;
        }
      }

      void refreshWhenFocused() {
        if (focusNode.hasFocus) refreshClipboardAvailability();
      }

      final lifecycleListener = AppLifecycleListener(
        onResume: refreshClipboardAvailability,
      );
      focusNode.addListener(refreshWhenFocused);
      refreshClipboardAvailability();
      return () {
        disposed = true;
        focusNode.removeListener(refreshWhenFocused);
        lifecycleListener.dispose();
      };
    }, [focusNode]);

    final contextMenuBuilder = useCallback((
      BuildContext menuContext,
      EditableTextState editableTextState,
    ) {
      void pasteImage() {
        ContextMenuController.removeAny();
        unawaited(onPasteImageRef.value());
      }

      if (defaultTargetPlatform == TargetPlatform.iOS &&
          SystemContextMenu.isSupportedByField(editableTextState)) {
        return SystemContextMenu.editableText(
          editableTextState: editableTextState,
          items: [
            if (clipboardHasImage.value)
              IOSSystemContextMenuItemCustom(
                title: 'Paste Image',
                onPressed: pasteImage,
              ),
            ...SystemContextMenu.getDefaultItems(editableTextState),
          ],
        );
      }

      final buttonItems = [...editableTextState.contextMenuButtonItems];
      if (defaultTargetPlatform == TargetPlatform.iOS &&
          clipboardHasImage.value) {
        buttonItems.insert(
          0,
          ContextMenuButtonItem(label: 'Paste Image', onPressed: pasteImage),
        );
      }
      return AdaptiveTextSelectionToolbar.buttonItems(
        anchors: editableTextState.contextMenuAnchors,
        buttonItems: buttonItems,
      );
    }, [clipboardHasImage.value]);

    return TextField(
      key: const ValueKey('compose-text-field'),
      controller: controller,
      focusNode: focusNode,
      textInputAction: TextInputAction.send,
      contextMenuBuilder: contextMenuBuilder,
      contentInsertionConfiguration: ContentInsertionConfiguration(
        allowedMimeTypes: _pastedImageMimeTypes,
        onContentInserted: onContentInserted,
      ),
      onSubmitted: (_) => onSend(),
      minLines: 1,
      maxLines: 5,
      style: context.textTheme.bodyLarge,
      decoration: InputDecoration(
        hintText: resolvedHint,
        hintStyle: context.textTheme.bodyLarge?.copyWith(
          color: context.colors.onSurfaceVariant,
        ),
        border: InputBorder.none,
        enabledBorder: InputBorder.none,
        focusedBorder: InputBorder.none,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: Grid.half,
          vertical: Grid.half,
        ),
        isDense: true,
      ),
    );
  }
}
