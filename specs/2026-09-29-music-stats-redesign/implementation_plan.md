# Implementation plan

Status: Implemented

1. Redesign the shared shell, navigation and responsive type/surface system. Group existing destinations by purpose, introduce a mobile More menu, preserve old URLs and implement browser history. Keep global filters and error/loading states intact.
2. Replace Overview's decorative hero and playable hourly statistics with a concise static dashboard. Keep leaders and measured totals prominent; add song rankings and explicit section links. Load trend charts and entity dialogs only on demand.
3. Remove duplicate Stories from Explore. Lazy-load tools on first selection and retain visited components/drafts. Add an Insights section index and organize archive tools into task-based groups without deleting any capabilities.
4. Rebrand visible product identity, metadata, favicon and exported cards. Preserve internal identifiers and provider-specific action labels that convey actual destinations and source limitations.
5. Verify routes/back navigation, filter behavior, empty states, static hourly selection, draft retention and existing analytics with meaningful UI coverage. Run full test/lint/build checks and inspect light/dark desktop/mobile with synthetic fixtures. Compare generated JS sizes to the recorded baseline (shell 329.44 KB, Overview 352.70 KB uncompressed).

No server API, source archive, deployment, authentication contract or provider integration changes.

Refine the visual layer toward the approved poster language, retaining the verified functional architecture. Reinspect contrast, wrapping and mobile layouts before delivery.

Theme follow-up: complete shared color/control tokens and extend the poster layer to older component surfaces. Inspect every route and all six Explore tools in both themes at desktop/mobile widths, including entity dialogs and sign-in. Run the existing required checks and confirm lazy route styles cannot replace shared controls.
