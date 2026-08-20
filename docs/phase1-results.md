# Phase 1 verification results

## Outcome

The Phase 1 exit behavior is met at the current Low tier: the GPU solver
maintains thermal convection for 30 minutes, exposes temperature and velocity
diagnostics, and passes isolated GPU cases for uniform rest, thermal diffusion,
Guo buoyancy, and link bounce-back walls.

This does not yet satisfy the overall Normal-tier performance acceptance. The
single-phase solver is currently fixed at 256 × 512; a 512 × 1024 solver run in
a visible unthrottled window remains pending.

## Environment and workload

- Date: 2026-08-20
- Browser: Chrome 151 through headless Playwright
- Adapter reported by WebGPU: NVIDIA, Ampere
- Grid: 256 × 512
- Simulation passes: 3 per step
- Approximate simulation field memory: 10 MiB
- Presentation surface: 1040 × 1757
- Fixed application timestep: 1/60 second
- Requested duration: 1,800,000 ms
- Requested sample interval: 1,000 ms
- Recorded samples: 1,781, covering 1.004 s through 1,800.002 s
- Maximum recorded sample gap: 1.743 s

Generated JSON and screenshots remain under ignored `test-results/playwright/`
and are not committed.

## Thirty-minute thermal-convection run

| Metric | Minimum | Mean | p50 | p95 | Maximum |
| --- | ---: | ---: | ---: | ---: | ---: |
| Display FPS | 13.2 | 59.11 | 59.9 | 60.0 | 62.1 |
| Simulation steps/s | 14.7 | 59.94 | 59.9 | 60.1 | 62.0 |
| GPU step time (ms) | 0.07 | 0.077 | 0.07 | 0.13 | 0.13 |
| Maximum lattice speed | 0.000940 | 0.02352 | 0.02034 | 0.06349 | 0.07452 |
| Average density | 0.999993 | 1.000543 | 1.000542 | 1.001046 | 1.001092 |

Display FPS p1 was 55.7 and p5 was 55.9. Simulation steps/s p1 was 59.7
and p5 was 59.9. Two samples fell below 30 steps/s; all other samples exceeded
the 30 steps/s Normal-target rate. The final sample after screenshot work was
not part of the stability series and reported 54.3 steps/s.

- Non-finite cells: zero in all 1,781 samples.
- Temperature minimum: 0.0 throughout.
- Temperature maximum: 1.0 normally, with a maximum recorded overshoot of
  0.0001.
- Total horizontal momentum range: -0.0563 to 0.0421.
- Total vertical momentum range: -0.985 to 0.919.
- Console errors, page errors, failed requests, and WebGPU validation errors:
  zero.
- Unavailable numeric sample fields: zero.

The average-density increase to 1.001092 is bounded over this run but is not
treated as a calibrated conservation tolerance. Phase 2 must add explicit
phase-mass diagnostics and retain density-drift reporting.

## Isolated GPU validation cases

All cases were rerun immediately before the sustained test.

| Case | Result | Measured comparison |
| --- | --- | --- |
| Uniform rest | Pass | Zero speed and momentum; T = 0.5; rho = 1 |
| Thermal diffusion | Pass | Relative analytic amplitude error 9.36e-6 |
| Controlled buoyancy | Pass | Speed error 5.54e-5; momentum error 7.12e-5 |
| Wall bounce-back | Pass | One-step reflected-population error 1.26e-9 |

## Remaining support and acceptance limits

- The 30-minute run was headless. A visible unthrottled-window measurement is
  still required for the overall performance acceptance.
- The single-phase solver has not yet been measured at the 512 × 1024 Normal
  tier.
- Browser/GPU coverage is currently Chrome on NVIDIA Ampere only.
- The current validation covers single-phase thermal flow. Phase-field mass,
  droplets, coalescence, and surface-tension validation belong to Phase 2.
