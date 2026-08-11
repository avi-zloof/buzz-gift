# INT-1266 tape

- Cast: Dev
- Problem: Allowlisted Aviz could not @ Buzz-Agent in #Buzz because Desktop gated on stale kind:10100 channel_ids.
- Fix: Channel-scoped @ eligibility accepts live channel membership OR 10100 channel_ids; access still from respond_to/allowlist.
- Part B (Selected people → republish 10100) deferred — needs ACP/Desktop IPC.
- Tests: 27/27 agentAutocompleteEligibility.test.mjs
- PR: https://github.com/avi-zloof/buzz/pull/9
