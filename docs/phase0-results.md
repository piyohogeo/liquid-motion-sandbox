# Phase 0 feasibility result

Measured on 2026-08-20 with the headed Playwright smoke workflow.

## Environment

- Browser: Chrome 151.0.0.0 on Windows 10
- WebGPU adapter: NVIDIA Ampere
- Physical GPU: NVIDIA GeForce RTX 3090
- GPU power limit reported by `nvidia-smi`: 210 W
- Driver: 591.86
- A second RTX 2070 was present, but the WebGPU adapter reported Ampere and
  therefore selected the RTX 3090.

## Workload

- Grid: 512 × 1024
- Fields: two RGBA32F buffers, 16 MiB total
- Compute passes: 8 per submitted probe step
- Rendering: direct full-screen render from the active GPU field
- Canvas: 1040 × 1195 physical pixels during the recorded run
- Capture: inactive
- Timestamp queries: available

## Recorded result

Five half-second metric samples were retained in the downloaded report.

| Metric | Result |
| --- | ---: |
| Display FPS, mean | 60.60 |
| Display FPS, p95 | 63.27 |
| Submitted probe steps/s, mean | 60.21 |
| Submitted dispatches/s, mean | 481.66 |
| GPU step time, mean | 0.1573 ms |
| GPU step time, p50 | 0.1311 ms |
| GPU step time, p95 | 0.1966 ms |

The headed page showed a continuously animated field and populated adapter and
timing diagnostics. Playwright observed no console errors, page errors, failed
requests, or unsupported-browser state. It also downloaded and decoded a
schema-version-1 benchmark report with five samples.

These numbers characterize the Phase 0 representative stencil probe, not the
later thermal multiphase solver. GPU capacity derived from this synthetic probe
must not be reported as physical simulation throughput.
