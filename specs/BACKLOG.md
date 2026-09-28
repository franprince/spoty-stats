# Active delivery milestones

| Milestone | Work | Dependency | Status |
| --- | --- | --- | --- |
| Archive portability A | Selective prepared exports and checkpoints | Shared arrival schema/API contract | Done |
| Archive portability B | Background imports and progress/retry UI | Shared HTTP/job contract | Done |
| Archive portability C | Container persistence regression test | Existing production image and compatible import API | Done |
| Archive portability integration | Full gates, review and PR | A, B, C | Done — [PR #18](https://github.com/franprince/spoty-stats/pull/18) |
| Soundtrack video A | Configurable history timeline and preview | Merged artist identity | Done |
| Soundtrack video B | MP4 rendering and production packaging | Soundtrack video A | Done |
| Artist stats follow-up | Reproduce and fix statistics display | Soundtrack video B, per user order | Done |
| Animated graphs A | Shared motion; journeys, clock, returns and race milestones | Existing canonical artist/track data | Done |
| Animated graphs B | Artist/genre landscapes, turning points, persistence and favorites | Shared bounded story contract | Done |
| Animated graphs C | Sourced artist countries, map, lookup and portable metadata | Shared story contract and provider semantics | Done |
| Animated graphs integration | Linked timeline, owner era names, accessibility and verification | Animated graphs A, B, C | Done |

Owner authorized A, B and C in parallel on 2026-09-12. Off-VPS scheduled backups,
production configuration changes and deploying this work are not included.

On 2026-09-27, the owner authorized all additive animated-graph tasks in
parallel, with Astra coordinating. See
[`animated-listening-graphs`](2026-09-27-animated-listening-graphs/spec.md).
This scope covers local implementation and verification, not deployment.
