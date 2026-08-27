# Liquid Motion Sandbox — Design

Status: implementation-ready design draft

Last updated: 2026-08-24

Target: modern desktop browsers with WebGPU

Primary stack: TypeScript, WGSL, Vite

## 1. Product definition

Liquid Motion Sandbox is a real-time two-dimensional thermal multiphase-fluid toy inspired by classic liquid-motion lamps. It runs in a rectangular planar world rather than attempting to be a literal cross-section of a three-dimensional lamp.

The motion must emerge from coupled heat transport, density variation, buoyancy, viscosity, interfacial tension, and two-phase flow. Scripted metaballs may not be used as the source of the motion.

The application is intended to be both:

- a playful system in which users search for interesting parameter combinations; and
- an inspectable numerical simulation with diagnostics that distinguish physical behavior from numerical artifacts.

The complete initial recipe is shareable in a self-contained URL. The application remains a static site and performs simulation, rendering, capture, and recipe encoding locally.

## 2. Product principles

1. Show a playable result early. A phase is not complete merely because abstractions, tests, or diagnostic infrastructure exist.
2. Measure actual display FPS and physical steps per second on the target GPU.
3. Keep physical parameters, numerical parameters, and visual parameters visibly separate.
4. Never hide behavior-shaping forces inside “physics” mode.
5. Treat the 2D rectangular domain as the product, not as a disposable prototype for 3D.
6. Shared URLs reproduce a recipe and initial state, not necessarily the exact future trajectory on every GPU.

## 3. Scope

### 3.1 Initial goals

- Real-time WebGPU simulation in a rectangular 2D domain.
- Organic rising, sinking, merging, stretching, necking, and breakup.
- Bottom heating, top/side cooling, thermal advection, and diffusion.
- Independent density–temperature and viscosity–temperature behavior for both phases.
- User-adjustable physical, numerical, and visual parameters.
- Direct heating/cooling, stirring, reset, pause, step, and gravity controls.
- Versioned URL recipe sharing with deterministic procedural initialization.
- PNG screenshots and short real-time video recording in the browser.
- Static deployment, including GitHub Pages.

### 3.2 Initial non-goals

- Exact reproduction of any commercial lamp or proprietary fluid formula.
- Three-dimensional or axisymmetric simulation.
- Full radiative-transfer or wavelength-dependent optical heating.
- Detailed bulb, coil, glass, and metal geometry.
- Full solidification, latent heat, or an enthalpy–porosity model.
- Bit-identical long-term evolution across browsers and GPU vendors.
- Full live-grid snapshots embedded in URLs.
- Accounts, server-side simulation, multiplayer, or a cloud preset database.
- Deterministic offline video rendering.

### 3.3 Naming

The product name is **Liquid Motion Sandbox**. Use “liquid-motion lamp” as the generic object description. “Lava lamp” may appear descriptively in explanatory copy such as “inspired by classic lava lamps,” but must not be presented as the application brand or imply affiliation with a lamp manufacturer.

## 4. Interpretation of the 2D world

This is a planar fluid, not a meridional slice of a cylindrical vessel. Interface curvature, drag, breakup topology, and flow bypass differ from 3D. Consequently, visually successful 2D parameters must not be presented as predictions for a real lamp.

The planar model is intentional because it provides:

- direct visibility of the complete state;
- higher practical resolution in a browser;
- immediate interaction with heat, momentum, and gravity;
- fast parameter exploration;
- compact procedural recipes; and
- clear diagnostic overlays.

## 5. Simulation model

### 5.1 State fields

Each grid cell stores or derives:

- `phi`: phase/order parameter, with 0 for carrier liquid and 1 for wax-like liquid;
- `temperature`;
- two-dimensional velocity;
- density derived from phase and temperature;
- viscosity derived from phase and temperature;
- solid/wall classification;
- heater/cooler strength where applicable; and
- mesoscopic LBM distributions.

Use ping-pong GPU resources for fields updated from a previous state. Keep full simulation fields GPU-resident and read back only compact diagnostics.

### 5.2 Initial numerical formulation

- Hydrodynamics: D2Q9 lattice Boltzmann method.
- Interface: conservative Allen–Cahn phase-field equation.
- Temperature: advection–diffusion, implemented with either compact thermal LBM or a finite-difference/finite-volume compute pass after benchmarking.
- Capillarity: a phase-field-consistent continuum force.
- Buoyancy: body force from phase- and temperature-dependent density.
- Walls: no-slip hydrodynamic boundary with configurable thermal boundary.

Conservative Allen–Cahn is the initial direction because it avoids the fourth-order spatial operator of Cahn–Hilliard and should be cheaper and easier to stabilize in WebGPU.

### 5.3 Conceptual step order

1. Apply heater, cooler, and wall heat transfer.
2. Advect and diffuse temperature.
3. Evaluate phase-dependent density and viscosity.
4. Compute phase gradients and capillary force.
5. Compute buoyancy and any explicitly enabled thermocapillary force.
6. Perform D2Q9 collision and streaming.
7. Advect and regularize the conservative Allen–Cahn field.
8. Apply wall, obstacle, wetting, and interaction boundaries.
9. Periodically reduce diagnostics on the GPU.

The selected ordering, forcing scheme, and temporal integration must be recorded because they affect stability and reproducibility.

### 5.4 Density and buoyancy

The phases have independent density curves:

```text
rhoCarrier(T)
rhoWax(T)
```

The wax-like phase can be heavier at low temperature and lighter at high temperature. The density crossover temperature is a first-class UI value because it controls the rise–cool–sink cycle.

Initial curve representation may be either:

- a reference density plus thermal expansion coefficient; or
- a small piecewise-linear curve.

The advanced UI should show the crossing point and warn if no crossing exists inside the simulated temperature range.

### 5.5 Viscosity

Both phases have independent temperature-dependent viscosity. Controls spanning orders of magnitude use logarithmic sliders.

The first release treats both phases as liquids. A later simplified softening mode may raise wax viscosity sharply below a configurable temperature range. Phase change is not required to obtain persistence or inertia: momentum is already part of the fluid state. Phase change should be introduced only if it improves the desired cycle or models sticking/solid pooling that the liquid-only system cannot provide.

### 5.6 Interface

The interface must support:

- coalescence without blob objects;
- necking and breakup;
- bounded phase-mass drift;
- configurable interfacial tension;
- configurable diffuse-interface width in grid cells; and
- optional contact-angle/wetting behavior.

Interface width and Allen–Cahn mobility are numerical controls, not material properties. They must be stored and presented separately from physical surface tension.

The wall free-energy contact-angle boundary uses a periodic global Wax-mass projection (an Experimental / Sandbox numerical stabilization) rather than a per-step local Lagrange correction. The projection measures total phase mass on the GPU, compares it against the reset-time target, and re-distributes the error over the full-domain interface at a fixed simulation-step cadence (`Off`, `8`, or `16`). It is not local conservation, not a momentum-consistent mass flux, and not bottom adhesion; the wall free-energy path remains labelled Experimental until it is validated as a Physical boundary.

### 5.7 Thermal boundaries and heating

Initial heating is a bottom heat-flux or temperature boundary with configurable width, horizontal position, and profile. Top and side cooling use fixed-temperature or heat-transfer-coefficient boundaries.

This deliberately replaces detailed bulb radiation, wavelength-dependent absorption, glass conduction, and base geometry with an effective boundary condition. A later physical calibration mode may expose measured heater heat flux and external heat-transfer coefficients. Full optical transport is out of scope unless experiments show that its spatial selectivity materially changes behavior that an effective boundary cannot reproduce.

### 5.8 Default Phase 3 initial condition

The default `?solver=phase3` state is a horizontally uniform, bottom-connected
wax-like layer with carrier liquid above it. Wax amount is specified as a
fraction of domain height, never as a droplet radius. With normalized vertical
coordinate `y` increasing from the top, layer height `h`, interface center
`yc = 1 - h`, and normalized diffuse width `w`, initialization uses

```text
phi(y) = 0.5 * [1 + tanh(2 * (y - yc) / w)].
```

The same value is assigned to every cell in a row. Therefore the initial
`phi = 0.5` contour is horizontal, the wax-like phase touches the whole bottom
edge, and the carrier phase occupies the upper domain. The default contains no
droplet, protrusion, neck, gap, geometric noise, or random phase perturbation.
Any retained blob setup must have an explicit diagnostic case name and must
never be an implicit fallback for Phase 3.

The default is `h = 0.16`, `T = 0.55`, and
`w = 6 / 512 = 0.01171875`. Because `h` and `w` are domain fractions, Low uses
a 6-cell interface and Normal uses a 12-cell interface while preserving the
same normalized geometry. These values, including finite and bounded checks,
are validated before the WebGPU adapter/device and field buffers are requested.

#### 5.8.1 Seeded thermal asymmetry

The integer seed may optionally initialize a small, smooth temperature
asymmetry. It must never perturb the Wax geometry: `phi` remains exactly
row-uniform according to the planar formula above, velocity and net momentum
start at zero, and the D2Q9 populations start at rest equilibrium. Wax amount,
interface position and width, heater geometry, boundary values, and physical
coefficients are unchanged. The canonical Phase 3 initial condition and all
schema-version-1 recipes keep this feature `Off`.

For cell-center normalized coordinates `x,y in (0,1)`, the
`Seeded thermal` mode uses

```text
T(x,y) = T0 + A E(x,y) Nseed(x,y)
E(x,y) = 16 x(1-x) y(1-y)
Nseed(x,y) = 0.5 [Pseed(x,y) - Pseed(1-x,y)].
```

The envelope is zero at every wall and at most one in the interior. The
antisymmetric construction adds no net heat for paired cell centers, apart
from floating-point rounding, while providing a deterministic left/right
symmetry-breaking perturbation. It is an initial condition only and applies no
ongoing noise or force.

