# Approved review plan

1. Simplify Favorites and PageHeading checks. Replace brittle motion assertions with rendered state checks where jsdom supports them. Keep direct CSS tests for unsupported media and pseudo-elements.
2. Consolidate overlapping tests in style-contract and record-wall. Check retained constraints against deliberate invalid examples.
3. Reduce fixture sizes, avoid unnecessary renders and synchronize on actual outcomes in home-wall and kit-gallery. Recheck navigation, loading, focus, motion and archive edge cases.

Use one draft PR per step. Compare three serial runs of the touched suites before and after. Run the full pre-push suite on the combined stack.
