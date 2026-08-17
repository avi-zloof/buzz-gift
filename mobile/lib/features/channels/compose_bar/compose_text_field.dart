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
  final Future<bool> Function() onPasteImage;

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

      final lifecycleListener = AppLifecycleListener(
        onResume: refreshClipboardAvailability,
      );
      unawaited(refreshClipboardAvailability());
      return () {
        disposed = true;
        lifecycleListener.dispose();
      };
    }, []);

    Future<void> handlePaste(
      EditableTextState editableTextState,
      SelectionChangedCause cause,
    ) {
      return handleComposerPaste(
        editableTextState: editableTextState,
        cause: cause,
        pasteImageFromClipboard: onPasteImageRef.value,
        clipboardHasImage: () =>
            ref.read(mediaUploadServiceProvider).clipboardHasImage(),
      );
    }

    final contextMenuBuilder = useCallback((
      BuildContext menuContext,
      EditableTextState editableTextState,
    ) {
      void pasteImage() {
        ContextMenuController.removeAny();
        unawaited(onPasteImageRef.value());
      }

      if (defaultTargetPlatform == TargetPlatform.iOS) {
        unawaited(
          ref.read(mediaUploadServiceProvider).clipboardHasImage().then((
            hasImage,
          ) {
            if (clipboardHasImage.value != hasImage) {
              clipboardHasImage.value = hasImage;
            }
          }),
        );
      }

      Future<void> onPaste(SelectionChangedCause cause) =>
          handlePaste(editableTextState, cause);
      final pasteLabel = WidgetsLocalizations.of(menuContext).pasteButtonLabel;

      if (defaultTargetPlatform == TargetPlatform.iOS &&
          SystemContextMenu.isSupportedByField(editableTextState)) {
        return SystemContextMenu.editableText(
          editableTextState: editableTextState,
          items: composerSystemContextMenuItems(
            context: menuContext,
            editableTextState: editableTextState,
            showPasteImage: clipboardHasImage.value,
            onPasteImage: pasteImage,
            onPaste: onPaste,
          ),
        );
      }

      final buttonItems = composerContextMenuButtonItems(
        editableTextState,
        onPaste,
        injectPasteWhenMissing: clipboardHasImage.value,
        pasteLabel: pasteLabel,
      );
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

    return Actions(
      key: const ValueKey('compose-text-field-actions'),
      actions: {
        PasteTextIntent: CallbackAction<PasteTextIntent>(
          onInvoke: (intent) {
            final editableTextState = focusNode.context
                ?.findAncestorStateOfType<EditableTextState>();
            if (editableTextState != null) {
              unawaited(handlePaste(editableTextState, intent.cause));
            }
            return null;
          },
        ),
      },
      child: TextField(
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
      ),
    );
  }
}