`Pseed` is resolution-independent smooth noise sampled from a fixed `8 x 16`
control lattice in normalized domain coordinates. Generate that lattice on the
CPU in row-major order with the specified unsigned 32-bit SplitMix32 generator,
map samples to `[-1,1)`, and evaluate it with bilinear interpolation. Do not use
`Math.random`, per-cell white noise, shader/vendor-dependent random functions,
or a resolution-dependent random sequence. Low and Very Low therefore sample
the same normalized pattern rather than unrelated grids.

The initial candidate amplitude is `A = 0.00025`. Validation probes compare
`Off`, `0.00025`, `0.0005`, `0.001`, `0.002`, and `0.004`. Encoding and runtime
validation require a finite non-negative amplitude and require both `T0 - A`
and `T0 + A` to remain inside the supported temperature range. Seeded thermal
initialization is the provisional no-URL Product default at amplitude
`0.00025`, but it remains non-canonical until human multi-seed comparison
shows useful symmetry breaking without materially increasing fragmentation,
stopping modes, or numerical failures.

For the provisional regression baseline, a `Seeded thermal` run is
non-canonical: the canonical configuration requires this mode to be `Off`, so a
seeded run is non-comparable against an `Off` baseline (see Section 7.5).

The provisional Phase 3 Sandbox recipe uses heater center `0.50`, heater width
`0.70`, heater temperature `1.00`, fixed heater/cooling response, side
temperature `0.40`, carrier/Wax thermal diffusivity `0.020/0.100`, buoyancy
`1.50e-3`, surface tension `2.00e-2`, carrier/Wax relaxation time `1.00/1.50`,
and bottom contact angle `15 degrees`. These are exploration defaults rather
than a calibrated Physical recipe or a Phase 3 completion claim.

Default Physical and Sandbox motion must emerge from the disclosed thermal,
density, momentum, capillary, and phase-field equations. Scripted motion,
hidden upward forces, timed splitting or phase cutting, shape-producing clamps,
periodically switched or wax-following heaters, and pre-shaped detachments are
not allowed. Any future assisted term must be named, independently switchable,
shown with its equation in the UI, and serialized separately; it is not part of
the default exploration path.

### 5.9 Bottom Wax wetting boundary

Phase 3 exposes named bottom-only contact-angle boundary models. The provisional
product default is **Mass projection + bottom Wax — Assisted**
(`legacy-projection-bottom-film`) at a 16-step Wax mass projection cadence.
**Legacy wetting — Playable compatibility** remains available as a compatibility
path. Legacy restores the
previously observed floor-contact behavior and four-pass baseline while the
replacement model is investigated. Legacy uses the geometric ghost gradient

```text
g_n = -cot(theta) abs(g_t)
```

and the historical wall-face flux evaluation. That flux may have supplied part
of the apparent adhesion unintentionally. Legacy is not a verified impermeable
or mass-conserving wall and its measured long-run mass drift remains a known
limitation; it must not be labelled Physical or mass-conserving.

**Wall free energy — Experimental, mass-compensated** retains the newer
boundary implementation for comparison and development. The angle is measured
through the Wax-like `phi = 1` phase:
`90 degrees` is neutral, lower angles are Wax-wetting, and higher angles are
Wax-non-wetting. Grid `y` increases downward, the bottom outward wall normal is
`n_wall = (0, +1)`, and the phase normal points from carrier toward Wax.

For diffuse-interface width `W`, the cubic wall energy and ghost normal
derivative are

```text
f_w(phi) = C * (phi^2 / 2 - phi^3 / 3)
C = -4 cos(theta) / W
g_n = d(phi)/d(n_wall) = d(f_w)/d(phi) = C phi (1 - phi).
```

The corresponding linear ghost extension is used by both the centered
interface normal in conservative Allen-Cahn and the curvature/capillary force.
The wall polynomial is evaluated with `phi` projected to `[0, 1]` without
clamping or rewriting the phase field, so pure-phase wall energy remains
stationary under small numerical overshoot. At `theta = 90 degrees`, `C` is
stored as exact zero and the sampler reproduces the clamped neutral ghost.

Neutral mode 1 is the verified no-flux wall. The four selectable Phase 3
models share the contact-angle measurement convention and differ only in the
bottom ghost and the mass correction they apply:

- **Legacy compatibility** (`legacy`) uses the geometric ghost
  `g_n = -cot(theta) abs(g_t)` and the historical complete wall-face flux. It
  applies no mass correction and keeps the four-pass baseline. It is a playable
  compatibility path, not a verified impermeable or mass-conserving wall.
- **Wall free energy — Experimental** (`wall-free-energy`) uses the cubic
  wall-energy ghost above, makes top and side faces impermeable, and zeroes
  bottom normal advection. Its mass correction is the periodic global Wax mass
  projection (not a per-step Lagrange term).
- **Legacy + mass projection — Experimental** (`legacy-projection`) keeps the
  legacy ghost and adds the same periodic global Wax mass projection.
- **Mass projection + bottom Wax — Assisted**
  (`legacy-projection-bottom-film`) keeps the legacy ghost, adds the periodic
  global Wax mass projection, and enforces a pinned Wax core across the full
  bottom width with a tanh minimum film above it. The pinned core cell count
  and the film transition width are explicit solver parameters passed to the
  GPU: the canonical Low tier uses a two-cell core with a six-cell transition,
  and the Very Low experimental tier uses a one-cell core with a three-cell
  (Low-like) or five-cell (Stable) transition. The projection
  refills the bottom film deficit first and transfers the remaining mass error
  across the interface with sign-split weights.

The periodic Wax mass projection measures the total phase mass on the GPU,
compares it against the reset-time target, and redistributes the error over the
full-domain interface at a fixed simulation-step cadence (`Off`, `8`, or `16`;
default `16`). The bottom-film path additionally measures the bottom deficit
and sign-split interface weights in the same reduction. The correction weight
is `q(phi) = max(0, 4 phi (1 - phi))`. The projection is a numerical
stabilization, not local conservation, not a momentum-consistent mass flux,
and not bottom adhesion; the pinned bottom core constrains phase composition
only, never velocity or temperature. GPU fixed-point reductions use scale
`2^24` for signed increments and `2^12` for nonnegative weights. The projection
adds a partial reduction, a hierarchical reduce chain, and a correction
dispatch only on projection steps; no full-field CPU readback is introduced.
Thermal boundaries and hydrodynamic no-slip/bounce-back are independent and
unchanged.

The wall free-energy and bottom-film paths are the two-phase contact-angle and
volume-distribution Lagrange portion of the cited second-order phase-field
formulation. Neither path solves that work's auxiliary consistent mass-flux
equation or feeds such a flux into the D2Q9 momentum transport. Therefore both
are mass-compensated phase boundaries for the current small density contrast,
not a claim of the paper's full large-density-ratio consistency or an
energy-stability proof.

The exposed Phase 3 wall setting is bounded to `5..165 degrees` in 5-degree
UI increments. The provisional Sandbox default is `15 degrees`, selected for
the current exploration recipe. Reattachment and subsequent natural detachment
at this angle remain unverified, so it is not yet an accepted Physical default.
Neither model overwrites `phi`, applies an adhesion/body force, or tracks Wax
position. Changing models preserves the current simulation state. Reset state
only preserves the selection; Reset parameters & state restores the provisional
default. Recipe version 8 serializes `bottomWettingModel`,
`waxMassProjectionInterval`, and `temperatureTransportScheme`. Versions 2 and 3
migrate to Legacy so existing playable recipes do not silently acquire the
Assisted or experimental boundary; version 1, which predates the boundary
schema, follows the current provisional default.

## 6. Modes

### Physical

- No hidden blob forces or scripted split/merge behavior.
- Fixed simulation timestep.
- Only documented model terms affect motion.
- Slider ranges may be constrained for numerical validity.

### Sandbox

- Same governing equations with wider, potentially nonphysical ranges.
- Default exploration and sharing mode.

### Assisted

- Optional disclosed stabilizers or weak behavioral assistance.
- Every assistance term is independently switchable and serialized.
- UI states the equation or force being changed.
- The Assisted `Mass projection + bottom Wax` path maintains a two-cell pinned
  Wax core across the full bottom width and conserves total Wax mass by
  non-locally transferring Wax between the bottom film and the remaining
  interface at a fixed simulation-step cadence. It is a numerical stabilization
  (a bottom minimum-film constraint), not local conservation, not a
  momentum-consistent mass flux, not a contact-angle boundary, and not bottom
  adhesion. It is the provisional product default (16-step cadence) and remains
  independently switchable and serialized.

### Visual

- Changes rendering only.
- Never modifies simulation state.

## 7. User interface

### 7.1 Basic behavior controls

- Heat
- Cooling
- Buoyancy
- Wax amount
- Wax viscosity
- Carrier viscosity
- Surface tension
- Thermal diffusion
- Interface mobility
- Gravity direction and strength
- Time scale
- Heater width and position

Every control has reset-to-default. Logarithmic quantities use logarithmic sliders. Tooltips explain whether a control is physical, numerical, assisted, or visual.

### 7.2 Advanced controls

- Density–temperature curves for both phases
- Viscosity–temperature curves for both phases
- Thermal conductivity and heat capacity
- Interfacial tension and optional temperature coefficient
- Phase-field interface width
- Allen–Cahn mobility
- Wall contact angle
- Boundary types and coefficients
- Grid resolution
- Fixed timestep
- Substeps per display frame
- LBM collision and stability settings

### 7.3 Direct tools

Initial tools:

- Add/remove wax-like phase
- Heat/cool locally
- Push/stir with a pointer gesture
- Pause and single-step
- Reset simulation fields to the current recipe's initial state while preserving
  all current parameters, time scale, and pause state
- Reset parameters and state by reloading the current recipe/URL defaults
- Apply seed and reset
- Reroll seed and reset
- Tilt or temporarily reverse gravity

Later tools may add obstacles, wetting regions, multiple sources, and shake impulses. Arbitrary painted fields are not part of a compact shared recipe unless represented procedurally.

