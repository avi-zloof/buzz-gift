/// Return semantic recipients for an outgoing message.
///
/// Stream messages notify only explicit mentions (plus thread agents merged
/// before this call). A DM addresses every other participant, so it must carry
/// recipient `p` tags even when the composer text contains no `@mention`. Agent
/// harnesses and human notification subscriptions both rely on those tags.
List<String> messageMentionPubkeys({
  required bool isDm,
  required String senderPubkey,
  List<String> explicitMentions = const [],
  List<String> participantPubkeys = const [],
  List<String> memberPubkeys = const [],
}) {
  final candidates = isDm
      ? [...explicitMentions, ...memberPubkeys, ...participantPubkeys]
      : explicitMentions;
  final sender = senderPubkey.trim().toLowerCase();

  final seen = <String>{};
  final result = <String>[];
  for (final pk in candidates) {
    final normalized = pk.trim().toLowerCase();
    if (normalized.isEmpty ||
        normalized == sender ||
        seen.contains(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.add(normalized);
  }
  return result;
}
