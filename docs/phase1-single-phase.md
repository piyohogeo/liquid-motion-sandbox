# Phase 1 single-phase thermal-flow candidate

This checkpoint connects the validated CPU reference formulations to an initial
GPU-resident, single-phase thermal-flow workload. It is available at
`/?solver=phase1`; the default URL remains the Phase 0 feasibility probe until
this candidate has broader validation coverage.

## Numerical contract

- Grid: Low tier, 256 × 512 cells.
- Units: lattice units. The controls and constants are numerical parameters,
  not directly predictive physical material properties.
- Time integration: one lattice step per fixed 1/60 second application step,
  with at most three catch-up steps per rendered frame.
- Hydrodynamics: D2Q9 BGK collision with relaxation time `tau = 0.8`, giving
  lattice kinematic viscosity `nu = (tau - 0.5) / 3 = 0.1`.
- Thermal transport: conservative first-order face-upwind advection plus
  explicit five-point diffusion with lattice diffusivity `alpha = 0.02`.
- Buoyancy: Boussinesq density difference
  `rhoDelta = -beta * (T - Tref)` with `beta = 0.18`, `Tref = 0.5`, and
  downward lattice gravity `gy = 0.0002`. Guo forcing is applied during BGK
  collision, including the half-force velocity correction.
- Initialization: a linear cold-top/hot-bottom temperature profile with a
  deterministic sinusoidal perturbation with amplitude `0.06`; density starts uniformly at one and
  velocity at rest.

Each lattice step uses three compute dispatches in this order:

1. conservative temperature advection-diffusion;
2. D2Q9 BGK collision plus Guo thermal forcing; and
3. pull streaming with link bounce-back.

All catch-up steps for a frame share one command submission. WebGPU pass order
provides storage-buffer visibility between the dispatches.

## Boundaries and stability

The top temperature is fixed at zero and the bottom temperature at one. Side
thermal boundaries are zero-normal-gradient through clamped neighbor samples.
All four hydrodynamic boundaries use halfway link bounce-back at the outer
domain links.

For the explicit thermal update in two dimensions, diffusion contributes
`4 * alpha = 0.08` to the monotonicity bound. The conservative upwind portion
also requires a cell Courant bound; the current candidate therefore requires
`abs(ux) + abs(uy) + 4 * alpha <= 1`. GPU-side maximum velocity and non-finite
reductions are not yet connected, so sustained stability validation remains a
required Phase 1 task.

## Rendering and diagnostics

The renderer reads the current temperature and D2Q9 populations directly from
GPU storage buffers, with no per-frame field readback. The temperature view is
bilinearly filtered. The velocity-magnitude view reconstructs momentum and
density in the fragment shader and maps lattice speed with a fixed `128x`
diagnostic scale. Timestamp queries, where supported, measure the
three-dispatch compute pass separately from presentation.

Every 30 rendered frames, a separate GPU reduction scans temperature and all
nine D2Q9 populations. A workgroup reduction followed by compact atomics
records non-finite or near-zero-density cell count, maximum speed, temperature
range, average density, and total momentum. Only the compact aggregate is read
back; full simulation fields remain GPU-resident. This diagnostic dispatch is
periodic and is therefore not included in the reported three passes per
simulation step.

The `?solver=phase1&case=uniform-rest` validation case initializes uniform
temperature `T = 0.5`, density `rho = 1`, zero velocity, equal top and bottom
temperatures, and zero gravity. It passes when no non-finite cells are present,
maximum speed is at most `1e-6`, temperature differs from `0.5` by at most
`1e-6`, average density differs from one by at most `1e-4`, and each component
of total momentum is at most `1e-4` in magnitude.

The `?solver=phase1&case=thermal-diffusion` case initializes
`T(x) = 0.4 + 0.25 sin(2 pi x / 256)` with periodic thermal boundaries,
diffusivity `alpha = 0.02`, zero gravity, and an initially resting fluid. At
diagnostic step `n`, its measured amplitude is compared with the continuous
reference `0.25 exp(-alpha (2 pi / 256)^2 n)`. The case passes when relative
amplitude error is at most `5e-4`, mean-temperature error is at most `1e-5`,
maximum speed is at most `1e-6`, average-density error is at most `1e-4`, and
no non-finite cells occur. Periodicity is enabled only for this isolated
validation scenario; the interactive thermal-convection case keeps its fixed
top/bottom and adiabatic side boundaries.

The `?solver=phase1&case=controlled-buoyancy` case initializes a periodic
domain at `T = 0.75`, `rho = 1`, and zero velocity. With `beta = 0.18`,
`Tref = 0.5`, and `gy = 0.0002`, the uniform Guo force is `Fy = -9e-6` per
cell and lattice step. At diagnostic step `n`, maximum speed is compared with
`n abs(Fy)` and total vertical momentum with `width * height * n * Fy`.
Relative errors must be at most `5e-3`; the case also requires zero transverse
momentum within `1e-4`, unit average density within `1e-4`, unchanged
temperature within `1e-6`, and no non-finite cells. Periodic hydrodynamic
streaming is used only to isolate the force discretization in this case.