The initial-condition controls expose `Initial asymmetry` as `Off` or `Seeded
thermal`, an unsigned 32-bit `Seed`, the perturbation
`Amplitude`, `Apply seed and reset`, and `Reroll seed and reset`. Editing seed or
amplitude changes pending UI state only; it must not mutate a running field.
The Seed input accepts only a plain decimal integer in `0..4294967295`; any
other value (signs, fractions, text, or out-of-range numbers) shows a
validation error and is rejected without committing a new seed or resetting the
simulation — it is never wrapped or hashed to a different value. `Reroll seed`
draws uniformly from the full uint32 range via `crypto.getRandomValues`, not
from a reduced range. Both apply actions perform a complete deterministic state
reset. When the mode is `Off`, the UI explicitly states that changing the seed
has no effect on the initial field.

### 7.4 Diagnostics

Overlays:

- Phase field
- Temperature
- Velocity magnitude and vectors/streamlines
- Density difference/buoyancy
- Vorticity
- Interface curvature or capillary-force magnitude
- Solid and heater masks

Runtime metrics:

- Display FPS
- Physical steps per second
- Selected time scale and target physical steps per second
- Whether the requested physical-step rate is being sustained
- GPU time per step where timestamp queries exist
- Maximum lattice velocity/Mach indicator
- Temperature extrema
- Total phase mass and relative drift
- Thermal-energy proxy
- NaN/instability state
- Relevant dimensionless indicators where well-defined

Warnings must appear before the simulation silently leaves the documented numerical regime.

### 7.4a Phase 4 operational diagnostics

Phase 4 separates diagnostics by execution purpose rather than merely hiding
diagnostic DOM rows. Solver construction receives one explicit diagnostics
profile:

- **Product** is the normal no-URL and shared-recipe experience. It keeps only
  operational status, performance pacing, and hard-failure protection.
- **Validation** is an explicit debug/validation experience. It retains the
  Phase 3 regression measurements, shape/event analysis, and downloadable
  diagnostic reports.

The diagnostics profile is ephemeral execution/UI state. It is not serialized
in a recipe, and loading the same recipe under Product or Validation must not
change the fixed timestep, resolved parameters, physical passes, initial
fields, or resulting simulation state. A shared recipe never enables
Validation implicitly.

The Product profile keeps GPU/device-loss and WebGPU-error reporting,
periodic GPU non-finite detection with automatic pause, display FPS, submitted
physical steps/s, requested-rate shortfall, and the recording state. The
public status surface is reduced to the following user-facing states, in
priority order:

1. numerical or GPU error;
2. paused;
3. recording;
4. performance limited; and
5. running.

The Product simulation viewport is visually quiet during ordinary operation.
It does not continuously overlay the application title/stage label (for
example, `Emergent thermal liquid motion`) or a normal running-status sentence
on top of the liquid. Paused and recording states are communicated by their
corresponding controls and indicators in the parameter panel rather than by
viewport copy. A sustained requested-rate shortfall may appear as a compact,
non-blocking viewport notice for a few seconds, after which the durable warning
remains only in the Product performance/status panel so the user can lower Time
scale. Numerical instability, runtime device loss, WebGPU failure, unsupported
startup, and any other condition that requires user action remain clearly and
persistently visible over the viewport until recovery or reload. The
Validation profile retains the stage label and continuous diagnostic/status
copy. Hiding ordinary Product viewport copy must not remove accessible live
status announcements, suppress the panel status, or alter the simulation,
capture, recipe, or diagnostics profile. Screenshots and recordings continue
to capture the simulation canvas rather than DOM status overlays.

When non-finite detection auto-pauses the simulation in Product, the session
enters a latched **fatal instability** state. Resume and single-step are
refused: the Pause button is disabled and reads "Reset required", single-step
is disabled, and the same guards reject direct handler invocations. The latch
is cleared only by a successful `Reset state only` or `Reset parameters &
state`, or by another path that actually reinitializes the simulation
(quality-tier change, solver recreation, seed reroll); a failed
initialization does not clear it. Validation deliberately keeps the
investigation flow: resume remains allowed and non-finite detection is
re-armed on resume so the next non-finite sample auto-pauses and reports
again. This Product/Validation difference is enforced by the pure
`evaluateSimulationControls` / `nextInstabilityLatch` decisions in
`src/simulation/phase-field/simulation-controls.ts`, not by incidental DOM
state.

`Pass`, `Provisional`, regression-envelope details, phase/temperature ranges,
mass-projection statistics, and other qualification language belong to the
Validation surface rather than the ordinary product status. Product may keep
low-frequency internal scalar samples needed for hard-failure detection, but
must not present them as physical validation.

The Product profile does not allocate, dispatch, copy, map, or CPU-analyze
diagnostic-only row/image data for neck width, maximum interface height,
separation rows, detached/coherent Wax mass, apex/descent/reconnection/cycle
events, or the Phase 3 regression recorder. Observation-only Thermal CFL
diagnostics are also disabled in Product; configured temperature substeps and
the selected transport scheme remain unchanged. Hiding controls or DOM rows
alone is not an implementation of this requirement.

Simulation-required reductions remain independent of the diagnostics profile.
In particular, Wax mass projection, Assisted bottom-film refill/correction,
temperature substeps, and all physical field updates continue to run in
Product. Their optional reporting/readback may be disabled, but their GPU work
must never be removed merely because the Validation profile is inactive.

Detailed Phase 3 diagnostics remain available through the explicit Validation
profile and may be isolated in validation-only modules or loaded on demand.
Before deleting a detailed diagnostic permanently, first remove it from the
Product allocation/dispatch/readback path and confirm that the retained
validation path still protects the canonical Phase 3 baseline. Product-profile
tests verify that diagnostic-only row buffers, readbacks, CPU shape analysis,
and regression-recorder callbacks do not run; paired same-seed/same-step tests
verify that selecting a diagnostics profile does not alter simulation fields.

### 7.5 Provisional regression baseline

Phase 3 also exposes a **provisional regression baseline** flow. A canonical
run (Low 256 × 512, Upwind, f32, retiming `1x`, Time scale `x64`, Assisted
bottom Wax film at 16-step projection, initial perturbation mode `Off`)
downloads a versioned regression report
containing:

- **Provenance**: baseline schema version, creation time, commit hash when
  available, browser, GPU vendor/architecture/adapter, grid, base recipe,
  temperature transport scheme, distribution precision, retiming multiplier,
  time scale, fixed timestep, bottom wetting model, and pass/dispatch count.
- **Numerical diagnostics**: phase mass drift, phase/temperature ranges,
  maximum speed, non-finite counts by field, WebGPU/browser errors, finite
  sample count, GPU step time, GPU capacity, physical steps/s, display FPS,
  and field memory.
- **Mass projection statistics**: target Wax mass, latest and maximum
  pre-projection error, maximum absolute correction per projection,
  cumulative bottom-film refill, cumulative positive/negative interface
  transfer, projection count, last projection step, and average additional
  dispatches per step.
- **Events**: bulge, first substantial upward excursion, neck, apex, descent
  start, complete separation, post-separation rise, fall, reconnection, and
  cycle steps where machine-detectable, plus maximum interface height,
  vertical shift, detached Wax mass, carrier separation state, and the motion
  phase at separation (`rising`, `near-apex`, `descending`, or `unknown`). The
  required event sequence is substantial upward transport of a coherent Wax
  mass, neck formation, and complete separation (three consecutive
  carrier-dominant rows). Separation may occur while rising, near the apex, or
  after descent begins. Post-separation rise and the other later events are
  recorded when machine-detectable and do not fail the envelope when absent.

Checkpoint snapshots are retained at step 10,000, step 50,000, first
substantial upward excursion, first separation, first post-separation rise,
first fall or reconnection, cycle end, and test end.
Three to five normal runs are aggregated into a baseline with per-metric
sample count, minimum, median, maximum, and percentiles. No baseline is
finalized from a single run, and Fail never resets, clamps, or edits the live
simulation. Finalization also records explicit human review of the visible
upward excursion, neck, separation, and separation motion phase; human review
cannot override a hard numerical failure. See Performance acceptance for the
provisional envelope rules.

The canonical comparison requires the initial perturbation mode to be `Off`.
A `Seeded thermal` run therefore never matches the canonical configuration and
is non-comparable against an `Off` baseline: its initial temperature field
differs even when the grid, transport, precision, retiming, and boundary
settings otherwise match. Two `Seeded thermal` runs are comparable only when
both carry a complete provenance — a finite, supported perturbation amplitude
and an unsigned 32-bit seed — and their amplitudes and seeds match. A missing
or invalid amplitude/seed is treated as non-comparable (`seeded perturbation
provenance is incomplete`) and is never defaulted; a mode missing from an old
report still migrates to `Off`. Multi-seed evaluation is a separate, explicit
evaluation type rather than the single-envelope comparison.

The report and baseline schema is version 2. Version 1 payloads decode by
migration: the legacy `riseStep` is copied to `postSeparationRiseStep`, new
event fields default to `null`, the separation motion phase defaults to
`unknown`, the event-detector configuration defaults to the canonical detector,
and human verification defaults to unreviewed. The regression controls expose a
small human-verification form (upward excursion, neck, complete separation,
separation motion phase, fragmentation, Wax loss, and free-form notes) whose
marked-reviewed state is embedded in the downloaded report; an unreviewed
report compares as `Unavailable` for the human section rather than `Pass`.

## 8. Visual rendering

### 8.1 Material colors

The UI exposes independent visual colors for:

- carrier liquid;
- wax-like liquid;
- background;
- optional interface line; and
- optional temperature tint/highlight.

HTML color-picker values are sRGB. Convert them to linear RGB before interpolation and lighting. Visual colors do not affect density, temperature, absorption, or any physical coefficient.

Palette values belong to a visual recipe section so users can share the appearance along with the physics while tools can still compare canonical physical recipes separately.

### 8.2 Symmetric interface band

The visible boundary is derived directly from the continuous phase field. Sample `phi` with linear filtering and render the material transition with a symmetric, three-color piecewise-linear band: carrier color fades to the interface color over the lower half of the band, and the interface color fades to wax over the upper half. `visualEdge` is the **half-width of the transition band centered on `phi = 0.5`**. Do not reduce the numerical interface width merely to obtain a sharper image.

The band is symmetric by construction:

