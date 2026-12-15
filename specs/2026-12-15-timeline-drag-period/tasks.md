# Timeline drag period

Steps and tests for each task are in `implementation_plan.md`.

- [ ] 1. Opt-in span selection in `Waveform` (drag and Shift + arrows), with its block, tag and spoken text.
- [ ] 2. Home: scrubber span, `spanDates`, `onSelectPeriod`, the deck's "Back to" button, focus after the change. Needs 1.
- [ ] 3. App: one-change custom period, the remembered period and its forgetting. Needs 2.
- [ ] 4. `bun run ci`, lint and format from a clean copy, browser check, `verification.md`. Needs 1 to 3.
