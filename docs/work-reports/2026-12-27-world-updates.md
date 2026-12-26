# World updates and shared snapshots

Baseline 727b1fc on feat/simpludify-0.4.0-landscape, main 61ba8c2. The game still installs the published Simpludify 0.5.1 SDK. The model entry now delegates to the modules described in [architecture](../architecture.md). Snapshot editing is local to the simulation. The SDK history ring owns retention and the planning session owns revision checks. Neither needs to know about the game roster or door wiring.

Two sharing tests failed against the baseline. The final local type check and 52 unit cases passed, including unchanged references, frozen history frames, delayed doors, external input isolation, occupancy rollback, forks and rewind. A seeded comparison of 1,000 plans with the previous model matched worlds, conflicts and logs across 6,545 attempted steps including additional rewind checks.

In a two-row fixture with 512 people, 512 closed doors and one person waiting for 200 steps, the 201 retained worlds referenced 102,912 distinct person records and 102,912 door records before the change. The revised model referenced 712 people and 512 doors, with the same final state. These are identity counts. A changed array still copies its references once. Occupancy can require a full rebuild after branching. Browser and CI checks are pending.