- `phi = 0.5` is exactly `interfaceColor`;
- `phi <= 0.5 - visualEdge` is pure `carrierColor`;
- `phi >= 0.5 + visualEdge` is pure `waxColor`;
- the blend at `phi = 0.5 - d` and `phi = 0.5 + d` is symmetric.

With `visualEdge = 0.5` this reproduces the Phase 3 default piecewise-linear treatment exactly (carrier over `[0, 0.5]` and wax over `[0.5, 1]`). A smaller `visualEdge` narrows the band symmetrically about `phi = 0.5`; it never paints either side flat.

For an optional contour line, render the `phi = 0.5` isoline in the fragment shader. Use screen-space derivatives such as `fwidth(phi)` to anti-alias the line and keep its apparent thickness stable in display pixels. The contour is an independent overlay on top of the material band.

Conceptual fragment logic:

```wgsl
let halfWidth = clamp(visualEdge, 0.02, 0.5);
let lowerEdge = 0.5 - halfWidth;
let upperEdge = 0.5 + halfWidth;

let carrierToInterface = clamp((phi - lowerEdge) / halfWidth, 0.0, 1.0);
let interfaceToWax = clamp((phi - 0.5) / halfWidth, 0.0, 1.0);

let base = select(
    mix(carrierColorLinear, interfaceColorLinear, carrierToInterface),
    mix(interfaceColorLinear, waxColorLinear, interfaceToWax),
    phi >= 0.5
);

let aa = max(fwidth(phi), 1e-6);
let distanceToInterface = abs(phi - 0.5);
let contour = 1.0 - smoothstep(
    aa * contourWidthPx,
    aa * (contourWidthPx + 1.0),
    distanceToInterface
);
let color = mix(base, contourColorLinear, contour * contourOpacity);
```

The exact contour formula must be visually tested under zoom and at multiple grid/display resolutions. A fragment-stage derivative is valid only in uniform control flow.

### 8.3 Shading

Derive a 2D interface normal from the gradient of `phi` for optional pseudo-depth, rim light, interior absorption, and highlights. Bloom/glow is optional. These effects are visual only, and the unshaded phase view remains available for diagnostics.

The Phase 4 product default preserves the Phase 3 presentation: its existing
flat material colors, background, and interface treatment remain unchanged.
Pseudo-depth, rim light, absorption, highlights, and additional glow are
lower-priority optional polish, not prerequisites for the first Phase 4
sharing/capture milestone. Any such effect is opt-in until human visual review
promotes it, and the unshaded diagnostic view remains authoritative.

Do not extract or tessellate a CPU polygon every frame merely to draw the interface. Marching squares is only needed later if vector export or explicit boundary geometry becomes a requirement.

## 9. WebGPU architecture

### 9.1 Technology

- TypeScript with strict checking
- WGSL compute and render shaders
- Vite
- Raw WebGPU for solver and final rendering
- Lightweight DOM UI initially; the solver must not depend on a UI framework

### 9.2 Modules

Suggested boundaries:

```text
src/
  app/           lifecycle, routing, UI wiring
  gpu/           adapter/device setup, resources, timing, device loss
  simulation/    solver orchestration, parameters, stability checks
  shaders/       WGSL modules
  rendering/     phase visualization, palettes, overlays
  recipe/        schema, quantization, migration, URL codec
  capture/       screenshots and MediaRecorder lifecycle
  diagnostics/   reductions, counters, reports
  tests/         browser-independent fixtures where practical
```

Avoid designing a generic engine before the feasibility probe establishes the actual pass and resource requirements.

### 9.3 Execution rules

- Use a fixed simulation timestep independent of display FPS.
- Accumulate wall-clock time and execute a bounded number of substeps.
- Never run an unlimited catch-up loop after tab suspension.
- Batch compute passes into few submissions when practical.
- Keep large fields on the GPU.
- Read back compact reductions, not complete fields per frame.
- Handle WebGPU device loss with a visible recovery/restart path.
- Consider a worker only after measuring a main-thread responsiveness problem.

Phase 3 time scale is a Numerical/Sandbox execution control, defaulting to
`1x`, that changes the wall-clock rate of fixed solver steps without changing
the solver timestep or any recipe physics. The clock applies
`boundedElapsed * timeScale` to its accumulator, derives available fixed steps,
and caps work per presentation frame. Choices are `0.25x`, `0.5x`, `1x`,
`2x`, `4x`, `8x`, `16x`, `32x`, `64x`, `128x`, and `256x`.

Phase 3 uses `maxStepsPerFrame = 256` and `maxFrameDeltaSeconds = 0.1`; other
phases retain their existing catch-up policy. Reaching the cap discards an
unbounded backlog rather than accumulating unlimited work after suspension.
The cap permits the 256x scheduler request at 60 FPS (about 256 steps/frame),
but it does not promise that the GPU can sustain the resulting 15,360 physical
steps/s.
Changing time scale, pausing, or resuming resets accumulated wall time. Pause
runs no automatic steps, while single-step always advances exactly one fixed
solver step regardless of time scale. Rendering and diagnostics continue while
paused.

Display FPS, submitted physical steps/s, target physical steps/s, GPU time per
fixed step, and GPU capacity steps/s are distinct metrics. A sustained-rate
warning requires repeated shortfalls rather than one sample. If the requested
rate cannot be maintained, the application reports the limitation and does not
silently increase timestep, modify coefficients, change quality, or alter the
recipe. The same rule applies during recording.

Phase 4 adds a **responsive startup and submission governor**. Its purpose is
to keep controls usable on an adapter that cannot sustain the selected Time
scale; it is execution pacing, not a physics transform. Startup proceeds in
this order:

1. construct and present the UI and initialized static simulation frame;
2. allow one or two presentation frames before automatic simulation work;
3. begin with a small fixed-step batch and ramp the submitted batch size;
4. stop increasing the batch when the measured per-frame GPU work budget or
   bounded in-flight submission limit would be exceeded; and
5. retain the requested Time scale while visibly reporting the lower achieved
   physical steps/s.

The normal interactive path uses recent measured GPU step time and completion
state to bound compute work per submitted frame batch and permits at most a
small, explicit number of unresolved frame submissions (initial target: one or
two). It never builds an unbounded GPU queue. When the adapter falls behind, the
scheduler submits fewer physical steps and discards stale catch-up debt rather
than delaying input behind accumulated work. Pause, reset, Time scale, and
parameter controls remain serviceable while the requested rate is unmet. The UI
shows requested Time scale/target steps separately from achieved physical
steps/s and marks sustained shortfall without silently changing the selected
Time scale, quality tier, fixed timestep, retiming multiplier, or recipe
parameters. The shortfall message must be actionable: it tells the user the
requested rate is not being sustained, shows the achieved rate or approximate
sustainable multiplier, and suggests lowering Time scale for smoother motion.

The Product governor's default **GPU responsiveness budget is 50 ms per
submitted frame batch**. This is not a 60 FPS target or guarantee. It is a
coarse upper bound intended to prevent the application from becoming
effectively inoperable while still allowing a slow device to visibly run at low
FPS so the user can lower Time scale. Recent timestamp-query measurements (or a
conservative fallback estimate when timestamps are unavailable) determine how
many indivisible fixed steps are predicted to fit. The governor stops adding
steps when the next step would exceed 50 ms; one indivisible step may exceed the
budget, and measurement error must not create catch-up debt or repeated queued
batches. GPU queue depth remains independently bounded, because yielding the
JavaScript event loop without bounding already-submitted GPU work does not
protect browser composition or presentation responsiveness.

The governor keeps at most **two** unresolved frame submissions. On start, the
first **one or two** presentation frames are render-only (the clock is reset
each frame so the startup wait is not converted into catch-up debt), then
automatic simulation begins with a small fixed-step batch and ramps toward the
measured 50 ms fit. While the in-flight bound is reached, the frame creates no
command encoder and no submission at all — neither compute nor a
presentation-only submission — and the fixed-step clock discards the stale
accumulator debt; a requested single step is held and submitted exactly once
after a slot frees. Requested Time scale is never changed, and achieved
physical steps/s is derived only from steps that were actually submitted.

During active pointer/keyboard interaction or scrolling, Product may
temporarily reduce its budget into the **16-25 ms** range when measurements
show that this materially improves control latency; it returns to 50 ms after
interaction settles. Such a temporary pacing change never modifies simulation
time, recipe state, or physics.

Product does not expose the GPU budget as an ordinary user setting: users
adjust Time scale in response to the requested-versus-achieved rate. Validation
may expose ephemeral execution choices of **5, 10, 15, 30, and 50 ms**, plus
**Maximum throughput**. These choices are diagnostic pacing state, are not
serialized in shared recipes, and must report their active value in benchmark
output. Maximum throughput relaxes the per-batch responsiveness budget but
retains a finite in-flight submission bound and visibly warns that UI and
presentation responsiveness can fall. Moving command encoding to a Worker is
not the first-line remedy for GPU saturation: worker orchestration is considered
only when profiling shows material main-thread CPU blocking after the
submission governor is active. A Worker must not be presented as a way to
increase GPU capacity or bypass the in-flight submission bound.

Phase 3 also exposes **Experimental parameter retiming**, an approximate
Numerical/Sandbox transform that is separate from Time scale. Time scale runs
more unchanged fixed steps per wall-clock second; retiming keeps the number of
steps unchanged and derives per-step coefficients from immutable user-facing
base parameters. It does not guarantee `N`-times speed, trajectory similarity,
or event times divided by `N`. Physical mode and the default recipe use `1x`.

For multiplier `N` in `1, 2, 4, 8`, carrier and Wax lattice
viscosities are retimed through `tau' = 0.5 + N * (tau - 0.5)`, both thermal
diffusivities and conservative Allen-Cahn mobility are multiplied by `N`,
buoyancy and surface tension are multiplied by `N^2`, and finite heater and
cooling response times are divided by `N`. A fixed response time of zero stays
zero. Timestep, clock, grid, interface width, material density curves,
temperatures, geometry, initial phase mass, contact angle, Time scale, and
pointer tools are unchanged.

