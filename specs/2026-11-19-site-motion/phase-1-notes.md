# Site motion: phase 1 notes

What phase 1 decided and parked, for the phase 2–5 planners. The code is the source of truth for the kit API (`src/components/motion/`); the spec states the contract.

## Rulings

- Ruling R1: the waveform scrubber sits above the deck, not under the hero as in mockup 01 — inside the summary it would break the summary's no-"month" rule and remount on every pick, losing focus — cost if wrong: layout move in Home.tsx. — **Reversed by Home v2** (`home-v2-plan.md` H6).
- Ruling R2: mockup 01's 150,000 goal flag and pace are dropped from Home — they need /api/milestones, and Milestones already owns goals — cost if wrong: an extra query on Home. — **Reversed by Home v2** (`home-v2-plan.md` H6).
- Ruling R3: per-month chapter markers go; chapters stay in bar labels, per-year lists under the waveform and the month view — planner's recommendation, keeps names reachable — cost if wrong: re-adding markers to Waveform.
- Ruling R4: Milestones uses the motion tokens and keeps playing its arrival every visit until phase 2 adds useMoment there — cost if wrong: one hook call.
- Ruling R5: the 13px floor and --radius-art apply site-wide via poster-ui.css — the owner asked for consistency through the whole site — cost if wrong: scoping a selector.
- Ruling R6: only the selection's albums are certified, never a month's — a month never reaches 1,000 album listens meaningfully — cost if wrong: one prop.
- Ruling R7: the hours headline's clock does not spin; only an artwork label turns — a spinning clock reads as broken — cost if wrong: one condition in Badge.
- Ruling R8: Waveform — Home/End select the focused bar in place (old MonthStrip behaviour); focus follows a drag; a press is a click until it moves 4px and leaves its bar; the click ending a drag is dropped; overlapping year ticks are hidden keeping first and last — controller rulings on the implementer's concerns — cost if wrong: small gesture tweaks.
- Ruling R9: when only one of the first/last year labels fits, keep the last (current year) — it matters more — cost if wrong: one comparison.
- Ruling R10: a waveform band shows its leader's name only when the band can hold the whole name; narrower bands stay coloured with the name as their accessible name — never truncate mid-name — cost if wrong: band label logic in Waveform.
- Ruling R11: the per-year chapter lists move below the summary/month view and render only when chapters exist — late-loading content must never shift what's above the fold, and the owner has no chapters today (an empty held line otherwise) — cost if wrong: moving one block.
- Ruling R12: waveform bands stay aria-hidden; leaders are read via bar labels — satisfies R10 — cost if wrong: aria on bands.
- Ruling R13: add Task 8 to phase 1 — a site-wide 13px type-floor sweep with a global style-contract guard — the owner asked for consistency through the whole site and R5 already made the floor site-wide — cost if wrong: denser legacy layouts may need follow-up tweaks (controller checks visually).
- Ruling R14: Task 8 (mechanical sweep, visually checked) is reviewed inside the whole-branch review rather than a separate task review — cost if wrong: a missed regression surfaces in the final review instead.
- Ruling R15: Moments' remaining overshoot (~+1.16 kB gzip after the moves) is accepted as the shared kit's cost (the kit replaced Moments' own copies) — reported to the owner — cost if wrong: a later split of the kit chunk.
- Ruling R16: outside All history, albums keep their tier ring and pill (certified within the period) but show no next mark or progress band — spec: Next stays hidden outside All history — cost if wrong: hiding the ring too.
- Ruling R17: next-mark copy reads "N more to 1K" — "600 to 1K" read as a range — cost if wrong: one string.
- Ruling R18: moment roots never nest; dialogs portal out of page roots in phase 5 — documented now — cost if wrong: phase 5 rework.
- Ruling R19 (parked to phase 2 kit owner): play→play id change keeps `play` without restarting entrances — pages that change a moment id must remount the animated DOM (key on the id) — cost if wrong: a lost entrance.
- Ruling R20 (parked to phase 2): "no tier" is spelled `tier: undefined` on Vinyl and `'plain'` on TierPill — unify when Plaque/Medal land — cost if wrong: a translation line per caller.
- Ruling R21 (parked to phase 2): TierPill gets a `size` prop when a second large pill appears — cost if wrong: one page override.
- Ruling R22 (parked to phase 2, first `scope:'local'` consumer): useMoment marks a moment seen even under reduced motion — fix before local scope ships so a later motion-on visitor still sees it — cost if wrong: a permanently skipped moment.

## Parked for later phases

- Phase 2 kit owner: R19 (remount animated DOM when a moment id changes), R20 (one spelling for "no tier"), R21 (`TierPill` size prop), R22 (don't mark a moment seen under reduced motion before `scope: 'local'` ships).
- Phase 3: a shared `IntersectionObserver` for many `useInView` users (Countdown lists).
- Phase 5: a read-only `Waveform` for artist details; portal `EntityDetails` out of page moment roots.
- Any phase: grow the global style guard (hex, radius) with a shrinking allow-list of legacy files; `.record-scene` in `index.css` is dead CSS; the app's motion choice doesn't yet stop non-kit animations or transitions inside moment roots.

## Bundle (kB gzip, page JS plus the shared kit chunk)

| Page     | Before | After                       | Budget                         |
| -------- | ------ | --------------------------- | ------------------------------ |
| Entry JS | 83.78  | 84.07                       | ±0.5                           |
| Home     | 5.74   | 8.10 + 2.04 = 10.14 (+4.40) | +5                             |
| Moments  | 6.57   | 5.78 + 2.04 = 7.82 (+1.25)  | +0.5, overshoot accepted (R15) |
