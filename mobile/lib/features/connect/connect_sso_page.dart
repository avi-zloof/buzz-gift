import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_hooks/flutter_hooks.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';

import '../../shared/auth/auth.dart';
import '../../shared/connect/connect.dart';
import '../../shared/theme/theme.dart';
import '../../shared/widgets/buzz_loading_indicator.dart';
import '../../shared/widgets/tappable_flapping_bee.dart';

const _onboardingChartreuse = Color(0xFFD7D72E);
const _onboardingShellBottom = Color(0xFFD7E7F6);
const _onboardingCtaLabel = Color(0xFFD7E6F0);
const _onboardingInk = Color(0xFF111111);
const _onboardingEitanGreen = Color(0xFF79B82A);
const _onboardingMutedInk = Color(0xB3111111);

final connectSsoClientProvider = Provider<ConnectSsoClient>((ref) {
  return ConnectSsoClient();
});

/// Work-email + 6-digit SSO. Same relay APIs as web `/connect`.
class ConnectSsoPage extends HookConsumerWidget {
  const ConnectSsoPage({super.key, this.pairingPageBuilder});

  /// Optional pairing fallback. Passed from the app shell so this feature
  /// does not import pairing.
  final WidgetBuilder? pairingPageBuilder;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stage = useState(ConnectSsoStage.email);
    final email = useState('');
    final code = useState('');
    final error = useState<String?>(null);
    final submitting = useState(false);
    final expiresAt = useState<DateTime?>(null);
    final now = useState(DateTime.now());
    final emailFocus = useFocusNode();
    final codeFocus = useFocusNode();

    useEffect(() {
      if (stage.value != ConnectSsoStage.code || expiresAt.value == null) {
        return null;
      }
      final timer = Stream.periodic(const Duration(seconds: 1)).listen((_) {
        now.value = DateTime.now();
      });
      return timer.cancel;
    }, [stage.value, expiresAt.value]);

    useEffect(() {
      if (stage.value == ConnectSsoStage.code) {
        codeFocus.requestFocus();
      }
      return null;
    }, [stage.value]);

    Future<void> sendCode() async {
      error.value = null;
      submitting.value = true;
      try {
        await ref.read(connectSsoClientProvider).requestCode(email.value);
        expiresAt.value = DateTime.now().add(connectSsoCodeTtl);
        stage.value = connectSsoAdvanceToCode();
      } catch (cause) {
        error.value = cause is ConnectSsoException
            ? cause.message
            : 'Could not complete sign-in';
      } finally {
        submitting.value = false;
      }
    }

    Future<void> verify([String? nextCode]) async {
      error.value = null;
      submitting.value = true;
      try {
        final identity = await ref
            .read(connectSsoClientProvider)
            .verify(email: email.value, code: nextCode ?? code.value);
        final community = Community.create(
          name: identity.displayName.trim().isEmpty
              ? Community.nameFromUrl(defaultConnectSsoRelayUrl)
              : identity.displayName.trim(),
          relayUrl: defaultConnectSsoRelayUrl,
          pubkey: identity.pubkey,
          nsec: identity.nsec,
        );
        await ref
            .read(authProvider.notifier)
            .authenticateWithCommunity(community);
      } catch (cause) {
        error.value = cause is ConnectSsoException
            ? cause.message
            : 'Could not complete sign-in';
      } finally {
        submitting.value = false;
      }
    }

    Future<void> submit() async {
      if (stage.value == ConnectSsoStage.email) {
        await sendCode();
        return;
      }
      await verify();
    }

    void onCodeChanged(String value) {
      final next = applyConnectCodeInput(value);
      code.value = next.code;
      if (next.autoSubmit && !submitting.value) {
        verify(next.code);
      }
    }

    final remaining = expiresAt.value?.difference(now.value);

