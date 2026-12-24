# Q3 draft pilot

One live run, made before the current assistant existed. It asked one model eight questions about one invented person: four with evidence and four without.

| Method | Exact supported answers | Unsupported answered | Calls | Elapsed |
| --- | ---: | ---: | ---: | ---: |
| Exact-label illustration | 1/4 | 0/4 | 0 | <1 ms |
| Raw fictional CV | 4/4 | 0/4 | 1 | 3.73 s |
| Structured fictional profile | 4/4 | 0/4 | 1 | 3.62 s |
| Plan, retrieve and select | 4/4 | 0/4 | 2 | 7.72 s |

The sample is far too small to show that one method is better. The times include a local transport adapter.

The code it measured has been replaced, so the run cannot be repeated from this version. It is in the Git history as `evaluation/q3/context-pilot.ts`. The assistant that replaced it has [its own evaluation](../evaluation/agent/README.md).