The ordinary parameter controls retain their validated ranges and display the
base values. Derived experimental values are recalculated from that base on
every selection, shown separately, and are never accumulated or silently
clamped to normal stability bounds. Non-finite or float32-unrepresentable
inputs are rejected. Applying a multiplier resets phase, temperature, and
momentum fields before the derived coefficients become active; returning to
`1x` restores the base exactly. Time scale and retiming may be combined, but
the UI warns when both exceed `1x` and never labels their product as an exact
effective speed. Compact GPU non-finite detection automatically pauses a
failed experiment without resetting or clamping it, preserving the multiplier,
base and derived values, failure step, and latest field diagnostics for
inspection. A future shared recipe stores the multiplier and base values, not
derived values as canonical data.

For Phase 3 phase-dependent D2Q9 collision, the authoritative relaxation inputs
are `MaterialUniforms.carrierRelaxationTime` and
`MaterialUniforms.dispersedRelaxationTime`. The similarly named FlowUniforms
slot remains only for shared buffer-layout compatibility and is not read by the
phase-dependent collision shader. GPU uniform buffers and retained instability
reports are populated from the same float32-resolved parameter object, so the
reported experimental values describe the coefficients actually submitted to
the GPU. Validation scenarios retain their established carrier `tau = 0.8`
instead of inheriting Liquid Motion retiming.

At retiming `2x` or greater, compact non-finite diagnostics are scheduled by
simulation-step count at intervals of at most 64 submitted steps (subject to an
already-pending asynchronous readback), rather than by display-frame count.
The normal `1x` path keeps its lower-overhead 30-frame cadence. Diagnostics
separately count non-finite phase, temperature, D2Q9-distribution, and derived-
speed cells and retain the last healthy sample. A range with no finite samples
is represented as unavailable with an explicit finite-sample count, never as
the reduction sentinel extrema.

Phase 3 exposes **Thermal CFL diagnostics** as an observation-only Numerical /
Sandbox setting. The optional prepass reads distributions, phase, temperature,
and uniforms and writes only compact statistics; it never scales velocity or
writes simulation fields. Raw diffusion/advection CFL use the fixed physical
step. Reported effective CFL is raw total CFL divided by the active temperature
substep count. Non-finite inputs are counted and shown as unavailable rather
than encoded as visible sentinel extrema.

Temperature transport may use `N = 1, 2, 4, 8, 16, 32, 64` substeps per fixed
physical step. Auto selects the applied parameter-retiming multiplier; Manual
uses the explicit selection. Each temperature pass uses `dt / N`, recomputes
boundary response coupling with that substep dt, and ping-pongs temperature
buffers. Collision reads the final temperature. LBM collision/streaming and
Allen-Cahn phase update still run exactly once per fixed physical step, and
velocity, distributions, momentum, coefficients, and the fixed physical step
are never changed by this mechanism. Dispatch count is `N + 3`, plus one when
CFL observation is enabled.

Phase 3 also exposes a **Semi-Lagrangian temperature transport** as an
experimental Numerical / Sandbox scheme, selectable alongside the canonical
Upwind pass and never replacing it. Each arrival-cell center backtraces
`x_d = x - u(x) * dt_sub` using the same f32 velocity reconstruction as the
canonical pass, samples the departure temperature by bilinear interpolation
(never nearest-neighbor, never post-clamped), and evaluates diffusion at the
departure point with the same five-point face-diffusivity convention:
`T_new(x) = T^n(x_d) + dt_sub * div(alpha grad(T^n))(x_d)`. Periodic validation
cases wrap the departure point; physical walls clamp it to the valid
cell-center region, and the existing arrival-cell heater, top, and side
boundary response is unchanged. Semi-Lagrangian Auto substeps depend only on
the diffusion CFL, `requiredSubsteps = max(1, ceil(rawDiffusionCfl / target))`,
and never increase for advection CFL alone. The advection CFL becomes an
observational stability indicator while the maximum backtrace distance remains
an accuracy diagnostic. The scheme is non-conservative and numerically
diffusive and is not claimed to be physically equivalent or more accurate; it
targets a single temperature dispatch per fixed step at `2x` retiming and is
labelled Experimental until human perceptual evaluation decides adoption.

Recipe version 8 stores `bottomWettingModel`, `thermalCflDiagnosticsEnabled`,
`thermalCflTarget`, `temperatureSubstepsMode`, `manualTemperatureSubsteps`,
`temperatureTransportScheme`, and `waxMassProjectionInterval`. Versions 1
through 7 migrate the temperature transport scheme to Upwind so existing
playable recipes do not silently acquire the experimental Semi-Lagrangian
path. Version 2 guard-On recipes migrate to observation enabled plus Auto
substeps; the removed local velocity limiter is never restored.

### 9.3a Canonical precision and transport selection

The canonical Phase 3 path is **Upwind temperature transport with f32 D2Q9
storage** and parameter retiming `1x`. Semi-Lagrangian transport and f16
distribution storage remain Experimental and are excluded from the canonical
regression baseline. Time scale `x64` only runs more unchanged fixed-timestep
steps per wall-clock second, so it is a valid test acceleration; regression
comparisons are made on the simulation-step axis, never wall-clock time.

Recorded Semi-Lagrangian evaluation (measurement conditions not recorded):

- Upwind cycle period: about 85 s.
- Semi-Lagrangian cycle period: about 98 s.
- Semi-Lagrangian GPU capacity: about 20% higher.
- Most of the per-cycle gain was offset by the longer cycle period.

Machine, grid, retiming, and time scale for these measurements are not
recorded; the numbers must not be treated as a general performance guarantee.
Upwind is retained as canonical regardless of the Semi-Lagrangian throughput
gain.

### Future mixed-precision storage probe

The canonical solver stores and computes D2Q9 distributions, phase,
temperature, phase compensation, mass-projection reductions, and diagnostics in
f32. An experimental mixed-precision path that stores only the D2Q9
distribution buffers in f16 is implemented as an opt-in Numerical / Sandbox
setting (`?precision=f16`, selectable in the Phase 3 controls), with f32 as the
canonical default. The chosen route uses the WGSL `shader-f16` feature with
`array<f16>` distribution storage; the adapter is feature-detected, and
unsupported devices silently keep the f32 path. Adoption as a default remains
an open technical decision pending the mandatory probes below.

Candidate path:

- D2Q9 distribution storage: f16
- distribution load conversion: f16 → f32
- density, momentum, and velocity reconstruction: f32
- equilibrium distribution computation: f32
- collision arithmetic: f32
- distribution store conversion: f32 → f16
- phase field: stays f32
- temperature: stays f32
- phase compensation: stays f32
- curvature, normal, and surface tension: stay f32
- mass projection and hierarchical reductions: stay f32
- diagnostics and uniforms: stay f32

Rationale: at Normal 512 × 1024 the two D2Q9 distribution buffers account for
`2 buffers × 512 × 1024 × 9 values × 4 bytes ≈ 36 MiB` of the roughly 46 MiB of
primary GPU-resident fields. Storing distributions as f16 would reduce the
distribution portion to about 18 MiB and the primary fields to roughly 28 MiB.
This is a memory-capacity and bandwidth reduction candidate, not a guarantee of
speed. Expected speedups must not be stated before the solver is measured as
bandwidth-bound, and f16 arithmetic or Tensor Core theoretical peaks must not be
presented as effective performance for this stencil solver.

Precision concerns:

- f16 has a quantization step of about 1e-3 near 1.
- LBM velocity is reconstructed from differences of several distributions, so
  quantization error may surface as velocity noise or parasitic currents.
- Collision subtracts nearly equal values, so long-run density and momentum
  drift may appear.
- Apparent viscosity, detachment times, floor contact, reconnection, and blob
  shapes may differ from the f32 path.
- Errors invisible in short tests may accumulate over millions of steps.
- phase, temperature, and mass projection remain f32 in the first candidate
  because f16 would bury small diffusion updates and ~1e-5 mass corrections.

WebGPU requirements:

- WGSL f16 is the optional `shader-f16` feature.
- The adapter/device must be feature-detected for `shader-f16`.
- Unsupported environments keep the canonical f32 path.
- f16 availability alone must not auto-enable the path.
- If f16 materially changes trajectories or results, it must be exposed as an
  Experimental / Numerical setting and recorded in the diagnostic report as a
  precision mode.
- f32 remains the canonical basis for Physical mode and validation.

BF16:

- Current standard WGSL has no bf16 scalar type or WebGPU feature, so bf16 is
  not an implementation candidate.
- Re-evaluate only if WGSL/WebGPU later standardizes and ships it.
- BF16 has lower mantissa precision than f16, so even if it becomes available,
  its LBM distribution difference accuracy must be independently validated.

Mandatory probes before adoption:

Compare canonical f32 against D2Q9-storage-only f16 from the same initial
state, seed, recipe, and fixed dt.

Measure:

- GPU ms per fixed step
- physical simulation steps/s
- display FPS
- GPU field memory
- effective bandwidth or estimated bytes/step
- phase mass drift
- density range
- phase range
- temperature range
- maximum speed
- non-finite count
- WebGPU validation errors
- bottom-film mass transfer
- simulation step of detachment, rise, and reconnection
- floating blob mass and shape change

Test durations:

- short same-step comparison
- 1 million steps
- if possible, 5 million or more steps of durability comparison
- Normal 512 × 1024
- Time scale x1 playability measurement
- Time scale x64 throughput measurement

Adoption conditions:

- measured, meaningful GPU step time or steps/s improvement
- no increase in non-finite values or WebGPU errors
- phase mass, density, temperature, and maximum speed remain within accepted
  ranges
- no critical regression in detachment, floor contact, bottom film, or
  reconnection
- f32 fallback is preserved
- the precision mode remains in the diagnostic report

If numerical tolerances are not yet defined, adoption must not be decided with
f16-favorable thresholds invented for the occasion. Record the measurements and
keep the adoption decision as an open technical decision.

### 9.4 Supported quality tier

