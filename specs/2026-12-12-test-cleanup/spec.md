# UI test cleanup

Implemented · 2026-12-12

The user approved the three-PR review plan. Repeated renders and large fixtures slow down feedback. Some tests match entire CSS rules or repeat checks made elsewhere.

- Preserve visible warnings, accessible headings, keyboard interactions, and animation and reduced-motion behavior while removing duplicated assertions and setup.
- Consolidate shared style checks. Retain safeguards for theme tokens, CSS ownership, minimum type sizes, layers and breakpoints.
- Use small samples for local interactions. Keep long archives, silent periods and partial months where those distinctions matter. Check asynchronous outcomes without arbitrary sleeps.
- Compare repeated serial Vitest runs of affected files on the same machine. Verify the stack with project CI. No product changes, real user data, or live Spotify calls.

## Spec refinement

The user approved the existing three-step plan in the review. No additional refinement requested.
