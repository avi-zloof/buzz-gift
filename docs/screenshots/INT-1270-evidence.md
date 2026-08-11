# INT-1270 — Typography evidence

## Before (user comparison)
Side-by-side Buzz vs ChatGPT refs (auth media):
- Buzz (15sp body): https://buzz2.aviz.co.il/media/8f8bb13609d991d4060ed161b6fc47e64931696a52572c65991dbe2d48afcd73.png
- ChatGPT: https://buzz2.aviz.co.il/media/76a2b60c9083f91ea837b14eccc43f163f569022af18950fe41013568c54e3aa.png

## After (this PR)
Simulator screenshot not captured: agent rules forbid `flutter run` / `flutter build`, and the booted simulator only has a stale `Buzz (INT-1268-ios-simulator)` build without this typography change.

## Change summary
| Token | Before | After |
|-------|--------|-------|
| message body / system body / activity preview | 15sp / 20lh | **17sp / 22lh** |
| username / metadata / timestamp / system heading | 15sp / 17lh | **17sp / 19lh** |
| reply preview / reactions / activity context / content list body | 13.1sp / 17lh | **14sp / 18lh** |
| filter chips / search idle hint | 15sp | **17sp** |

## Test proof
```bash
cd mobile
flutter analyze   # No issues found
flutter test test/shared/theme/message_typography_test.dart
flutter test test/features/search/search_page_test.dart
```