    return AnnotatedRegion<SystemUiOverlayStyle>(
      key: const Key('connect-sso-system-overlay'),
      value: const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: Brightness.dark,
        statusBarBrightness: Brightness.light,
      ),
      child: Scaffold(
        backgroundColor: _onboardingChartreuse,
        body: _OnboardingBackground(
          child: SafeArea(
            child: LayoutBuilder(
              builder: (context, constraints) {
                return SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(
                    Grid.gutter,
                    Grid.sm,
                    Grid.gutter,
                    Grid.sm,
                  ),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: constraints.maxHeight - (Grid.sm * 2),
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          width: 136,
                          height: 136,
                          alignment: Alignment.center,
                          decoration: const BoxDecoration(
                            shape: BoxShape.circle,
                            color: Color(0x4DFFFFFF),
                          ),
                          child: const TappableFlappingBee(
                            width: 76,
                            color: _onboardingEitanGreen,
                          ),
                        ),
                        const SizedBox(height: Grid.sm),
                        Text(
                          'Welcome to Eitan-Buzz',
                          textAlign: TextAlign.center,
                          style: context.textTheme.headlineSmall?.copyWith(
                            color: _onboardingInk,
                            fontWeight: FontWeight.w600,
                            letterSpacing: -0.4,
                          ),
                        ),
                        const SizedBox(height: Grid.xxs),
                        Text(
                          'Use your work email. We’ll send a 6-digit code.',
                          textAlign: TextAlign.center,
                          style: context.textTheme.bodyMedium?.copyWith(
                            color: _onboardingMutedInk,
                          ),
                        ),
                        const SizedBox(height: Grid.md),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 440),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              TextField(
                                key: const Key('connect-sso-email'),
                                focusNode: emailFocus,
                                enabled:
                                    stage.value == ConnectSsoStage.email &&
                                    !submitting.value,
                                keyboardType: TextInputType.emailAddress,
                                autocorrect: false,
                                textInputAction: TextInputAction.next,
                                style: context.textTheme.bodyLarge?.copyWith(
                                  color: _onboardingInk,
                                ),
                                cursorColor: _onboardingInk,
                                decoration: _fieldDecoration(
                                  context,
                                  label: 'Work email',
                                  hint: connectSsoEmailPlaceholder,
                                ),
                                onChanged: (value) => email.value = value,
                                onSubmitted: (_) {
                                  if (!submitting.value) submit();
                                },
                              ),
                              if (stage.value == ConnectSsoStage.code) ...[
                                const SizedBox(height: Grid.xs),
                                TextField(
                                  key: const Key('connect-sso-code'),
                                  focusNode: codeFocus,
                                  enabled: !submitting.value,
                                  keyboardType: TextInputType.number,
                                  textInputAction: TextInputAction.done,
                                  maxLength: connectSsoCodeLength,
                                  inputFormatters: [
                                    FilteringTextInputFormatter.digitsOnly,
                                  ],
                                  style: context.textTheme.bodyLarge?.copyWith(
                                    color: _onboardingInk,
                                    letterSpacing: 6,
                                  ),
                                  cursorColor: _onboardingInk,
                                  decoration: _fieldDecoration(
                                    context,
                                    label: '6-digit code',
                                  ).copyWith(counterText: ''),
                                  onChanged: onCodeChanged,
                                  onSubmitted: (_) {
                                    if (!submitting.value) submit();
                                  },
                                ),
                                if (remaining != null)
                                  Padding(
                                    padding: const EdgeInsets.only(
                                      top: Grid.xxs,
                                    ),
                                    child: Text(
                                      formatConnectCodeExpiry(remaining),
                                      key: const Key('connect-sso-expiry'),
                                      style: context.textTheme.bodySmall
                                          ?.copyWith(
                                            color: _onboardingMutedInk,
                                          ),
                                    ),
                                  ),
                              ],
                              const SizedBox(height: Grid.sm),
                              FilledButton(
                                key: const Key('connect-sso-submit'),
                                style: _onboardingButtonStyle,
                                onPressed: submitting.value ? null : submit,
                                child: submitting.value
                                    ? const SizedBox(
                                        width: 22,
                                        height: 22,
                                        child: BuzzLoadingIndicator(
                                          size: 22,
                                          color: _onboardingCtaLabel,
                                        ),
                                      )
                                    : Text(connectSsoSubmitLabel(stage.value)),
                              ),
                              if (stage.value == ConnectSsoStage.code) ...[
                                const SizedBox(height: Grid.xxs),
                                TextButton(
                                  key: const Key('connect-sso-resend'),
                                  style: _onboardingSecondaryButtonStyle,
                                  onPressed: submitting.value
                                      ? null
                                      : () {
                                          code.value = '';
                                          sendCode();
                                        },
                                  child: const Text('Resend code'),
                                ),
                                TextButton(
                                  key: const Key('connect-sso-different-email'),
                                  style: _onboardingSecondaryButtonStyle,
                                  onPressed: submitting.value
                                      ? null
                                      : () {
                                          stage.value = ConnectSsoStage.email;
                                          code.value = '';
                                          error.value = null;
                                          expiresAt.value = null;
                                        },
                                  child: const Text('Use a different email'),
                                ),
                              ],
                              if (pairingPageBuilder != null) ...[
                                const SizedBox(height: Grid.xxs),
                                TextButton(
                                  key: const Key('connect-sso-use-pairing'),
                                  style: _onboardingSecondaryButtonStyle,
                                  onPressed: submitting.value
                                      ? null
                                      : () {
                                          Navigator.of(context).push(
                                            MaterialPageRoute<void>(
                                              builder: pairingPageBuilder!,
                                            ),
                                          );
                                        },
                                  child: const Text('Use pairing code'),
                                ),
                              ],
                              if (error.value != null)
                                Padding(
                                  padding: const EdgeInsets.only(top: Grid.xxs),
                                  child: Text(
                                    error.value!,
                                    key: const Key('connect-sso-error'),
                                    textAlign: TextAlign.center,
                                    style: context.textTheme.bodySmall
                                        ?.copyWith(
                                          color: const Color(0xFFB42318),
                                        ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

InputDecoration _fieldDecoration(
  BuildContext context, {
  required String label,
  String? hint,
}) {
  return InputDecoration(
    labelText: label,
    hintText: hint,
    labelStyle: context.textTheme.bodyMedium?.copyWith(
      color: _onboardingMutedInk,
    ),
    hintStyle: context.textTheme.bodyMedium?.copyWith(
      color: _onboardingMutedInk,
    ),
    filled: true,
    fillColor: const Color(0x66FFFFFF),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(Radii.md),
      borderSide: BorderSide(color: _onboardingInk.withValues(alpha: 0.18)),
    ),
    focusedBorder: const OutlineInputBorder(
      borderRadius: BorderRadius.all(Radius.circular(Radii.md)),
      borderSide: BorderSide(color: _onboardingInk),
    ),
    disabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(Radii.md),
      borderSide: BorderSide(color: _onboardingInk.withValues(alpha: 0.08)),
    ),
  );
}

final _onboardingButtonStyle = FilledButton.styleFrom(
  minimumSize: const Size.fromHeight(48),
  backgroundColor: _onboardingInk,
  foregroundColor: _onboardingCtaLabel,
  disabledBackgroundColor: _onboardingInk.withValues(alpha: 0.38),
  disabledForegroundColor: _onboardingCtaLabel.withValues(alpha: 0.7),
);

final _onboardingSecondaryButtonStyle = TextButton.styleFrom(
  backgroundColor: _onboardingInk.withValues(alpha: 0.1),
  foregroundColor: _onboardingInk,
  disabledBackgroundColor: _onboardingInk.withValues(alpha: 0.05),
  disabledForegroundColor: _onboardingInk.withValues(alpha: 0.45),
);

class _OnboardingBackground extends StatelessWidget {
  const _OnboardingBackground({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      key: const Key('connect-sso-onboarding-background'),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [_onboardingChartreuse, _onboardingShellBottom],
        ),
      ),
      child: CustomPaint(painter: const _DotGridPainter(), child: child),
    );
  }
}

class _DotGridPainter extends CustomPainter {
  const _DotGridPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final dotPaint = Paint()..color = _onboardingInk.withValues(alpha: 0.08);
    const spacing = 24.0;
    for (var x = 0.0; x <= size.width; x += spacing) {
      for (var y = 0.0; y <= size.height; y += spacing) {
        canvas.drawCircle(Offset(x, y), 1, dotPaint);
      }
    }
  }

  @override
  bool shouldRepaint(_DotGridPainter oldDelegate) => false;
}
