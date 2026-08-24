# Liquid Motion Sandbox

Liquid Motion Sandbox is a browser-side WebGPU experiment for a playable 2D
thermal multiphase-fluid simulation.

**[Open the live demo](https://piyohogeo.github.io/liquid-motion-sandbox/)**

The current application is a playable real-time two-phase solver built with
TypeScript, WGSL, and raw WebGPU. Motion emerges from coupled thermal transport,
buoyancy, hydrodynamics, surface tension, and a conservative phase field. The
simulation, recipe sharing, screenshots, and video capture all run locally in
the browser.

A current desktop browser with WebGPU support is required. Unsupported browsers
show an explicit compatibility message.

## Run locally

```sh
npm install
npm run dev
```

Open the displayed local URL in a current desktop browser with WebGPU enabled.
The diagnostics panel distinguishes submitted fixed-timestep work from measured
GPU capacity. It reports display FPS, submitted probe steps and dispatches,
adapter information, and GPU step time/capacity when timestamp queries are
available. Download the JSON benchmark report after the probe has collected
samples.

With the dev server running, the headless Playwright smoke check uses the
installed stable Chrome channel by default:

```sh
npm run smoke:browser
```

Set `PLAYWRIGHT_CHANNEL` or `PLAYWRIGHT_EXECUTABLE_PATH` when a different local
browser setup is required. Set `PLAYWRIGHT_HEADLESS=false` for an interactive,
visible browser run.
Screenshots and downloaded benchmark reports are written below `test-results/`
and are not committed.

Phase 1 smoke runs also write a versioned time series to
`test-results/playwright/phase1-stability.json`. Configure its duration and
sampling interval in milliseconds with `LIQUID_MOTION_SETTLE_MS` and
`LIQUID_MOTION_SAMPLE_MS`. For example, a 30-minute PowerShell run is:

```powershell
$env:LIQUID_MOTION_URL='http://127.0.0.1:5173/?solver=phase1'
$env:LIQUID_MOTION_SETTLE_MS='1800000'
$env:LIQUID_MOTION_SAMPLE_MS='1000'
npm run smoke:browser
```

## Verify

```sh
npm run format:check
npm run typecheck
npm test
npm run build
```

Phase 0 is complete only after the visible probe and measurements have been
recorded on the target RTX 3080 Ti/3090-class hardware. The first completed
measurement is summarized in `docs/phase0-results.md`.

Browser-independent reference checks for the next phase cover D2Q9 equilibrium
mass/momentum recovery and the analytic decay of a periodic thermal-diffusion
mode. These references do not select the production collision or thermal
transport scheme; they provide comparison targets for the future WGSL solver.

An explicit two-dimensional diffusion candidate is also exercised against that
analytic mode. It uses periodic boundaries only for the validation case,
preserves the mean temperature, rejects non-finite fields, and enforces the
forward-Euler stability condition `rx + ry <= 0.5`. Selection versus thermal
LBM remains pending representative GPU measurements.

The single-phase hydrodynamics work currently includes a CPU D2Q9 BGK
candidate in lattice units with periodic validation boundaries. Tests cover a
uniform rest state, collision and streaming conservation, non-finite input,
and low-Mach shear-wave decay. BGK remains a comparison candidate rather than
the selected production collision model; TRT/MRT, wall treatment, forcing, and
GPU layout still require focused probes.

A two-relaxation-time (TRT) comparison candidate now exercises the same
conservation and shear-wave cases. Its even mode determines viscosity, while
the odd relaxation time is derived from an explicit, configurable magic
parameter (currently `3/16` for the candidate). Neither BGK nor TRT is selected
for production until wall behavior and GPU cost are measured.

The CPU diagnostic contract reports total mass and momentum, density extrema,
maximum lattice speed and Mach number, non-finite distributions, and
non-positive-density cells. If any distribution is non-finite, global totals
are returned as unavailable instead of presenting a partial reduction as a
valid measurement. A later GPU reduction must preserve this behavior.

A link bounce-back streaming candidate handles the rectangular outer boundary
and an internal solid mask. The validation contract keeps solid-cell
distributions at zero, reflects populations on fluid-solid links, preserves a
uniform rest state, and conserves total fluid population. Channel-flow and
wall-location accuracy tests remain necessary before selecting this treatment.

A BGK Guo-forcing candidate provides the reference force discretization for a
future buoyancy pass. In a periodic validation domain it reduces to unforced
BGK for a zero force field, preserves mass, and changes total momentum by the
applied lattice impulse. Temperature-dependent density and wall-bounded flow
are not coupled yet, so this remains a candidate rather than a production force
scheme.

The Phase 1 single-phase thermal-buoyancy candidate uses a linear
density-temperature relation and applies only the density difference from a
reference state through the candidate Guo force. Reference-temperature fluid
has zero effective buoyancy; hotter and colder cells accelerate in opposite
directions under gravity. This is a Boussinesq-style validation model, not the
independent two-phase density curves planned for later phases.

The wall and force candidates are integrated in a Poiseuille channel case with
periodic flow direction and link bounce-back across the channel. The analytic
profile places each wall half a lattice spacing beyond the outer fluid-cell
center. This periodic axis exists only in the validation case; the application
domain still defaults to closed rectangular walls.

Temperature transport has a conservative first-order upwind plus explicit
diffusion candidate for periodic validation. It preserves the domain mean and
is checked against simultaneous sinusoidal translation and analytic diffusion
decay. The candidate rejects a step when the summed advective Courant number
and two-dimensional diffusive contribution exceed one. Boundary-specific heat
transfer and GPU cost remain unresolved.
