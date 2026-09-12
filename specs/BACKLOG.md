# Active delivery milestones

| Milestone | Work | Dependency | Status |
| --- | --- | --- | --- |
| Archive portability A | Selective prepared exports and checkpoints | Shared arrival schema/API contract | In Progress |
| Archive portability B | Background imports and progress/retry UI | Shared HTTP/job contract | In Progress |
| Archive portability C | Container persistence regression test | Existing production image and compatible import API | In Progress |
| Archive portability integration | Full gates, review and PR | A, B, C | Pending |

Owner authorized A, B and C in parallel on 2026-09-12. Off-VPS scheduled backups,
production configuration changes and deploying this work are not included.
