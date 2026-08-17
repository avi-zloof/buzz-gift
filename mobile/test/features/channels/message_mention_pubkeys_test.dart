import 'package:flutter_test/flutter_test.dart';

import 'package:buzz/features/channels/channel.dart';
import 'package:buzz/features/channels/message_mention_pubkeys.dart';

const _human =
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const _agent =
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const _third =
    'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';

Channel _dmChannel({List<String> participantPubkeys = const [_human, _agent]}) {
  return Channel(
    id: 'dm-1',
    name: 'DM',
    channelType: 'dm',
    visibility: 'private',
    description: '',
    createdBy: _human,
    createdAt: DateTime.utc(2024, 1, 1),
    memberCount: participantPubkeys.length,
    participantPubkeys: participantPubkeys,
    isMember: true,
  );
}

void main() {
  test('plain DM messages p-tag every recipient except the sender', () {
    expect(
      messageMentionPubkeys(
        isDm: true,
        senderPubkey: _human,
        participantPubkeys: _dmChannel().participantPubkeys,
        memberPubkeys: [_human, _agent],
      ),
      [_agent],
    );
  });

  test(
    'DM recipients and explicit mentions are normalized and deduplicated',
    () {
      expect(
        messageMentionPubkeys(
          isDm: true,
          senderPubkey: _human.toUpperCase(),
          explicitMentions: [_agent.toUpperCase(), _third],
          participantPubkeys: _dmChannel().participantPubkeys,
          memberPubkeys: [_human, _agent],
        ),
        [_agent, _third],
      );
    },
  );

  test('stream messages preserve explicit-mention semantics', () {
    expect(
      messageMentionPubkeys(
        isDm: false,
        senderPubkey: _human,
        explicitMentions: const [],
        participantPubkeys: const [_human, _agent],
        memberPubkeys: const [_human, _agent],
      ),
      isEmpty,
    );
  });

  test('stream explicit mentions still pass through', () {
    expect(
      messageMentionPubkeys(
        isDm: false,
        senderPubkey: _human,
        explicitMentions: [_agent],
      ),
      [_agent],
    );
  });
}