Low is the canonical, formal Phase 3 acceptance tier. Very Low is the
provisional default tier for quick visual checks and short performance
evaluation; it is not a substitute for Low as the acceptance target, not a
claim of physical similarity, and not formal mobile support.

| Tier     |        Grid | Status                         |
| -------- | ----------: | ------------------------------ |
| Very Low |   128 × 256 | Provisional default            |
| Low      |   256 × 512 | Supported (primary, canonical) |
| Normal   |  512 × 1024 | Deferred                       |
| High     |  768 × 1536 | Deferred                       |
| Ultra    | 1024 × 2048 | Deferred                       |

The supported acceptance target is the 256 × 512 Low grid, 60 FPS
presentation, and at least 60 physical steps/s on the development adapter.
Very Low is the provisional playability default and is recorded as
supplementary exploration/performance data; it is never a Phase 3 exit
requirement.

### 9.4a Very Low presets

Very Low exposes two presets, selected only when the Very Low tier is active:
**Low-like** (`similarity-probe`) and **Stable** (`playable-preview`).
**Low-like** is the provisional default preset. Neither is presented as a Low
replacement, physical similarity, or formal mobile support. Changing tier or
preset reinitializes all GPU resources and simulation state from the flat
Wax-layer reset; state is never interpolated across resolutions.

The spatial ratio from Low to Very Low is

```text
r = 128 / 256 = 0.5
```

At the same fixed simulation timestep, the first-order similarity mapping
derives the Very Low coefficients from the immutable Low base parameters:

```text
tau'   = 0.5 + r^2 (tau - 0.5)
alpha' = r^2 alpha
M'     = r^2 M
B'     = r B
sigma' = r^3 sigma
```

where `tau` is the carrier/Wax relaxation time, `alpha` the carrier/Wax thermal
diffusivity, `M` the Allen–Cahn mobility, `B` the buoyancy strength, and
`sigma` the surface tension. For the current Low provisional values this gives
approximately: carrier `tau` `1.00 -> 0.625`, Wax `tau` `1.50 -> 0.750`,
carrier diffusivity `0.020 -> 0.005`, Wax diffusivity `0.100 -> 0.025`,
buoyancy `1.50e-3 -> 7.50e-4`, surface tension `2.00e-2 -> 2.50e-3`, and
mobility at one quarter of the Low value. These are always derived from the Low
base and `r`; they are never hardcoded twice and the transformation never
accumulates across preset reselection.

The `sigma' = r^3` scaling is an experimental first candidate for the current
discretization and is not claimed to be physically validated.

Preset geometry (all rounded from a single cell-count rounding rule):

| Preset   | Value              | Interface width | Pinned core | Film transition |
| -------- | ------------------ | --------------: | ----------: | --------------: |
| Low-like | `similarity-probe` |         3 cells |      1 cell |         3 cells |
| Stable   | `playable-preview` |         5 cells |      1 cell |         5 cells |

- **Low-like** keeps Low's normalized interface width, which yields a 3-cell
  interface at 128 × 256, a 1-cell pinned bottom core, and a 3-cell
  minimum-film transition. Mass projection cadence matches canonical Low.
- **Stable** prioritizes coarse-grid stability: it overrides the interface
  width to 5 cells (changing the normalized width, so it deliberately breaks
  similarity with Low), keeps the 1-cell pinned core and the same normalized
  Wax amount and heater geometry, and uses a 5-cell minimum-film transition.

Application order is always: (1) immutable Low base parameters, (2) Very Low
preset derivation, (3) experimental parameter retiming, then (4) the resolved
parameters submitted to the GPU. The UI shows Low base, Very Low derived, and
retimed resolved separately. Retiming is never accumulated onto Very Low
derived values; every selection change recomputes from the immutable Low base.

The Very Low 1-cell pinned bottom core is not equivalent to Low's 2-cell core
and is not hidden in the UI, recipe, or diagnostics. Retiming stability limits
on Very Low are unverified, and no claim is made that a higher retiming
multiplier is safe on Very Low.

### 9.4b Very Low numerical limitations

- A 3-cell diffuse interface may be insufficient for curvature, interface
  normal, breakup, and contact angle.
- The 5-cell Stable interface changes the normalized interface width, so it
  breaks similarity with Low by construction.
- The Very Low 1-cell bottom core is not equivalent to Low's 2-cell core.
- Coarse grids can increase small-blob disappearance and parasitic currents.
- Very Low retiming stability limits are unverified.
- The primary purpose is visual first-pass evaluation and performance
  evaluation, not physical accuracy or Low trajectory matching.

## 10. Recipe sharing

### 10.1 Contract

A recipe contains:

- schema version and feature flags;
- mode;
- integer seed;
- procedural initial-condition preset, perturbation mode, and perturbation
  amplitude;
- physical parameters;
- numerical parameters;
- serializable boundary/heater configuration;
- quality preset where appropriate;
- visual palette/settings; and
- integrity checksum.

It does not contain the full current grid state.

The ordinary **Share** action serializes the complete replayable setup,
including the selected quality tier and preset, Time scale, parameter-retiming
multiplier, explicitly enabled Experimental/Assisted settings, and visual
palette/settings. It stores immutable base parameter values rather than
retiming-derived values. Ephemeral UI state such as diagnostics-panel
visibility, accordion expansion, scroll position, pause state, and recording
state is not part of the recipe.

The UI also provides a separate **Copy setup parameters** action. This copies
the replayable simulation setup — seed, initialization, physical, numerical,
boundary, Assisted, and Experimental settings — while excluding the visual
palette/settings and ephemeral UI state. Thus the normal Share action preserves
both behavior and appearance, while Copy setup parameters supports comparing
the same setup under a different appearance.

Recommended URL:

```text
https://example.github.io/liquid-motion-sandbox/?p=<base64url-payload>
```

Use a versioned packed binary schema followed by Base64URL. Quantize ordinary values to roughly 10–16 bits and wide-range values logarithmically. Use a fixed canonical field order, validate and clamp decoded data, reject malformed recipes atomically, and retain old decoders/migrations.

The payload remains compact enough for messaging channels and QR codes; it does
not depend on any platform shortening links.

### 10.2 Reproducibility

- Procedural noise uses a specified integer PRNG/hash, never implementation-dependent randomness.
- Time begins from a known state.
- Timestep and decoded values are canonical.
- Floating-point, shader-compiler, and GPU differences may accumulate.
- Chaotic split/merge behavior amplifies small differences.

UI wording should say “replay this setup,” not “restore this exact moment.”

### 10.3 Codec wire format

The public Share codec is schema version 2 and is independent of the internal
Phase 3 recipe and the regression report. It is a fixed-field-order bit-packed
blob followed by a 32-bit **CRC32 (IEEE 802.3)** of every preceding byte, then
Base64URL-encoded. A leading `hasVisual` flag selects the full Share payload
(behavior + appearance) versus the setup-only `Copy setup parameters` payload
(no visual section).

Field order and quantization:

- 4-bit schema version, 8-bit feature flags, 2-bit mode, 1-bit `hasVisual`;
- 32-bit unsigned integer seed (`0..4294967295`); 2-bit procedural-init preset;
- 1-bit quality tier, 2-bit Very Low preset;
- 1-bit initial-perturbation mode (`off` or `seeded-thermal`), 3-bit
  initial-perturbation amplitude (an index into the six allowed amplitudes
  `0, 0.00025, 0.0005, 0.001, 0.002, 0.004`; raw indexes `6..7` are rejected);
- 4-bit time-scale index, 2-bit retiming index, 1-bit transport scheme,
  1-bit distribution precision, 2-bit bottom-wetting model, 2-bit projection
  interval, 1-bit thermal-CFL guard, 1-bit substep mode, 3-bit manual substeps,
  8-bit thermal-CFL target;
- physical parameters: heater center/width/temperature, side temperature,
  heater/cooling response times, carrier/Wax thermal diffusivity, carrier/Wax
  relaxation time, wax-layer height fraction, and initial temperature are
  quantized linearly to 10 bits; buoyancy strength is quantized logarithmically
  to 12 bits (`5e-5..5e-3`); surface tension is linear 12 bits (`0..0.02`);
  bottom contact angle is a 6-bit index (`5..165` in 5° steps); only indexes
  `0..32` are valid, and raw indexes `33..63` are rejected on decode rather
  than being returned as a larger angle;
- visual section (Share only): four RGB colors at 8 bits/channel, contour
  opacity/width/visual-edge/temperature-tint at 8 bits each.

Decoding validates every field and the checksum before returning a value.
Unknown schema versions, unknown feature flags, out-of-range enums, truncated
payloads, trailing data, non-zero padding bits, and checksum mismatches are
rejected — never silently remapped to a different setting. Encoding applies the
same invariant validator before any bit packing: it rejects non-finite or
out-of-range numbers (rather than clamping them), non-integer or out-of-range
seeds, unknown enum values, invalid boolean flags, contact angles outside
`5..165` or off the 5° grid, and tier/preset combinations that are inconsistent
(Low must carry no preset; Very Low must carry one). Derived values (retiming,
Very Low similarity) are never stored: the codec stores base values plus the
multiplier/preset and re-derives on load.

Schema version 2 activates seeded thermal initialization by adding
`initialPerturbationMode` (`off` or `seeded-thermal`) and
`initialPerturbationAmplitude` (a 3-bit index into the six allowed amplitudes)
to the setup section; these fields are physical/numerical setup, not visual
settings. Version 2 encoding validates the mode, finite amplitude, supported
amplitude/temperature bounds (`T0 - A` and `T0 + A` must remain inside the
supported temperature range), and unsigned 32-bit seed before packing. Version
1 remains decodable and migrates explicitly to mode `off` and amplitude `0`, so
existing public URLs reproduce their previous planar initial state without
silently acquiring seed-dependent asymmetry. Both full Share and Copy setup
parameters include the version-2 fields, and both are covered by migration
fixtures and malformed-boundary tests.

## 11. Capture and sharing

### 11.1 Screenshot

Download a PNG from the rendered simulation canvas. DOM controls are excluded unless deliberately redrawn into an export canvas.

### 11.2 Real-time video

Video recording is an initial sharing feature:

