# World updates and shared snapshots

Baseline 727b1fc on feat/simpludify-0.4.0-landscape, main 61ba8c2. The game still installs the published Simpludify 0.5.1 SDK. The model entry now delegates to the modules described in [architecture](../architecture.md). Snapshot editing is local to the simulation. The SDK history ring owns retention and the planning session owns revision checks. Neither needs to know about the game roster or door wiring.

Two sharing tests failed against the baseline. The final local type check and 52 unit cases passed, including unchanged references, frozen history frames, delayed doors, external input isolation, occupancy rollback, forks and rewind. A seeded comparison of 1,000 plans with the previous model matched worlds, conflicts and logs across 6,545 attempted steps including additional rewind checks.

In a two-row fixture with 512 people, 512 closed doors and one person waiting for 200 steps, the 201 retained worlds referenced 102,912 distinct person records and 102,912 door records before the change. The revised model referenced 712 people and 512 doors, with the same final state. These are identity counts. A changed array still copies its references once. Occupancy can require a full rebuild after branching.

## Verification

The 691-line model module now has a 14-line export surface and 11 focused modules. The model contains more code overall to isolate updates, track active programs and maintain derived indices. A separate comparison using four people, 32 doors, randomized wiring and delays, and 100 scenarios matched the former model across 13,800 operations including 1,542 rewinds. The sparse workload above measures retained record identities only. It does not establish a heap or frame-rate improvement.

[c3b43b9](https://github.com/oz-coden/Run-To-Exit/commit/c3b43b9daee019be2404f7efc2b52a707f00ad06) passed npm ci, npm run check, npm test and npm run build. [Game CI](https://github.com/oz-coden/Run-To-Exit/actions/runs/51981960611) passed six configurations with 52 unit and 14 browser cases per configuration. [SDK CI](https://github.com/oz-coden/Simpludify/actions/runs/51982062236) exercised the same revision with packed Simpludify 0.5.2 candidate dependencies. All 84 browser cases passed on each SDK without retries. No physical phone tests were run. Deployment is main-only and was skipped. The changes remain on the work branch.