The `?solver=phase1&case=wall-bounceback` case places an additional `0.01` in
the west-moving D2Q9 population of the cell adjacent to the left wall. Thermal
transport and collision are bypassed for this case, exactly one streaming step
is submitted, and subsequent frames only render and reduce diagnostics. Link
bounce-back must place `1/9 + 0.01` in the opposite east-moving population,
while the incoming west-moving population must return to its `1/9` baseline.
The maximum absolute population error must be at most `1e-7` and no non-finite
cells may occur.

This is deliberately a single-phase checkpoint. It does not yet implement the
conserved phase field, chemical potential, surface tension, or multiphase
coupling required for the final Phase 1 solver.

## Browser verification

On 2026-08-20, Playwright with Chrome 151 ran this workload on an NVIDIA
Ampere adapter at a 1040 × 1400 presentation surface. A 20-second smoke run
submitted 60.0 simulation steps/s and 180 dispatches/s, with 56.0 display FPS
in the final sample. The maximum lattice speed was `3.073e-3` and the GPU
reduction found zero non-finite cells. Timestamp samples varied between 0.07
and 0.13 ms per three-dispatch step. Both diagnostic views remained visible,
and Playwright reported no console errors, page errors, failed requests, or
WebGPU validation errors. These are checkpoint measurements, not yet the
sustained Normal-tier Phase 1 benchmark.

The same headless Chrome configuration ran the uniform-rest case for five
seconds. It reported exactly zero maximum speed and total momentum, temperature
range `0.5000 … 0.5000`, average density `1.000000`, zero non-finite cells, and
an overall `Pass` result at 59.9 simulation steps/s.

The periodic thermal-diffusion case also ran for five seconds at 60.0
simulation steps/s. After approximately 300 steps, its relative amplitude
error against analytic decay was `1.95e-5`; maximum speed and total momentum
remained zero, average density remained `1.000000`, and the non-finite count
remained zero. The case reported `Pass`.

The controlled-buoyancy case ran for five seconds at 59.9 simulation steps/s.
It reported maximum speed `3.258e-3`, zero transverse momentum, and vertical
total momentum `-4.27e2`. Relative errors were `7.00e-5` for speed and
`7.41e-5` for total momentum. Temperature remained exactly `0.75`, average
density remained `1.000000`, no non-finite cells occurred, and the case
reported `Pass`.

The wall-bounceback case submitted one isolated streaming step. The reflected
and baseline populations matched their expected values with maximum absolute
error `1.26e-9`; temperature remained exactly `0.5`, no non-finite cells
occurred, and the case reported `Pass`.

## Stability time series

The Playwright smoke path samples the Phase 1 DOM diagnostics at a configurable
interval and writes `test-results/playwright/phase1-stability.json`. Schema
version 1 records the URL and scenario, browser channel, adapter, canvas size,
requested duration and interval, and numeric samples for display FPS,
simulation steps/s, dispatches/s, GPU step time, maximum speed, non-finite cell
count, temperature range, average density, total momentum, and validation
status. The smoke run fails if any recorded sample has a nonzero or unavailable
non-finite count. Generated reports remain ignored by Git.

`LIQUID_MOTION_SETTLE_MS=1800000` and `LIQUID_MOTION_SAMPLE_MS=1000` provide the
reproducible 30-minute path required for final Phase 1 acceptance. A shorter
run is used during ordinary development; the full run must still be performed
and reviewed before Phase 1 is claimed complete.

The initial time-series verification ran the thermal-convection case for 20
seconds with a one-second interval and produced 20 schema-version-1 samples.
Within the recorded interval, display rate was 59.9–60.0 FPS, simulation rate
was 59.9–61.9 steps/s, maximum speed grew from `9.399e-4` to `3.364e-3`, average
density stayed within `0.999993–1.000013`, temperature stayed within
`0.0–1.0`, and every sample reported zero non-finite cells. This verifies the
reporting path, not the pending 30-minute acceptance run.

## Scenario and reset controls

The Phase 1 diagnostics panel exposes the interactive thermal-convection case
and all four validation cases in one selector. Selection updates the versioned
case name in the URL query and reloads the page, so a new GPU device lifecycle,
buffers, initial fields, counters, and fixed-step clock are created atomically.
The Reset button reloads the current URL and therefore restores the selected
case without changing it. No physical or numerical state is retained across a
case change or reset.

Headless Playwright clicked Reset on thermal convection, waited for diagnostics
to resume, selected Uniform rest through the DOM control, waited for the second
GPU initialization, and observed the selected value `uniform-rest` and a
validation `Pass`. No console, page, request, or WebGPU validation errors were
reported.