- `HTMLCanvasElement.captureStream()` obtains a stream from the presentation canvas.
- `MediaRecorder` performs local real-time encoding.
- Offer 30 and 60 FPS.
- Offer 10, 20, 30, 60, and 139 seconds plus manual stop. Manual stop always
  enforces a 300-second absolute safety limit, so recording can never run
  unbounded; the UI labels it "Manual stop (max 300 s)".
- Show a recording indicator and elapsed time.
- After stop, show preview, download, discard, and record-again actions.
- Prefer MP4/H.264 when `MediaRecorder.isTypeSupported()` reports support.
- Fall back to WebM/VP9, then WebM/VP8.
- Match the downloaded extension to the MIME type actually selected.
- Stop media tracks and revoke object URLs during cleanup.

The first release records the current canvas dimensions and buffers short clips in memory. Dedicated square/portrait canvases and long-form File System Access/OPFS streaming are later work.

Recording competes with simulation and rendering. Display measured FPS while recording and suggest 30 FPS or a lower quality tier when the selected rate cannot be sustained. Never change the physical timestep or parameters silently to feed the encoder.

Expected sharing workflow:

1. Open the **Share** menu, then copy the canonical URL, show its QR code, or
   invoke the device's Web Share sheet.
2. Paste, scan, or attach the link as appropriate.
3. Recorded clips are downloaded locally and attached separately by the user.

Automatic media attachment requires platform authentication/integration and is
outside the initial static-site scope.

The unified **Share** menu (`Copy link`, `Show QR code`, `Share…`) always uses
one canonical full-Share URL for the current recipe and visual settings, built
in a single place. The QR code is generated entirely in the browser (no backend
or external QR service) and warns when the URL points at a loopback address
that other devices cannot reach. `Share…` invokes `navigator.share` with a
title, short description, and the canonical URL, and is hidden where the Web
Share API is unavailable. `Copy setup parameters` remains a separate, visual-
free operation and is not part of the Share menu.

## 12. Persistence and security

- Local preferences and favorites may use IndexedDB/local storage.
- Shared URLs remain self-contained.
- All stored formats have versions.
- Parsed URL values are validated and bounded before GPU allocation.
- Untrusted recipes cannot request arbitrary resource sizes or unlimited iteration counts.
- The app requires no backend or secrets.
- Keep the recording canvas origin-clean; cross-origin visual assets require suitable CORS handling.

## 13. Validation

### 13.1 Numerical cases

- Uniform fluid remains static.
- Advection/diffusion convergence.
- Long-run phase-mass conservation.
- Laplace pressure for an isolated 2D droplet.
- Droplet relaxation.
- Two-droplet coalescence.
- Controlled buoyant rise/fall.
- Thermal diffusion against an analytic or trusted solution.
- Thermal-convection reference case where appropriate.
- No-slip and thermal-boundary cases.
- Recipe round trips and migration fixtures.
- Seeded initialization is deterministic: the same seed, amplitude, tier, and
  preset reproduce the same initial temperature field or checksum.
- Distinct representative seeds produce distinct initial temperature fields,
  while `phi`, Wax mass, velocity, momentum, and all boundary values remain
  identical to the unperturbed planar initialization.
- Seeded perturbation has approximately zero net thermal sum, remains finite
  and bounded, is zero at the walls, and has matching normalized structure
  across Low and Very Low sampling.
- The seeded-thermal configuration is validated at the solver boundary (the
  constructor and the atomic `setSeededThermal` setter) with the same rules as
  the recipe codec: an unknown mode, a non-finite/unsupported/out-of-range
  amplitude, or a seed outside unsigned 32-bit range is rejected, and a rejected
  setter call leaves the previous committed configuration unchanged.

### 13.2 Runtime cases

- Parameter sweeps record stability limits.
- GPU-side non-finite detection.
- Background suspension/recovery.
- Device loss/recovery.
- Repeated reset and resolution changes without resource leaks.
- Display FPS and physical steps/s measured separately.
- Repeated recording lifecycle without leaked tracks or object URLs.
- MIME selection and filename extension tested in each supported browser.
- Color conversion, palette serialization, and contour appearance tested across zoom and resolution.
- Slow-adapter startup with the Phase 4 default: the initialized frame and UI
  become visible before automatic ramp-up, controls remain responsive under a
  sustained Time-scale shortfall, achieved rate is reported separately, and
  GPU submissions do not accumulate without bound.
- Product governor behavior at the 50 ms budget: batch size ramps from a small
  start, predicted work stops at the budget, one indivisible over-budget step
  does not create catch-up debt, and the user can lower Time scale while the
  workload is performance-limited.
- Validation governor options (5/10/15/30/50 ms and Maximum throughput): each
  option changes execution pacing only, reports its active value, remains out
  of shared recipes, and retains the finite in-flight submission bound.
- Seeded initialization is reviewed across multiple fixed seeds
  and amplitudes for symmetry breaking, fragmentation, stopping modes, mass
  drift, non-finite detection, and sustained default-recipe behavior. Reports
  record seed, perturbation mode, and amplitude; human perceptual comparison is
  required before promotion to a Product default.

### 13.3 Browser/GPU matrix

Before claiming support, test at least:

- Windows Edge/Chrome on RTX 3080 Ti or RTX 3090;
- Windows Firefox on the same GPU;
- one AMD GPU;
- one Intel integrated GPU; and
- a supported Android or Apple device before claiming mobile support.

## 14. Performance acceptance

Every performance report records:

- grid dimensions and cell count;
- GPU and power limit;
- browser/version;
- display FPS and physical steps/s;
- mean and percentile GPU step times where possible;
- pass/substep count;
- approximate GPU memory;
- active overlays and capture state;
- active governor mode/budget, submitted batch size, and in-flight bound; and
- recording codec, requested FPS, and observed FPS when recording.

Initial Low-tier target:

- 256 × 512 grid;
- stable operation throughout a qualifying observation long enough to record
  substantial upward transport, neck formation, and three-sample complete
  separation;
- 60 FPS presentation in a visible, unthrottled window;
- at least 60 physical steps/s on the development adapter;
- bounded phase-mass drift;
- no NaN or exploding velocities inside documented defaults; and
- real-time 60 FPS recording, or an explicitly reported 30 FPS fallback if browser encoding is the limiting factor.

A standardized 30-minute durability run remains a release-readiness and
long-run numerical-validation target, but is not a Phase 3 exit requirement.
Ongoing manual exploratory use may be reported as qualitative durability
evidence, with its known duration and configuration when available, but must
not be relabelled as a completed standardized 30-minute run or as a general
long-run stability guarantee.

The **Low 256 × 512 grid is the formal Phase 3 acceptance target**. Normal
(512 × 1024) and higher tiers are deferred future work and are recorded only
as supplementary exploration/performance data, never as Phase 3 exit
requirements. The product requirements are not silently extended to make
Normal mandatory.

For both Low and Very Low, display FPS and physical steps/s are reported
separately (they are not interchangeable), and GPU Capacity, GPU step time,
field memory, and dispatch count are recorded. Very Low comparisons are
reproducible short measurements under matched conditions: same GPU, browser,
and display size; diagnostics and overlays matched; capture off; Upwind, f32,
retiming `1x`; the same normalized initial condition and simulation-step
checkpoint; and measurement after warm-up. A 4× cell-count reduction does not
guarantee a 4× speedup; fixed dispatches, reductions, rendering, and CPU
scheduling are also part of the comparison. Only measured values are recorded;
expected speedups are never stated as results.

### 14.1 Provisional regression envelopes versus physical validity

Physical validity and the provisional regression baseline are separate. The
regression envelopes derive from several normal runs of the current playable
implementation and detect regressions and numerical failure; they do not
establish physical accuracy or general solver stability:

> These thresholds are provisional regression envelopes derived from the
> current playable Phase 3 implementation. They detect regressions and
> numerical failure but do not establish physical accuracy or general solver
> stability.

The provisional numerical envelope is `Pass/Warning/Fail/Unavailable` with
unconditional Fail for non-finite cells, WebGPU validation errors, device
loss, zero finite samples, or unrecoverable Wax mass/field divergence. Numeric
thresholds (phase mass drift, phase/temperature ranges, maximum speed) are
stored in the versioned baseline, not scattered through the code. Mass
projection statistics warn at twice the normal-run maximum and fail at four
times, with an absolute floor to avoid comparing against zero. The mandatory
behavior is a substantial pre-separation upward excursion of a coherent Wax
mass, neck formation, and complete separation. The separation step fails when
absent and compares against the baseline median at ±20% (warn) / ±40% (fail).
The upward-excursion envelope is derived from at least three human-reviewed
canonical runs and records displacement in both cells and domain-height
fraction. It must reject a tiny leading fragment or numerical cut as evidence
of bulk upward transport. Until a robust machine metric is available, explicit
human confirmation of the coherent upward excursion and neck is an accepted
part of the provisional review. Separation during ascent, near the apex, or
after descent begins is equally valid; the instantaneous vertical-velocity
sign at separation is not a pass criterion. Post-separation rise is recorded
in reports but is not part of the envelope. Performance is judged separately
per adapter fingerprint: GPU step time warning at +10% and fail at +20%, with
GPU capacity and physical steps/s mirrored; a different GPU is never failed
against another adapter's performance baseline.

Very Low regression baselines are separate fingerprints: a Low canonical
baseline, a Very Low Stable baseline, and a Very Low Low-like baseline are
never compared across each other. The Low Phase 3 formal
baseline is not applied to Very Low. Until at least three normal visual Very
Low runs per preset have been captured and their numeric envelopes
provisionalized, only hard failures — non-finite cells, WebGPU validation
errors, and device loss — are automatic Fail for Very Low.

## 15. Development phases

### Phase 0 — Feasibility and visible probe

- Vite/TypeScript WebGPU application.
- Adapter limits/features report.
- Representative 512 × 1024 ping-pong resources.
- Compute stencil approximating expected memory traffic and pass count.
- Direct full-screen field rendering.
- Real display FPS, dispatches/s, and GPU timing where supported.

