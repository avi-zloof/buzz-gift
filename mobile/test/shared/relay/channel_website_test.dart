import 'package:flutter_test/flutter_test.dart';

import 'package:buzz/shared/relay/channel_website.dart';

void main() {
  test('parseChannelWebsitesContent returns empty for blank content', () {
    expect(parseChannelWebsitesContent(''), isEmpty);
    expect(parseChannelWebsitesContent('   '), isEmpty);
  });

  test('parseChannelWebsitesContent parses websites array', () {
    final sites = parseChannelWebsitesContent(
      '{"websites":[{"id":"site-1","title":"Atrium","url":"https://example.com/docs"}]}',
    );
    expect(sites, hasLength(1));
    expect(sites.first.id, 'site-1');
    expect(sites.first.title, 'Atrium');
    expect(sites.first.url, 'https://example.com/docs');
  });

  test('parseChannelWebsitesContent normalizes bare host URLs', () {
    final sites = parseChannelWebsitesContent(
      '{"websites":[{"id":"site-1","title":"","url":"example.com"}]}',
    );
    expect(sites.single.url, 'https://example.com');
    expect(channelWebsiteTabLabel(sites.single), 'example.com');
  });

  test('parseChannelWebsitesContent rejects unsafe URLs and duplicate ids', () {
    expect(
      parseChannelWebsitesContent(
        '{"websites":[{"id":"a","title":"x","url":"javascript:alert(1)"}]}',
      ),
      isEmpty,
    );
    final sites = parseChannelWebsitesContent(
      '{"websites":[{"id":"a","title":"x","url":"https://good.example"},{"id":"a","title":"y","url":"https://other.example"}]}',
    );
    expect(sites, hasLength(1));
    expect(sites.first.url, 'https://good.example');
  });

  test('serializeChannelWebsites roundtrips', () {
    final json = serializeChannelWebsites([
      const ChannelWebsite(
        id: 'site-1',
        title: 'Docs',
        url: 'https://example.com',
      ),
    ]);
    expect(parseChannelWebsitesContent(json), hasLength(1));
  });
}