Exit: a visible animated field and recorded measurements on the actual RTX 3080 Ti/3090 target.

### Phase 1 — Single-phase thermal flow

- D2Q9 hydrodynamics.
- Temperature advection/diffusion.
- Thermal buoyancy.
- Rectangular walls.
- Temperature/velocity overlays.

Exit: stable thermal convection plus validation cases.

### Phase 2 — Two-phase interface

- Conservative Allen–Cahn field.
- Surface-tension coupling.
- Phase-dependent viscosity/density.
- Mass diagnostics.
- Droplet tests.

Exit: stable droplets, coalescence, and controlled rise/fall.

### Phase 3 — Emergent liquid-motion detachment

- Independent density–temperature curves.
- Density crossover.
- Bottom heating and top/side cooling.
- A horizontal bottom wax-like layer as the permanent default initial state.
- Natural bulge, substantial upward transport, neck formation, and complete
  detachment without scripted assistance. Cooling, descent, and reconnection
  remain observable outcomes of the coupled solver.
- A default recipe carrying a coherent Wax mass upward and subsequently
  producing complete detachment. Detachment may occur during ascent, near the
  apex, or after descent begins; post-separation rise, reconnection, and
  sustained cycling are measured follow-on outcomes rather than mandatory exit
  conditions.
- Basic controls and direct manipulation.

Exit: a playable demo with measured target performance in which localized
heating naturally carries a coherent Wax-like mass substantially upward from
the initial bottom layer, forms a neck, and subsequently achieves complete
separation while all provisional numerical acceptance checks remain valid.
Separation may occur during ascent, near the apex, or after descent begins;
post-separation upward motion is not required. Complete separation requires a
carrier-dominant row between the bottom layer and detached mass for at least
three consecutive compact-diagnostic samples. Sustained reheating,
post-separation rise, reconnection, repeat detachment, and a standardized
30-minute durability run are reported follow-on outcomes rather than Phase 3
exit requirements. If the provisional regression envelope is exceeded, or no
human-reviewed baseline has yet been finalized from at least three normal
canonical runs, the result is recorded as a **Playable Phase 3 checkpoint**,
not Phase 3 Complete, even when natural upward transport and detachment are
demonstrated.

The provisional regression criteria are now defined (Section 14.1), but they
are regression envelopes, not physical-accuracy validation. Phase 3 Complete
is judged only after a qualifying run on the canonical configuration — Low
256 × 512, Upwind, f32, retiming `1x`, Assisted bottom Wax film at 16-step
projection — that records substantial coherent upward transport, neck
formation, and complete separation on the Low grid with no non-finite or
WebGPU errors, and passes a human-reviewed provisional regression baseline
built from at least three normal runs of that configuration. The three valid
separation phases are `rising`, `near-apex`, and `descending`; an `unknown`
phase requires human review rather than automatic rejection. Until that
qualifying evidence exists, the project remains a **Playable Phase 3
checkpoint**. Post-separation rise, sustained reheating, reconnection, repeat
detachment, a complete cycle, and a standardized 30-minute durability run are
measured additional outcomes, not Phase 3 exit requirements.

Historical measurements below used the Legacy or wall-free-energy boundaries
and are retained as history; they must not be conflated with results from the
current Assisted bottom Wax canonical candidate. The former Normal-grid
default-recipe verification reached `2.300e-2` phase-mass drift under Legacy.
The experimental wall-free-energy boundary reduced worst absolute drift to
`4.212e-6` in a 301,634-step Low run with three-sample complete separation at
step 296,514 and no non-finite or browser/WebGPU error, but ended before
post-separation rise was sampled. Missing post-separation rise is not a failure
under the current event-order decision, but those runs still predate the
Assisted bottom Wax default, the coherent-upward-excursion criterion, and the
human-reviewed provisional regression baseline, so they remain historical
evidence rather than current qualifying evidence.

### Phase 3 qualifying run — 2026-08-24

A new canonical run, independent of the three baseline runs, passed the
human-reviewed provisional regression baseline and completes Phase 3.

- Report: `out/phase3-regression-report-0-1787525635017.json`
- Date: 2026-08-23T22:53:55Z (captured 2026-08-24 JST)
- Code: `57b40be` (field-memory reporting changes uncommitted at capture)
- GPU/browser: NVIDIA Ampere / Edge 151
- Configuration: Low 256×512 · Upwind · f32 · retiming 1× · time scale x64 · Assisted bottom Wax, 16-step projection · interface 6 cells · pinned core 2 · transition 6
- Final simulation step: 314,851
- First coherent upward excursion: step 142,003 · maximum 421 cells (0.8223 domain fraction)
- Neck step: 5,544 · minimum neck width 0.00391
- Complete separation: step 303,447 (three consecutive carrier-dominant samples)
- Separation phase: machine `near-apex`, human `descending`
- Coherent elevated Wax mass: 16,509.2 (0.7872 of reset mass) · detached Wax mass 17,459.5
- Phase mass drift: 1.129e-3 · phase range [1.60e-7, 1.0009] · temperature range [0, 1] · maximum speed 0.0575
- Non-finite cells 0 · WebGPU/browser errors 0 · device lost: no
- Display FPS 59.93 · physical steps/s ≈ 3840 while running · GPU step time 0.189 ms · GPU capacity 5281.9 steps/s
- Field memory: 12,121,620 bytes resident · 4,328 bytes temporary diagnostic staging

Comparator sections: numerical **Pass** · mass projection **Pass** · events
**Pass** · human **Pass** · performance **Fail** · follow-up **Unavailable** ·
**Overall Pass**. The performance Fail is the physical-steps/s check comparing
against the paused final snapshot (0 steps/s at download); the run itself
sustained ≈ 3840 steps/s per the checkpoint snapshots, and performance is
excluded from the overall verdict. The field-memory comparison is Unavailable
because the baseline predates field-memory accounting. The 30-minute durability
run was not performed.

**Phase 3 Complete.**

### Phase 4 — Sharing and visual polish

The Phase 4 no-URL entry experience is fixed as follows:

- quality tier: Very Low with the Low-like (`similarity-probe`) preset;
- Time scale: `x64`;
- experimental parameter retiming: `1x`;
- temperature transport: Upwind;
- D2Q9 storage precision: f32;
- bottom boundary: Assisted bottom Wax with the established Phase 3 defaults;
- presentation: the established Phase 3 colors and interface rendering; and
- advanced numerical controls: collapsed initially but still available; and
- diagnostics profile: Product, with the compact operational status defined in
  Section 7.4a; and
- GPU responsiveness budget: 50 ms, with no Product-facing budget selector; and
- initial asymmetry: Seeded thermal at amplitude `0.00025` (provisional),
  switchable to `Off`; the Phase 3 regression canonical stays `Off`.

The advanced numerical controls are collapsed initially, but three ordinary
behavior-adjustment parameters are an exception and are always visible in the
Product panel (outside the collapsed advanced section): the bottom contact
angle and the carrier/Wax relaxation times (τ). The contact angle tunes the
bottom wetting; the two τ values are the D2Q9 LBM collision relaxation times,
which set each phase's lattice kinematic viscosity (`ν = (τ - 0.5) / 3`) and
thereby tune momentum diffusion/viscosity — independent of the Allen-Cahn
mobility. The Bottom wetting model and Wax mass projection interval stay in the
advanced (Validation-only) section.

This product-entry default does not replace Low as the canonical regression and
formal acceptance tier. Time scale changes only how many unchanged fixed steps
are requested per wall-clock second; it does not alter the fixed timestep or
recipe physics. A device that cannot sustain `x64` reports the shortfall and
does not silently retime, lower quality, or change the recipe.

- Versioned recipe codec and seeded initialization.
- URL loading and the unified Share menu (Copy link, QR code, Web Share).
- Material color controls and smooth anti-aliased interface rendering.
- Palettes and screenshot capture. Pseudo-depth is optional, lower-priority
  polish and is not required for the first Phase 4 exit milestone.
- Short real-time video recording and download.
- Presets and reset/reroll UX.

Exit: another user can replay a shared recipe, and the author can capture and download a short clip.

### Phase 5 — Optional advanced behavior

- Obstacles and wetting.
- Multiple heaters/coolers.
- Gravity shake/impulses.
- Simplified wax softening if justified by observed behavior.
- Challenges or goals if the toy benefits from them.

## 16. Open technical decisions

- Storage buffers versus storage textures for D2Q9 distributions.
- Canonical f32 versus optional D2Q9-storage-only f16 mixed precision,
  including portability, long-run LBM accuracy, and measured bandwidth benefit.
- Thermal LBM versus finite-difference/finite-volume temperature transport.
- BGK, TRT, or MRT collision model for the first stable release.
- Exact conservative Allen–Cahn discretization and force coupling.
- Main-thread versus worker solver orchestration.
- Canonical parameter ranges and default recipe.
- Recipe bit widths, checksum, and separation of visual/physical payload sections.
- Minimum browser/GPU support matrix.

Resolve these through the smallest relevant probe and measured evidence. Record decisions here when made.

## 17. References

- WebGPU specification: <https://www.w3.org/TR/webgpu/>
- WGSL specification: <https://www.w3.org/TR/WGSL/>
- Chrome WebGPU overview: <https://developer.chrome.com/docs/web-platform/webgpu/overview>
- LBM_Saclay multiphase documentation: <https://cea-lbm-saclay.github.io/LBM_Saclay_Documentation/>
- FluidX3D: <https://github.com/ProjectPhysX/FluidX3D>
- Huang, Lin, and Ardekani, "Implementing contact angle boundary conditions for second-order Phase-Field models of wall-bounded multiphase flows": <https://arxiv.org/abs/2103.07839>
- Müller et al., “Particle-Based Fluid-Fluid Interaction”: <https://people.eecs.berkeley.edu/~sequin/CS284/PAPERS/fluid%20fluid%20interaction.pdf>
- MDN `HTMLCanvasElement.captureStream()`: <https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream>
- MDN `MediaRecorder`: <https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder>
- X Media Studio video recommendations: <https://help.x.com/en/using-x/media-studio-faqs>
