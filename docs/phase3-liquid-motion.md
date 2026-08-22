# Phase 3 sustained liquid-motion cycle

This note records the numerical and product decisions established while
building the Phase 3 default cycle. Phase 3 is not complete until the default
recipe produces sustained emergent motion at measured target performance and
the basic controls and direct tools are playable.

As of 2026-08-21, the horizontal bottom layer specified below replaces the
distorted pool as the Phase 3 default. Later sections describing Candidates
A–T are retained as historical measurements of the former blob initialization;
they are not evidence for, and are not silently selectable by, the current
default.

## Current provisional Sandbox defaults

As of 2026-08-22, the screenshot-selected Phase 3 defaults are heater center
`0.50`, heater width `0.70`, heater temperature `1.00`, fixed heater response,
side cooling `0.40`, fixed cooling response, carrier thermal diffusivity
`0.020`, Wax thermal diffusivity `0.100`, buoyancy `1.50e-3`, surface tension
`2.00e-2`, bottom contact angle `15 degrees`, carrier relaxation time `1.00`,
and Wax relaxation time `1.50`. The horizontal layer remains `16%` of domain
height with initial temperature `0.55` and a six-Low-cell normalized diffuse
width. Time scale and parameter retiming remain at `1x`.

These values are provisional Sandbox defaults copied from the supplied running
UI, not a calibrated Physical recipe. The observed screenshot shows detachment
and rise, but it is not a reproducible validation of reattachment, subsequent
detachment, sustained cycling, mass drift, or long-run finite stability.

A five-second Low-tier smoke of the new defaults reached step 332 at 59.9 FPS
and 59.9 submitted steps/s. It reported zero non-finite cells, maximum speed
`1.638e-3`, phase range `[0, 1.000141]`, phase-mass drift `-1.082e-5`, and no
console, page, request, or WebGPU validation errors. This only establishes a
short playable start; Normal-tier and long-run cycle behavior remain pending.

## Horizontal bottom-layer initialization

`?solver=phase3` now starts with wax-like phase connected across the complete
bottom edge and carrier liquid above it. At cell-center coordinate
`y = (row + 0.5) / gridHeight`, increasing downward, initialization is

```text
h  = waxLayerHeightFraction
yc = 1 - h
w  = diffuseInterfaceWidthFraction
phi(y) = 0.5 * (1 + tanh(2 * (y - yc) / w))
```

The baseline parameters are:

- wax layer height `h = 0.16` of the domain;
- uniform initial temperature `T = 0.55`;
- interface center `yc = 0.84` from the top;
- normalized diffuse width `w = 6 / 512 = 0.01171875`;
- Low initial phase mass `20971.52` over `256 x 512` cells; and
- Normal initial phase mass `83886.08` over `512 x 1024` cells.

The normalized phase-mass fraction is `16.000%` in both tiers to the displayed
precision. The diffuse width is 6 Low cells and 12 Normal cells, and the same
grid-dependent width is supplied to the conservative Allen–Cahn pass. URL
parameters `waxLayerHeight`, `initialTemperature`, and `interfaceWidth` are
decoded atomically and checked for finite bounded values before requesting a
GPU adapter or allocating fields.

A paused Low-tier browser check measured `20971.52 (16.000%)`, zero non-finite
cells, and a horizontal interface at `15.92%` of domain height. The captured
initial frame visibly shows a flat, full-width wax layer touching the bottom
with carrier liquid above it.

There is no x-dependent term, phase noise, random perturbation, embedded
droplet, protrusion, neck, gap, or shape clamp. All phase boundaries retain the
existing zero-normal-flux treatment. The bottom temperature boundary retains
the explicit localized heater segment; the top, sides, and non-heater bottom
use the disclosed cooling boundary. The phase update follows temperature
transport, phase-dependent D2Q9 collision/forcing, and streaming. No assisted
force is enabled or implemented for this initialization.

CPU tests verify row invariance, finite `[0, 1]` values, the analytic continuous
`phi = 0.5` location, bottom wax and top carrier occupancy, double-precision
discrete mass, Low/Normal normalized agreement, deterministic reset, and
invalid-parameter rejection. A paused Playwright route (`paused=1`) renders the
unadvanced GPU state. Visual inspection of
`test-results/playwright/phase3-initial-horizontal-layer.png` confirmed a flat
horizontal interface and bottom-connected layer. Low and Normal reset checks
returned identical phase range, interface height, neck width, separation, and
initial-mass text before and after reload.

## Natural detachment diagnosis and baseline

The compact GPU diagnostic now also accumulates, per y row, the count of
`phi >= 0.5` cells and a 16-bit fixed-point phase-mass sum. At the 30-frame
diagnostic cadence the CPU reads 8 bytes per row plus the existing 52-byte
aggregate: 4.05 KiB on Low or 8.05 KiB on Normal. No full phase, temperature,
or D2Q9 field is read back, and no simulation pass is added.

A neck is reported by the minimum nonzero dominant width between the highest
and lowest wax-dominant rows. Complete detachment requires all of the following:

1. wax-dominant cells exist above and below an intervening row;
2. the intervening row has zero `phi >= 0.5` cells, so carrier dominates across
   the complete width;
3. detached mass is the fixed-point phase mass above that row; and
4. exploration acceptance requires this separation for at least three
   consecutive one-second samples.

This deliberately rejects a whole-layer lift, a shallow bulge, a narrowing
that remains connected, or wall-parallel motion. The cycle report records
bulge onset, maximum interface height, neck width, separation, detached mass,
temperature and centroid trajectory, phase-mass drift, phase extrema, maximum
lattice speed, non-finite count, FPS, steps/s, GPU timing, grid, passes, and
field memory.

The first parameter-preserving baseline below used the historical `h = 0.08`
layer and kept the former default thermal,
density, buoyancy, capillary, and relaxation values while changing only the
initial geometry and normalized interface width. On the NVIDIA Ampere adapter:

- Low ran 15 seconds / 932 steps at 59.9 FPS and 59.9 steps/s, with 0.13 ms GPU
  step, 12 MiB reported fields, maximum speed `2.846e-3`, phase-mass drift
  `-2.090e-7`, phase range `[0, 1.000141]`, and zero non-finite/browser errors.
- Normal ran 10 seconds / 634 steps at 59.9 FPS and 59.9 steps/s, with 0.33 ms
  GPU step, 46 MiB reported fields, maximum speed `2.570e-3`, phase-mass drift
  `4.540e-6`, phase range `[0, 1.000143]`, and zero non-finite/browser errors.

Both runs retained a horizontal interface near 8% height with 100% connected
neck width. No bulge, neck, complete detachment, rise, cooling, descent, or
reconnection occurred in these short baselines. This is a failed/not-yet-reached
natural-detachment result, not a Phase 3 completion claim. Longer runs and
small-parameter exploration must start from this baseline; hidden assistance
or a pre-shaped blob must not be used to manufacture success.

The Low baseline was then extended to 60 seconds / 3,635 steps. Wax temperature
crossed upward through the density crossover after 28.2 seconds and ended at
`0.6190`, but maximum interface height remained `0.0791`, neck width remained
`1.0`, and detached mass remained zero. Maximum speed was `6.516e-3` and worst
absolute phase-mass drift was `1.002e-6`; display and step rate stayed at 59.9
or more. Heating the layer above crossover was therefore insufficient to break
the horizontally broad forcing symmetry on this timescale.

The first one-parameter exploration reduced only heater width from `0.80` to
`0.25` for another 60-second Low run. It also produced no bulge, neck, or
detachment, while the phase-average temperature instead fell from `0.5221` at
the first one-second sample to `0.3849`. With the existing fixed-temperature
bottom treatment, the enlarged non-heater bottom span cools the thin wax layer
faster than the narrow segment heats it. This candidate is rejected. The next
exploration should change only a small number of boundary heat-transfer or
heater-contact parameters so localized heating can exceed the density
crossover without reinstating a wide, nearly uniform heater.

## Independent density-temperature curves

The first Phase 3 checkpoint replaces the shared thermal-expansion factor with
an independent linear curve for each liquid:

```text
rhoCarrier(T) = rhoCarrierRef * (1 - betaCarrier * (T - Tref))
rhoWax(T)     = rhoWaxRef     * (1 - betaWax     * (T - Tref))
```

The initial lattice-unit candidate uses:

- reference temperature `Tref = 0.5`;
- carrier reference density ratio `1.0` and expansion coefficient `0.05`;
- wax-like reference density ratio `1.02` and expansion coefficient `0.25`;
- carrier relaxation time `0.8`; and
- wax-like relaxation time `1.1`.

These curves cross at `T = 0.597561`. The wax-like phase is heavier below the
crossover and lighter above it. Density is evaluated independently for both
phase endpoints and then interpolated by the bounded constitutive `phi`; the
transported phase field itself remains unclamped. Buoyancy continues to use Guo
forcing. These are lattice-unit numerical candidates, not predictions for a 3D
lamp or calibrated material properties.

The CPU reference checks both sides of the crossover, the equality at the
analytic intersection, diffuse-phase interpolation, invalid parameters, and
the parallel-curve case with no unique finite crossover.

At 256 x 512 in headless Chromium on the development NVIDIA Ampere adapter,
the focused GPU cases produced the expected directions after 933 steps:

- warm wax-like droplet at `T = 0.75`: `-0.07464` cell vertical shift;
- cold wax-like droplet at `T = 0.40`: `+0.07922` cell vertical shift.

Both 15-second runs sustained 59.9 or more display FPS and simulation steps per
second, reported a 0.13 ms four-pass GPU step, retained bounded phase fields,
and produced zero non-finite, console, page, or failed-request errors.

## Localized heating and wall cooling

The historical first playable Phase 3 route started a distorted wax-like pool
above a localized bottom heater. The effective thermal boundary
uses normalized heater center `0.5`, width `0.45`, heater temperature `1.0`, top
temperature `0.0`, and side temperature `0.05`. Bottom cells outside the heater
use the side-cooling temperature. These values are explicit boundary settings;
they do not model a bulb, glass conduction, or spectral radiation.
The current Side cooling control and solver validation accept the normalized
range `[0, 0.6]`; the provisional screenshot-selected default is `0.40`.

The temperature pass applies the boundary before advection and diffusion. It is
followed by phase-dependent density/viscosity and force evaluation, D2Q9
collision and streaming, and conservative Allen-Cahn transport. All four GPU
passes remain in one fixed-timestep step and the large fields remain GPU
resident.

A CPU reference checks top and side cooling, localized bottom heating, heater
position and width changes, interior cells, bounds, and invalid inputs. A
30-second Playwright run reached 1,835 steps with 60.0 FPS and 60.0 steps/s,
0.13 ms sampled GPU step time, maximum speed `8.350e-3`, phase-mass drift
`-4.697e-7`, a bounded phase range, and zero non-finite or browser errors.

This is an initial motion-producing recipe, not yet evidence of a sustained
rise-cool-sink cycle. Longer trajectory diagnostics and parameter tuning remain
required before the Phase 3 exit claim.

## First thermal-boundary controls

The Phase 3 panel exposes heater position, heater width, heater temperature,
and side-wall temperature as physical boundary controls. Input is bounded in
the DOM and revalidated by the solver-side boundary model before the uniform
buffer is updated. Changing these controls does not reset phase, temperature,
or momentum state.

Playwright changed the four controls to 30%, 25%, 0.90, and 0.10 respectively,
verified their displayed values, and kept the coupled solver running for 633
steps with zero browser or non-finite errors. Reset still restores the complete
default state. Broader behavior controls and pointer interaction remain Phase 3
work.

## Pause and single-step

Pause stops physical fixed steps while presentation and compact diagnostics
continue. The fixed-step accumulator is reset on both pause and resume so time
spent paused cannot trigger catch-up work or change the recipe. Single-step is
enabled only while paused and schedules exactly one `1/60`-second physical
step.

The browser check held at step 37 across two paused observations, advanced to
step 38 after one single-step action, then resumed normal 60 steps/s operation.
The test also confirmed that controls remain responsive and no WebGPU or browser
errors were produced.

## Direct local heating and cooling

The first pointer tools heat or cool a circular region of the temperature field
without reading the field back to the CPU. Each pointer sample sends only a
normalized center, radius, and target temperature to a dedicated compute pass.
The dispatch applies the same smooth radial update to both temperature
ping-pong buffers, so the interaction survives the next transport swap.

This interaction is queued between animation frames and does not add a hidden
per-step pass, change the fixed timestep, edit `phi`, or inject momentum
directly. Resulting motion still comes from temperature-dependent density and
the documented buoyancy coupling. Playwright selected both tools and applied
them at 40%, 60% and 60%, 60% canvas positions. The GPU workload continued at
about 60 steps/s with bounded fields and zero WebGPU, console, page, or request
errors.

## Cycle trajectory diagnostics

Phase 3 now reports the phase-weighted wax-like temperature and vertical phase
centroid using the existing compact GPU reduction. Temperature is included in
non-finite detection. Only the additional aggregate is read back; no full field
transfer was introduced.

The first untouched-default exploration ran for five minutes and 18,021 steps.
It retained 297 one-second samples, zero non-finite or browser errors, at least
59.9 FPS and 59.9 steps/s. Maximum speed reached `4.056e-2`, worst phase-mass
drift was `2.492e-5`, and the centroid moved upward by 9.433 cells. Of 296
sample intervals, 267 moved upward by more than 0.01 cell, 29 were effectively
flat, and none moved downward.

This is stable buoyant rise, not a completed cycle. The initial wax-like average
temperature is about `0.765`, already above the `0.598` density crossover, and
the large pool does not reach the cooled region within five minutes. The next
tuning work must shorten the thermal/travel timescale while preserving bounded
speed and phase mass; this run is recorded as a rejected cycle candidate rather
than a Phase 3 acceptance result.

## Thermal-timescale exploration

Thermal diffusivity and buoyancy strength are now bounded numerical/physical
controls backed by solver-side validation. The current UI ranges are
`[0.005, 0.2]` for lattice thermal diffusivity and `[0, 0.005]` for buoyancy
strength. Updating either writes the flow uniform without resetting the live
fields.

Candidate A keeps the default initial state and boundary temperatures while
using diffusivity `0.08` and buoyancy `4e-4`. In five minutes it reached 18,021
steps. Wax-like average temperature crossed below `0.597561` after about 179
seconds and ended at `0.4686`. Maximum speed was `5.939e-2`, worst phase-mass
drift `1.881e-5`, maximum phase `1.000409`, and all fields stayed finite.

Despite cooling below the density crossover, the centroid continued upward to
`-12.772` cells with 273 upward and zero downward sample intervals. Candidate A
therefore shortens the thermal timescale successfully but has not yet shown
momentum reversal within five minutes. It remains an exploration candidate,
not the accepted default.

The same candidate subsequently ran for eight minutes and 28,832 steps. It
reached its highest centroid at `-12.848` cells after about 320 seconds, then
moved downward for 127 consecutive one-second intervals and recovered 3.831
cells by the end. Average wax-like temperature ended at `0.3657`; maximum speed
was `5.939e-2`, worst mass drift `5.390e-5`, maximum phase `1.000410`, and the
minimum display and simulation rates were both 59.9/s. No non-finite or browser
errors occurred.

`npm run analyze:phase3` reproduces the first-reversal decision from the
untracked Playwright report. Candidate A now passes the first rise-cool-sink
reversal criterion. `sustainedCycleAccepted` remains explicitly false until the
cooled phase returns to the heater, reheats through the crossover, and begins a
second measured rise.

An extended 15-minute Candidate A run rejected it for sustained use. The
centroid descended past the initial position to `+20.355` cells, but average
wax-like temperature continued monotonically downward to `0.2406` with no
reheating. The phase maximum first exceeded `1.0005` after about 554 seconds and
reached `1.001782`; maximum speed reached `7.121e-2` and mass drift remained
within `1.535e-4`. Fields stayed finite, but the documented bounded-phase
criterion failed. Candidate B therefore reduces buoyancy to `3e-4` and widens
the heater from 45% to 80% while retaining diffusivity `0.08`.

Candidate B remained bounded for 12 minutes and 43,217 steps, but its original
large, hot initial pool still cooled monotonically to `0.3413` without returning
to the heater. Candidate C moved a smaller radius-55 pool to `y = 448`, touching
the effective heater, and started uniformly at `0.45`. It warmed to only
`0.5010` in five minutes and remained heavy.

Candidate D keeps that smaller bottom pool but starts at `0.55`. It crossed
upward through the density crossover after about 76 seconds, reached its lowest
centroid at 81 seconds, then rose 4.524 cells by five minutes. It ended at
temperature `0.6425`, maximum speed `3.267e-2`, worst mass drift `1.452e-5`, and
maximum phase `1.000025`, with no non-finite or browser errors. Diffusivity
`0.08`, buoyancy `3e-4`, and 80% heater width are promoted to the provisional
default with this initial condition. This promotion advances the playable
candidate; it is not yet a sustained-cycle exit claim.

Candidate D then ran untouched for 15 minutes and 54,028 physical steps. It
heated through the density crossover after 75.8 seconds, reached a maximum
wax-like temperature of `0.7058` after about 241 seconds, cooled back through
the crossover after 328.6 seconds, and reached its highest centroid at about
668 seconds. It then descended 2.824 cells over 133 consecutive measured
intervals. The final temperature was `0.4528`, however, so it had not returned
to the heater or reheated through the crossover within 15 minutes.

The extended run retained bounded phase (`1.000020` final maximum), zero
non-finite cells, maximum speed `3.276e-2`, and worst phase-mass drift
`7.724e-5`, while sustaining at least 59.9 FPS and 59.9 steps/s with no browser
errors. Candidate D therefore passes the first heat-rise-cool-sink reversal
but still does not satisfy the sustained-cycle exit. The cycle analyzer now
reports both crossover directions and requires a second heating crossover plus
a measured second rise before setting `sustainedCycleAccepted`.

A subsequent 30-minute Candidate D run reached 108,017 physical steps. The
temperature bottomed at `0.4260` after about 19.1 minutes and then increased to
only `0.4624` by the end, so no second heating crossover occurred. The centroid
descended from `-11.399` to `+18.878` cells, demonstrating return toward and
past its initial heater-side position, but reheating remained much too slow for
the intended playable cycle. Worst phase-mass drift also grew to `6.714e-4`,
outside the `2e-4` sustained-run bound. Fields remained finite and bounded,
with one transient 43.9 FPS / 49.9 steps/s scheduling sample among otherwise
59.9/s observations and no browser errors. Candidate D is therefore rejected
as the final Phase 3 default; the next candidate must shorten the thermal
timescale and improve long-run mass retention.

Candidate E tested whether increasing thermal diffusivity alone could shorten
the cycle. It retained Candidate D's `3e-4` buoyancy and 80% heater width but
raised diffusivity from `0.08` to the explicit-stencil limit of `0.20`. In a
15-minute run it heated through the crossover after 30.1 seconds, but did not
cool back through until 337.3 seconds. The warmer surrounding field prolonged
the upward impulse: the centroid moved continuously to `-22.693` cells with no
downward interval by the end. The run stayed finite and bounded with worst
mass drift `1.500e-4`, but its final temperature was still `0.5161` and no
second heating crossover occurred. Candidate E is rejected; further tuning
should reduce momentum persistence and travel amplitude rather than increasing
bulk thermal diffusion.

## Carrier and wax momentum-timescale controls

Carrier D2Q9 relaxation time is an independent Phase 3 numerical control with
provisional default `tau = 1.0`, corresponding to lattice kinematic viscosity
`1 / 6`. It has
the same validated `[0.51, 2.0]` range as the wax control and writes the carrier
endpoint of the phase-interpolated collision uniform without resetting the live
fields. It is not mislabeled as a calibrated carrier material viscosity.

Phase 3 now exposes the wax-side D2Q9 relaxation time `tau` as a bounded
numerical control, rather than labeling it as a directly predictive material
viscosity. The range `[0.51, 2.0]` corresponds to positive lattice kinematic viscosity
`(tau - 0.5) / 3`; the provisional default is `tau = 1.5`, or `1 / 3` in
lattice units. Updating the control rewrites only the material uniform and does
not reset the live phase, temperature, or momentum fields.

Playwright set `tau = 1.5`, verified the displayed value, and exercised the
same pause/single-step and direct heat/cool controls with zero non-finite,
console, page, request, or WebGPU errors. Candidate comparison will determine
whether added damping reduces travel enough to complete the thermal cycle.

The independent-control browser check set carrier `tau = 0.9` and wax
`tau = 1.5`, verified both displayed values, and retained a finite, passing
Phase 3 workload. The experimental wall-free-energy boundary raises its
baseline from four to six passes; the default Legacy compatibility path
remains at four.

Surface tension is now an independent Phase 3 control with provisional default
`0.02` and bounded lattice-unit range `[0, 0.02]`. It writes the capillary-force
coefficient in the material uniform without resetting live fields. Phase 2
droplet, coalescence, Laplace-pressure, and controlled rise/fall validations
retain their fixed `0.0005` reference value.

## Bottom Wax wetting and contact angle

Phase 3 exposes named bottom-only contact-angle boundaries. The provisional
default is `Mass projection + bottom Wax — Assisted` at a 16-step Wax mass
projection cadence; `Legacy wetting — Playable compatibility` remains the
compatibility path and `Wall free energy — Experimental, mass-compensated`
retains the new formulation for explicit comparison. Contact angle
is measured through the Wax-like `phi = 1` phase: 90 degrees is neutral, values
below 90 degrees are Wax-wetting, and values above 90 degrees are
Wax-non-wetting. Grid coordinates increase downward, so the bottom outward
normal is `(0, +1)` while `grad(phi)` points from carrier into Wax. For diffuse
width `W`, the cubic wall energy and its natural boundary derivative are

```text
f_w(phi) = C(theta, W) * (phi^2 / 2 - phi^3 / 3)
C(theta, W) = -4 cos(theta) / W
g_n = d(phi)/d(n_wall) = d(f_w)/d(phi)
    = C(theta, W) * phi * (1 - phi)
phi_ghost(k) = phi_wall + k * g_n
```

for an outside ghost sample `k` lattice cells below the bottom row. The
polynomial is evaluated with `phi` projected to `[0, 1]` only inside the wall
energy; the phase field itself is not clamped or rewritten. This keeps the wall
energy stationary in either pure phase despite small solver overshoot. At 90
degrees `C` is stored as exact zero. A shared WGSL sampler supplies the same
ghost convention to the Allen-Cahn normal and the curvature/capillary force.

Mode 1 remains the verified neutral no-flux wall. Legacy mode 2 uses the
geometric ghost relation `g_n = -cot(theta) abs(g_t)` and the historical
complete wall-face flux path. It preserves the previously playable floor
contact and four-pass baseline, but it is not a strict impermeable or validated
mass-conserving boundary. The old wall flux may unintentionally provide part of
the visible attachment.

In experimental mode 3, top and side phase faces are impermeable, bottom normal advection is zero, and only the
nonhomogeneous wall-energy regularization flux is evaluated at the bottom. As
expected for a second-order Allen-Cahn contact-angle condition, that Neumann
term alone changes integrated phase. Each fixed step therefore measures its
bottom-wall increment and applies the two-phase conservative-volume
distribution Lagrange correction

```text
q(phi) = max(0, 4 phi (1 - phi))
delta_phi_i = -DeltaM_wall * q(phi_i) / sum_j q(phi_j).
```

The bottom increment uses signed fixed-point GPU reduction at scale `2^24`;
the nonnegative weight uses scale `2^12`. Reset and correction add two compute
dispatches, so this selected path uses six passes per fixed step. There is no
full-field CPU readback, Wax injection, phase pinning, body force, precursor
film, or position-tracking adhesion. Heater and non-heater bottom segments use
the same condition; temperature boundaries and D2Q9 bounce-back are unchanged.

The implemented scope is the two-phase contact-angle boundary plus
volume-distribution Lagrange compensation. It does not add the source paper's
auxiliary consistent mass-flux solve or couple that flux into D2Q9 momentum.
Consequently these measurements establish phase-mass compensation for the
current small density contrast; they are not a full large-density-ratio or
energy-stability validation of the published formulation.

The `Bottom wetting model` control changes the live uniform and pass path
without resetting phase, temperature, momentum, or simulation step. The
diagnostics identify the selected model. `Reset state only` preserves it;
`Reset parameters & state` returns to Legacy. Recipe version 4 serializes the
model, while versions 1 through 3 migrate to Legacy.

The `Bottom contact angle` physical wall control accepts 5 through 165 degrees
in 5-degree increments and updates both uniforms without resetting phase,
temperature, momentum, or simulation step. `Reset state only` preserves it.
The full page reset returns to the provisional 15-degree Wax-wetting value.
This direct exploration choice supersedes the earlier 90-degree compatibility
default, but reattachment followed by natural reheating and detachment is still
unverified.

CPU tests fix the wall normal and sign convention, cubic-energy derivative,
exact 90-degree neutral sampling, 45/135 gradient directions, unchanged
top/side ghosts, zero normal advection, unchanged uniform `phi = 0` and
`phi = 1`, conservative Lagrange redistribution, interface-width convention,
and rejection of non-finite or out-of-range angles.

### Experimental wall-free-energy GPU validation

At Low, the default flat layer remained finite through 301,634 steps. Three
consecutive compact samples first confirmed complete separation at step
296,514; post-separation rise was not observed before the run ended. Worst
absolute relative phase-mass drift was `4.212e-6`, phase range was
`[0, 1.002309]`, maximum speed was `0.08206`, and non-finite/browser/WebGPU
error counts were zero. At the final sample, bottom phase mass was `255.632`.
This establishes mass-conserving detachment for the new boundary, but it does
not replace the prior Normal 30-minute exit run or prove a repeat cycle.

A discrete variant that also quantized each distributed `q(phi)` numerator to
`2^-12` reduced 50,000-step drift to `-7.665e-7`, but did not completely detach
by 302,403 steps despite reaching a 1.17% neck. It is rejected because it
changes the stated continuous volume-distribution weight and produced a visible
detachment regression. This sensitivity is a reminder that the long trajectory
is chaotic; the retained model is identified by its equation, not by tuning a
hidden attachment term.

Normal flat-layer smoke reached step 11,648 with drift `-3.962e-7`, phase range
`[0, 1.004094]`, maximum speed `0.05733`, zero non-finite/browser/WebGPU errors,
and about `1.36 ms` per fixed step under Time scale 64x. The requested 3,840
steps/s was not sustainable; about 719 steps/s was measured. Normal Time scale
1x remained playable at 59.9 display FPS and 59.9 physical steps/s.

Sessile droplets after roughly 20,000 Low steps measured 28.4, 47.9, 90.4,
and 132.8 degrees for targets 15, 45, 90, and 135 degrees. Absolute mass drift
was at most `9.974e-6`, maximum parasitic speed at most `3.556e-4`, and all
fields were finite. At Normal after roughly 10,000 steps, the corresponding
measurements were 33.9, 50.1, 90.2, and 130.2 degrees, with absolute drift at
most `1.662e-6`. The 15-degree strong-wetting target remains resolution- and
relaxation-sensitive and is not claimed to meet a tight calibrated-angle
tolerance.

### Superseded geometric-boundary validation

`?solver=phase3&case=sessile-droplet` initializes a radius-60 Low-cell
90-degree semicircle touching the bottom wall, with zero gravity, zero
buoyancy, uniform temperature 0.5, surface tension `5e-4`, and no-slip flow
walls. Compact diagnostics sum bottom-row `phi` and estimate contact angle from
the actual interior one-sided wall-normal gradient and centered tangential
gradient at bottom cells with `0.05 < phi < 0.95`. This is independent of the
imposed ghost derivative. The short relaxation acceptance is resolution-aware:
angle error at most 25 degrees and absolute relative mass drift at most `5e-4`.

Three-second runs (about 215 fixed steps) on the development NVIDIA Ampere
adapter produced:

| Tier   | Target | Measured | Error |  Mass drift | Bottom phi |  Max speed | GPU ms/step |
| ------ | -----: | -------: | ----: | ----------: | ---------: | ---------: | ----------: |
| Low    |    30° |    50.7° | 20.7° | `-3.309e-4` |    118.126 | `1.879e-4` |        0.13 |
| Low    |    45° |    68.7° | 23.7° | `-1.100e-4` |    119.247 | `1.313e-4` |        0.13 |
| Low    |    60° |    77.7° | 17.7° | `-5.252e-5` |    119.591 | `8.614e-5` |        0.13 |
| Low    |    90° |    90.5° |  0.5° | `-1.448e-6` |    119.999 | `4.820e-6` |        0.20 |
| Low    |   135° |   113.8° | 21.2° |  `1.274e-4` |    120.859 | `1.356e-4` |        0.13 |
| Normal |    30° |    50.6° | 20.6° | `-8.382e-5` |    238.127 | `1.914e-4` |        0.33 |
| Normal |    45° |    66.8° | 21.8° | `-3.291e-5` |    239.139 | `1.396e-4` |        0.33 |
| Normal |    60° |    77.5° | 17.5° | `-1.351e-5` |    239.593 | `8.968e-5` |        0.39 |
| Normal |    90° |    90.3° |  0.3° | `-7.180e-7` |    239.999 | `3.592e-6` |        0.39 |
| Normal |   135° |   113.6° | 21.4° |  `3.165e-5` |    240.860 | `1.323e-4` |        0.33 |

All ten runs used four passes, sustained approximately 59.9 display FPS and
59.9 physical steps/s, reported 12 MiB of Low or 46 MiB of Normal primary
GPU-resident fields, kept phase within `[0, 1.000002]`, and reported zero
non-finite, console, page, request, or WebGPU validation errors. Lower target
angles move the measured shape toward Wax-wetting and higher targets move it in
the opposite direction, but about 200 steps are not a fully relaxed fit.

A 45-degree Low run accelerated to about 21,000 fixed steps reached measured
44.9 degrees with maximum speed `3.485e-4` and finite phase range
`[0, 1.000003]`, but relative mass drift reached `-4.920e-3`; it therefore
fails the documented conservation limit. This is an unresolved long-time
numerical limitation, not an accepted wetting calibration.

The existing wall-no-flux, uniform-rest, capillary-droplet, Laplace-pressure,
coalescence, controlled-rise, and controlled-fall GPU cases all remained Pass
with zero non-finite cells. A 45-degree flat-layer Phase 3 smoke test also
passed at Low and Normal: both sustained 59.9 FPS/steps per second, used four
passes, and reported drift `-1.232e-6` / `-1.101e-5`, respectively.

### Legacy compatibility path and the temporary mode-2 rollback

The attempted impermeable-wall correction made both neutral mode 1 and
bottom-wetting mode 2 return zero complete phase flux at physical faces. User
testing then exposed a visible regression: Wax at 15 degrees detached from the
floor in previously floor-contacting x1 and x2 recipes. At that time the model
had no wall free-energy or named Bottom adhesion term to replace whatever
attachment the old mode-2 wall flux supplied. Mode 2 was therefore temporarily
rolled back to the complete legacy wall-face expression. That behavior is now
retained as the explicitly labelled default compatibility path; the
wall-free-energy plus Lagrange correction described above is opt-in.

The contact-angle ghost sampler, `g_n = -cot(theta) * abs(g_t)` sign convention,
gradient, interface normal, curvature, capillary force, and measured-angle
diagnostics were retained during that rollback. No phase pinning, Wax injection,
hidden force, precursor film, or automatic physics retiming was added. The
legacy mode-2 flux is not a strict impermeable or validated mass-conserving
Physical boundary. It is now the explicitly labelled product-default
compatibility path while the experimental replacement remains opt-in.

CPU reference tests exercise all four strict mode-1 wall directions with
nonzero velocity and verify zero complete flux. Separate regression tests
verify that mode 2 follows the legacy nonzero face-flux path, differs from mode
1, incorporates contact-angle ghost values into an actual update, remains
finite, and exposes its mass drift for measurement. Periodic wrapping, uniform
phase, and contact-angle signs at 5, 15, 45, 90, 135, and 165 degrees remain
covered. The following Low-tier GPU measurements describe the superseded
strict-mode-2 regression state (state B), not the current implementation:

| Case                                            |  Step |  Mass drift | Bottom phi | Measured angle |  Max speed | Phase range     |
| ----------------------------------------------- | ----: | ----------: | ---------: | -------------: | ---------: | --------------- |
| Sessile 15 degrees                              | 1,872 | `-5.098e-7` |    118.451 |   51.5 degrees | `1.993e-4` | `[0, 1.000001]` |
| Sessile 45 degrees                              | 1,873 | `-5.951e-7` |    119.131 |   66.7 degrees | `1.258e-4` | `[0, 1.000001]` |
| Sessile 90 degrees                              | 1,882 | `-5.951e-7` |    120.010 |   90.7 degrees | `3.607e-6` | `[0, 1.000002]` |
| Sessile 135 degrees                             | 1,881 | `-3.393e-7` |    120.878 |  114.4 degrees | `1.265e-4` | `[0, 1.000001]` |
| Flat layer x1                                   | 5,797 |  `1.648e-7` |    255.797 |    unavailable | `2.496e-2` | `[0, 1.001043]` |
| Flat layer x2                                   | 4,512 | `-2.146e-8` |    255.271 |    unavailable | `1.232e-1` | `[0, 1.002271]` |
| Flat layer x4                                   | 4,772 | `-1.146e-7` |    255.026 |    unavailable | `2.130e-1` | `[0, 1.007303]` |
| Flat x4, base surface/buoyancy `0.005/0.000375` | 4,577 | `-4.871e-7` |    255.109 |    unavailable | `8.795e-2` | `[0, 1.001277]` |

All samples remained finite with temperature range `[0, 1]` and no browser or
WebGPU validation errors. Contact-angle directionality was retained. No flat
layer sample completely detached or recontacted during this interval, so the
superseded correction established wall impermeability but did not establish
adhesion or a sustained detach/reattach cycle. The x4 low-force comparison reduced speed
and phase overshoot; neither hidden wall attraction nor a precursor film was
added.

After restoring the old mode-2 path (state C), a browser run with the requested
Low flat layer, 15-degree angle, Time scale 1x, CFL observation off, and Auto
temperature substeps retained floor contact through 601--640 steps in x1, x2,
x4, and the low-force x4 variant. Separation stayed `None`, the first-detachment
step remained unavailable, all fields were finite, and there were no console,
page, request, or WebGPU errors. At about 60 physical steps/s the x1/x2 samples
ended with bottom phase mass `255.930` / `255.726` and phase-mass drift
`-1.641e-5` / `-6.708e-5`.

An accelerated step-equivalent run extended the comparison past 4,096 steps;
the acceleration changes wall time only, not solver timestep or recipe values:

| State C case                               |  Step | Floor contact | First detachment |  Mass drift | Bottom phi |  Max speed | Phase range     |
| ------------------------------------------ | ----: | ------------- | ---------------- | ----------: | ---------: | ---------: | --------------- |
| x1                                         | 4,430 | retained      | none             | `-1.253e-4` |    255.867 | `1.888e-2` | `[0, 1.000080]` |
| x2                                         | 4,571 | retained      | none             | `-5.009e-4` |    255.477 | `1.225e-1` | `[0, 1.000382]` |
| x4                                         | 4,618 | retained      | none             | `-1.983e-3` |    254.279 | `2.104e-1` | `[0, 1.004855]` |
| x4, base surface/buoyancy `0.005/0.000375` | 4,254 | retained      | none             | `-4.644e-4` |    255.691 | `8.645e-2` | `[0, 1.000576]` |

Temperature stayed `[0, 1]` and non-finite count stayed zero. A flat layer has
no localized bottom contact line, so the measured contact-angle diagnostic was
`Unavailable`; bottom phase mass and separation were used for floor-contact
tracking. State A was not checked out or reconstructed because this was a
non-destructive limited rollback, but the restored WGSL condition is the same
mode-1-only early return shown by the pre-change diff, making the A and C wall
flux code paths equivalent. The available short state-B measurements also did
not reproduce the reported longer-run detachment, so the claim that only B
detaches remains based on the user-visible regression rather than this bounded
browser window. The much larger state-C mode-2 mass drift confirms that the
legacy path is only a temporary playability compatibility measure.

## Phase 3 exit verification protocol

The existing Playwright smoke runner has a `--phase3-completion` mode for the
default flat-layer recipe. It reads the product controls rather than carrying a
second copy of the physical values, rejects any Parameter retiming value other
than `1`, enables observation-only Thermal CFL diagnostics, selects the
requested Time scale, and then uses `Reset state only` to begin at step zero.
The product and recipe Time scale default remains `1x`; the verification mode
defaults to `64x` solely to execute more unchanged fixed-timestep steps per wall
second. This is not Parameter retiming and does not change solver `dt`, thermal
coefficients, forces, relaxation times, or pass ordering.

The runner accepts `--duration-ms`, `--duration-minutes`, `--max-steps`,
`--sample-ms`, `--time-scale`, and `--report-name`. Examples, with a separately
started local development server, are:

```powershell
$env:LIQUID_MOTION_URL='http://127.0.0.1:5173/?solver=phase3&quality=normal'
node tools/playwright-smoke.mjs --phase3-completion --time-scale 64 --duration-ms 20000 --max-steps 10000 --sample-ms 250 --report-name phase3-x64-short
node tools/playwright-smoke.mjs --phase3-completion --time-scale 1 --duration-minutes 4 --max-steps 10000 --sample-ms 1000 --report-name phase3-x1-smoke
node tools/playwright-smoke.mjs --phase3-completion --time-scale 64 --duration-minutes 30 --sample-ms 1000 --report-name phase3-x64-30min
node tools/playwright-smoke.mjs --phase3-operations --duration-ms 2000 --report-name phase3-operations
node tools/analyze-phase3-cycle.mjs test-results/playwright/phase3-x64-30min.json test-results/playwright/phase3-x1-smoke.json test-results/playwright/phase3-operations.json
```

The compact row diagnostic defines a separation candidate as at least one row
with no Wax-dominant cells between the bottom-connected layer and Wax above it.
The analyzer accepts complete detachment only after that condition and positive
detached Wax mass persist for three consecutive samples. It then requires the
highest Wax position to rise by at least one Normal-grid cell. Transient gaps
do not pass. Reconnection and subsequent accepted detachment are counted but
are not required. The runner stops early on compact non-finite detection or a
retiming failure report and retains the last samples. Generated JSON,
screenshots, and other machine-specific outputs stay under ignored
`test-results/`; they are not source artifacts.

### Historical 2026-08-22 Normal-grid measurement (superseded boundary)

The measured recipe matched the product defaults: 16% horizontal bottom Wax
layer, initial temperature `0.550`, heater center/width/temperature
`0.50/0.70/1.00`, side cooling `0.40`, carrier/Wax diffusivity `0.020/0.100`,
buoyancy `1.50e-3`, surface tension `2.00e-2`, bottom contact angle 15 degrees,
and carrier/Wax relaxation time `1.00/1.50`. The grid was `512 x 1024`, the
initial phase mass was `83886.08`, the workload used four solver passes and 46
MiB of primary GPU fields, Parameter retiming remained `1x`, and Temperature
substeps Auto therefore resolved to one. Time scale `64x` changed only how many
fixed-dt steps were requested per wall second.

The short `64x` run reached compact-diagnostic step 10,688 with no non-finite or
browser errors. The corresponding `1x` smoke reached step 10,030 in 167.6
seconds at 60.0 display FPS and 60.0 physical steps/s. The nearest samples were
steps 9,664 and 10,030: maximum interface height was identical at `0.1626`,
phase-average temperature differed by `-0.0015`, maximum speed by `-0.00152`,
and phase-mass drift by `4.6e-6`. Neck width differed by `-0.0274`; the samples
were 366 steps apart. This bounded comparison found no large Time-scale-induced
change in early growth, while avoiding a claim of bit-identical trajectories.
The x1 startup minima were 34.0 display FPS and 53.9 steps/s; both p05 values
were 59.9, so the sustained playable interval met the 55 threshold while the
one-sample startup dip remains visible in the report.

The full `64x` run completed 1,800.012 wall seconds and sampled through step
1,485,245. Compact events were:

| Event                                | Wall time | Simulation step | Key diagnostic                                  |
| ------------------------------------ | --------: | --------------: | ----------------------------------------------- |
| Neck below 95% row width             |     6.1 s |           5,568 | neck `0.9023`                                   |
| Interface rise by at least two cells |    10.1 s |           9,664 | height `0.1626`                                 |
| Three-sample complete separation     |   522.0 s |         434,240 | separation y `0.4067`, detached mass `47968.35` |
| Further one-cell upward motion       |   523.0 s |         435,264 | height `0.9966`, detached mass `47503.62`       |
| First reconnection                   |   706.7 s |         586,560 | separation absent                               |
| First accepted redetachment          |   745.1 s |         618,304 | separation y `0.0913`, detached mass `8901.91`  |

The separation condition persisted for a longest run of 1,047 samples. One
reconnection and one later three-sample redetachment were measured. This does
not prove indefinite cycling or a complete cool/sink/reheat/rise cycle. At the
first accepted separation the highest Wax was already near the top boundary;
the required post-separation rise was one additional Normal cell, so this is a
minimal mechanical rise confirmation rather than a large free-flight distance.

The accelerated workload could not sustain its requested 3,840 steps/s. Across
the run display FPS reached a minimum of `1.0` with p05 `6.3`; submitted physical
steps/s ranged from `66.2` to `2341.5` with p05 `807.4`. GPU solver step time was
`0.39` ms minimum, `1.27` ms p95, and `1.46` ms maximum. The application kept
the fixed timestep and coefficients unchanged. Normal `1x`, rather than the
accelerated diagnostic presentation, is the playable path and held 60 FPS.

No compact non-finite value, console error, page error, failed request, or
WebGPU validation error occurred. Maximum speed was `0.1681`; phase spanned
`[0, 1.005778]` and temperature `[0, 1.000061]`. However phase-mass drift ranged
from `-1.011e-2` to `+2.300e-2`, ended at `+2.074e-2`, and was already
`-2.144e-3` at accepted separation. The UI correctly ended in `Fail` despite
finite fields. No compensating threshold was invented: product mass-drift
acceptance remains undefined, and the temporary mode-2 wall flux is not a
strict mass-conserving boundary.

Pause, exact single step, resume, live Time scale change without state reset,
Heat/Cool pointer tools, `Reset state only` with parameter preservation, and
`Reset parameters & state` with default restoration all passed on the Normal
default recipe. The finite default did not trigger automatic non-finite stop;
that failure path remains covered by the focused diagnostic/report tests rather
than by deliberately destabilizing this recipe.

**Historical verdict: Playable Phase 3 checkpoint, not Phase 3 Complete.** The flat layer,
unassisted natural separation, subsequent upward movement, finite-through-rise
state, reproducible `64x` path, Normal `1x` playability, and measured performance
requirements were demonstrated for that implementation. Completion was blocked
by large long-run phase-mass drift and the absence of a defined accepted drift
limit. The temporary mode-2 wall flux has now been replaced, so this historical
run does not by itself qualify the current implementation for Phase 3 exit.

The reported heater-bridge state was not reproduced as a deterministic case in
this checkpoint. Falling-Wax reattachment, removal of a long-lived heater
cavity, and subsequent natural reheating/detachment therefore remain
unverified. No bridge removal, hidden adhesion, forced merge, or pre-shaped
Phase 3 default was introduced to manufacture that result.

## Fixed simulation viewport and scrolling controls

On desktop, the application shell and left simulation stage are fixed to the
browser viewport height. Document scrolling is disabled; only the right control
panel has vertical overflow. A 1440 x 1000 Playwright check measured the stage
from y `0` to `1000`, body client and scroll height both `1000`, and a right
panel client height of `1000` with scroll height `3320`. Scrolling the panel to
500 pixels left the stage rectangle unchanged. On narrow screens the fixed
viewport is divided into a 45% stage row and 55% independently scrolling panel
row so the simulation remains visible.

The canvas itself preserves the active simulation grid aspect ratio instead of
stretching to the complete stage width. Phase 3 Low and Normal are both 1:2, so
the canvas is centered with side gutters when the stage is wider than that
ratio and remains fully contained within the viewport.

The five-minute comparison showed that damping works mechanically but also
changes the thermal trajectory. Candidate F at `tau = 1.5` reduced the
five-minute centroid rise from Candidate D's 4.524 cells to 4.046 cells and
reduced maximum speed from `3.267e-2` to `2.679e-2`. At `tau = 2.0`, the rise
fell further to 3.700 cells and maximum speed to `2.210e-2`, but the wax-like
temperature increased to `0.6845` instead of Candidate D's `0.6425` because
weaker advection also reduced thermal mixing.

The 15-minute `tau = 1.5` run confirmed the tradeoff. It remained finite and
bounded for 54,028 steps with worst mass drift `4.104e-5`, but cooling through
the density crossover was delayed to 353 seconds and the highest centroid was
delayed to 741 seconds. Its peak rise increased to 12.406 cells and it recovered
only 1.240 cells by the end. Raising wax relaxation time therefore does not
shorten heater return; `tau = 1.1` was the provisional default for that
historical comparison. The control is retained as an explicit numerical
sandbox parameter, while Candidate F is rejected for the default cycle.

## Side-wall initial-layout exploration

The explicit `layout=side` route moves the liquid-motion pool and its matching
bottom heater away from the center without changing the thermal, phase-field,
capillary, or momentum equations. `layout=side-near` retains the first trial at
31.25% domain width; the current side candidate uses 37.5%. Both use a 45%
heater width so the heater remains aligned beneath the radius-55 pool. The
central default remains unchanged.

Candidate G at 31.25% reduced the diffuse-interface-to-wall distance from about
73 to 25 cells. In five minutes it never heated through the density crossover:
maximum wax-like temperature was `0.5804`, maximum rise was only 0.162 cells,
and final temperature was `0.4592`. This placement is too strongly cooled for
a visible buoyant cycle.

Candidate H at 37.5% increased the interface-to-wall distance to about 41
cells. It heated through the crossover after 104 seconds, peaked at `0.6072`,
and cooled back through after 221 seconds, 108 seconds earlier than Candidate
D. Its centroid peaked at `-2.612` cells after about 375 seconds and descended
continuously to `+12.641` cells by 15 minutes. However, temperature continued
falling to `0.3362`, no second heating crossover occurred, and phase-mass drift
grew to `4.700e-4`. Candidate H is rejected: it returns quickly but overcools
and exposes unacceptable phase-wall conservation error. A farther-inboard
candidate must be evaluated separately from a focused wall-flux correction.

The focused correction isolated the wall drift from the thermal cycle. A
stationary, wall-intersecting no-flux droplet reproduced `-9.863e-5` drift in
five minutes with exactly zero velocity. Per-cell compensated f32 phase updates
reduced the same case to `-5.640e-7` without changing the Allen-Cahn flux or
clamping the field. Side-layout candidates must be rerun with this correction;
their earlier temperature and trajectory observations remain useful, but their
mass-drift rejection is no longer representative of the corrected update.

Candidate I (`layout=side-far`) moved the pool and heater to 40.625% domain
width, leaving about 49 cells between the interface and left wall. With side
temperature `0.05`, it heated through the crossover after 92 seconds, peaked
at `0.6178`, cooled back through after 249 seconds, rose 4.186 cells, and
returned 14.251 cells by 15 minutes. It remained overcooled at `0.3301`, but
the compensated update held worst mass drift to `1.199e-6`, confirming the
wall-focused improvement under moving thermal flow.

Side-temperature bracketing at the same placement found `0.20` too warm at
five minutes: the phase remained above the crossover at `0.6185`. Candidate K
used the intermediate side temperature `0.15`. It crossed upward after 90
seconds, peaked at `0.6323`, and cooled through after 299 seconds. In 15 minutes
it rose 5.252 cells and descended 7.198 cells past that peak, satisfying the
first heat-rise-cool-sink reversal with worst mass drift `1.401e-6`.

The 30-minute Candidate K run reached 107,988 physical steps with zero
non-finite or browser errors and worst mass drift `1.300e-6`. Temperature
bottomed at `0.3899` after about 18.6 minutes and reheated to `0.4170`, while
the centroid continued down to `+25.843` cells. It did not reach the second
heating crossover. Candidate K is the best side-layout reversal so far, but
side temperature `0.15` leaves the heater-side thermal equilibrium too cold
for a sustained cycle; it is not promoted to the default.

Raising side temperature alone does not close that gap. At five minutes, the
same side-far configuration ended at `0.6585` with side temperature `0.30` and
`0.6869` at the UI maximum of `0.40`; neither had begun cooling through the
density crossover. By comparison, `0.15` crossed downward at about five
minutes but reheated to only `0.4170` after 30 minutes. All bracketing runs
remained finite with phase-mass drift below `1.0e-6` at five minutes. The
effective side temperature therefore cannot independently provide both timely
cooling aloft and heater-side equilibrium above the crossover. The next
candidate should separate carrier and wax-like thermal diffusivity, a physical
material distinction already anticipated by the design, rather than adding a
scripted thermal cycle.

## Phase-dependent thermal diffusion

Carrier and wax-like thermal diffusivity are now independent bounded numerical
controls over `[0.005, 0.2]`. The provisional defaults are carrier `0.02` and
Wax `0.10`. The controls represent effective lattice diffusivities;
they do not claim separately calibrated thermal conductivity or volumetric heat
capacity for a three-dimensional lamp.

The temperature pass interpolates cell diffusivity from the continuous phase
field, then uses the arithmetic mean of the two adjacent cell values at every
face. The diffusion term is evaluated as the divergence of those face fluxes.
This makes flux across a shared face equal and opposite and preserves mean
temperature on a periodic domain. The explicit stability check is governed by
the larger material diffusivity. CPU reference tests verify equivalence to the
constant-diffusivity stencil for uniform material, mean conservation across a
discontinuous phase field, phase bounds, and the maximum-diffusivity stability
limit.

Headless Playwright verified the new GPU bind-group path and live controls with
carrier diffusivity `0.04` and wax diffusivity `0.12`: 59.9 submitted steps/s,
0.13 ms reported GPU time per step, zero non-finite cells, and no console,
page, request, or WebGPU errors. The change adds no pass or per-cell GPU field.

Candidate L retained Candidate K's side-far geometry, side temperature `0.15`,
45% heater width, `3e-4` buoyancy, carrier diffusivity `0.08`, and wax
relaxation time `1.1`, while raising only wax diffusivity to `0.20`. It heated
through the density crossover after 58.5 seconds and peaked at `0.6431`, but
did not cool back through within five minutes; final temperature was `0.6135`.
The run completed 18,020 steps at 60.0 submitted steps/s with 0.13 ms reported
GPU step time, zero non-finite cells, worst phase-mass drift `9.958e-7`, and no
browser errors. Faster wax diffusion strengthened heater-to-wax heat transfer
as well as cooling and therefore did not shorten heater return. Candidate L is
rejected for the sustained default, while the independent control and
conservative formulation are retained.

## Finite thermal-boundary response

The Phase 3 temperature pass exposes independent heater and cooling response
times over `[0, 600]` lattice-time units. After advection and diffusion, a
boundary cell is relaxed toward its configured reservoir temperature by
`1 - exp(-dt / tau)`. Response time `0` selects the limiting fixed-temperature
boundary and exactly preserves the previous default. Larger response times
weaken heat exchange. This replaces the original per-step coupling control so
that changing the solver timestep does not change the boundary's exponential
response timescale.

The heater response applies only to the configured bottom segment. Cooling
response applies to the top, side walls, and the non-heater portion of the
bottom wall. These are lattice-time numerical controls, not calibrated SI
heat-transfer coefficients. They remain constant throughout a run and do not
script a heating cycle. CPU tests cover the exponential conversion at multiple
timesteps, the fixed-temperature limit, interpolation, bounds, and localized
boundary targets. Playwright verified both live controls together with pause,
single-step, and pointer heat/cool operations. The current Phase 3 GPU path uses
six baseline passes per step and 12 MiB of primary Low-tier fields.

Candidate M first widened Candidate K's fixed-temperature heater from 45% to
80% with fixed-temperature boundaries. It heated through the density
crossover after 77.8 seconds, peaked at `0.6906`, and remained at `0.6622`
after five minutes without cooling through the crossover. Wider contact alone
is therefore rejected as excessive heating.

Candidate O retained Candidate K's 45% heater and used the former per-step
cooling coupling `0.90`. Its five-minute trajectory remained effectively
identical to the fixed-temperature boundary: it heated through after 88.9
seconds, peaked at `0.6324`, cooled through after 298.0 seconds, and ended at
`0.5956`. This historical run predates response-time parameterization.

Candidate P used the former cooling coupling `0.05`, equivalent to response
time `-1 / log(0.95) = 19.50` at `dt = 1`, while retaining a fixed-temperature
heater, carrier and wax diffusivity `0.08`, side temperature `0.15`, 45% heater
width, `3e-4` buoyancy, wax relaxation time `1.1`, and the side-far layout. In
five minutes it peaked at `0.6391` and remained just above the density crossover
at `0.6068`. The 15-minute run then heated through after 86.9 seconds, cooled
through after 311.1 seconds, reached its highest centroid at `-5.768` cells
after 562.5 seconds, and recovered 5.956 cells downward. It completed 54,028
steps with final temperature `0.4143`, maximum speed `2.337e-2`, worst
phase-mass drift `1.401e-6`, zero non-finite cells, and no browser errors.

Candidate P passes the first heat-rise-cool-sink reversal, but the final
temperature improves on Candidate K's 15-minute `0.4032` by only `0.0111` and
does not reheat through the crossover. It is not promoted to the sustained
default.

Candidate Q used the new response-time parameter with a fixed heater and
cooling response time `100`. It heated through after 83.8 seconds, peaked at
`0.6562`, and remained at `0.6392` after five minutes without cooling through
the crossover. It completed 18,021 steps at 59.9 steps/s with 0.13 ms reported
GPU step time, maximum speed `2.224e-2`, worst mass drift `9.958e-7`, zero
non-finite cells, and no browser errors.

The 15-minute Candidate Q extension heated through after 83.6 seconds, peaked
at `0.6561`, cooled through after 352.6 seconds, and reached its highest
centroid at `-7.848` cells after 705.6 seconds. It then recovered 2.139 cells
downward over a longest run of 100 samples. The run completed 54,026 steps
with final temperature `0.4447`, maximum speed `2.324e-2`, worst mass drift
`1.604e-6`, zero non-finite cells, and no browser errors. Submitted simulation
rate remained at least 59.9 steps/s and reported GPU step time was 0.13 ms.

Candidate Q satisfies the thermal and motion parts of the first reversal and
raises final temperature by `0.0101` over Candidate S. Its formal analyzer
result remains false because one display-only sample at 405 seconds fell to
52.2 FPS, below the all-samples 55 FPS threshold; submitted steps remained
59.9/s in that sample and every other display sample met the threshold. The
acceptance rule is not relaxed for this result. The minimum temperature still
occurs at the final sample and no second heating crossover is present.

An independent 15-minute repeat reproduced the physical trajectory: heating
through at 83.6 seconds, cooling through at 352.6 seconds, highest centroid
`-7.840` cells at 706.8 seconds, 2.146 cells downward recovery, and final
temperature `0.4447`. It completed 54,022 steps with worst mass drift
`1.503e-6`, zero non-finite cells, and no browser errors. Formal performance
again failed, this time from two display-only samples at 53.9 and 43.9 FPS.
Both samples retained 59.9 submitted steps/s and 0.13 ms reported GPU step
time. Because the all-samples display threshold failed in two independent
runs, Candidate Q is not promoted. The response-time `130` run proceeds only
as an upper-bound physics exploration; it does not bypass or change the failed
formal performance result.

The phase-cycle analyzer now reports minimum, first percentile, fifth
percentile, and below-threshold sample count separately for display FPS and
submitted simulation steps. The existing all-samples acceptance expression is
unchanged; the additional statistics distinguish presentation scheduling
outliers from simulation-throughput loss without changing a result to pass.

Candidate T raised cooling response time to `130`. In 15 minutes it heated
through after 83.8 seconds, peaked at `0.6609`, cooled through after 365.5
seconds, and reached its highest centroid at `-8.797` cells after 757.7
seconds. It recovered 1.159 cells downward with a longest run of 49 samples
and ended at temperature `0.4561`. The run completed 54,029 steps with maximum
speed `2.342e-2`, worst mass drift `1.706e-6`, zero non-finite cells, and no
browser errors.

Candidate T satisfies the thermal and motion parts of the first reversal and
raises final temperature by `0.0114` over Candidate Q, but only 142 seconds
remain after its highest point in the 15-minute window. Formal performance is
false because three display samples fell below 55 FPS, with a minimum of 44.5;
display p1 and p5 remained 59.9 FPS. Submitted simulation steps had minimum,
p1, and p5 of 59.9/s with zero below-threshold samples. The minimum temperature
still occurs at the final sample and no second heating crossover is present.
Response time `130` is therefore not promoted, although it has not yet crossed
the physics-only upper bound for a first reversal.

Candidate R selected cooling response time `40` inside that bracket. Its
five-minute screen heated through after 85.6 seconds, peaked at `0.6444`, and
cooled to `0.6167`, clearly descending but still above the crossover. The
independent 15-minute run cooled through after 323.1 seconds, reached its
highest centroid at `-6.258` cells after 599.8 seconds, and recovered 4.823
cells downward by the end. It completed 54,028 steps with final temperature
`0.4236`, maximum speed `2.272e-2`, worst mass drift `1.300e-6`, zero
non-finite cells, 59.9 submitted steps/s, 0.13 ms reported GPU step time, and
no browser errors.

Candidate R passes the first heat-rise-cool-sink reversal. Its 15-minute final
temperature is `0.0093` above Candidate P and `0.0204` above Candidate K, but
the minimum still occurs at the final sample and no second heating crossover
is present. It is the best temperature-retaining first-reversal candidate so
far, but it is not yet a sustained-cycle result.

Candidate S raised cooling response time to `70`. In 15 minutes it heated
through after 84.8 seconds, peaked at `0.6509`, cooled through after 338.8
seconds, and reached its highest centroid at `-7.013` cells after 651.8
seconds. It then recovered 3.361 cells downward over a longest run of 155
samples. The run completed 54,030 steps with final temperature `0.4346`,
maximum speed `2.301e-2`, worst mass drift `1.503e-6`, zero non-finite cells,
59.9 submitted steps/s, 0.13 ms reported GPU step time, and no browser errors.

Candidate S passes the first reversal and raises the 15-minute final
temperature by `0.0110` over Candidate R. The tradeoff is a 52-second later
highest point and 1.462 cells less downward recovery. Its minimum temperature
still occurs at the final sample and it does not reheat through the crossover.
It is the current temperature-retaining first-reversal upper candidate, not a
sustained-cycle acceptance result.

## Supported grid tier

The phase-field solver accepts a runtime grid size instead of allocating and
dispatching against hard-coded constants, but only the `256 x 512` Low tier is
currently supported and selectable. The former `?quality=normal` path selecting
`512 x 1024` is removed; Normal and higher tiers are deferred as future work.
Initial geometry is scaled with the grid so the same normalized geometry is
represented, and the horizontal-layer initialization scales Allen–Cahn
interface width as a domain-height fraction, as documented above.

## Fixed-step time scale

Phase 3 exposes a Numerical/Sandbox Time scale with choices `0.25x`, `0.5x`,
`1x`, `2x`, `4x`, `8x`, `16x`, `32x`, and `64x`; `1x` is the default. It is an
execution-rate parameter suitable for a future numerical recipe section, but
no standalone storage format is introduced before the recipe codec exists.

The lattice solver timestep remains exactly `1 / 60` for every choice. WGSL
uniforms, pass order, thermal diffusivity, buoyancy, relaxation times, surface
tension, and Allen–Cahn parameters are unchanged. The clock computes:

```text
scaledElapsed = min(max(wallElapsed, 0), 0.1 seconds) * timeScale
accumulator += scaledElapsed
availableSteps = floor(accumulator / (1 / 60 second))
stepCount = min(availableSteps, 128)
```

All selected steps are encoded into the existing compute pass and submitted in
the same command buffer when practical. If the 128-step cap is reached, backlog
is reduced to at most one fixed step so a suspended tab cannot accumulate
unbounded catch-up work. `64x` normally needs about 64 steps per 60 Hz frame or
128 per 30 Hz frame. This scheduling ceiling does not guarantee GPU throughput.

Changing time scale resets the wall-clock accumulator without resetting phase,
temperature, momentum, or simulation-step count. Pause returns zero automatic
steps at every scale and keeps rendering/diagnostics active. Single-step while
paused is exactly one fixed step. Resume resets accumulated stopped time, and a
pending single step is a boolean request rather than a scale-dependent count.
A full parameter-and-state reset reloads the default `1x` setting.

The Simulation controls distinguish two reset operations. `Reset state only`
rewrites phase, temperature, momentum distributions, and phase compensation to
the selected case's initial fields, resets the simulation step and compact
diagnostic baselines, and clears wall-clock backlog. It preserves every live
thermal/material parameter, Time scale, and Pause state. `Reset parameters &
state` reloads the page and therefore restores parameters from the current URL
or their defaults.

Diagnostics separately display presentation FPS, submitted physical steps/s,
selected time scale, target physical steps/s (`60 * scale`), GPU time per fixed
step, and timestamp-derived GPU capacity steps/s. Timestamp measurement covers
only the multi-step compute pass and divides its duration by the actual nonzero
step count; diagnostic reduction and render passes are outside that interval.
Three consecutive half-second samples below 90% of target trigger:

```text
Requested simulation speed cannot be sustained. Physical timestep and
parameters remain unchanged.
```

Pause suppresses this warning. A GPU shortfall never changes timestep,
parameters, recipe, quality, or recording behavior silently. Stability and
trajectory comparisons across scales must use equal simulation step/time, not
equal wall-clock duration.

## Temperature transport substeps and observation-only CFL diagnostics

The former local velocity limiter was removed because it made temperature
transport diverge artificially from the velocity used by LBM. Thermal CFL
diagnostics are now observation-only: their GPU prepass writes compact
statistics but no phase, temperature, distribution, velocity, or scale field.
Turning diagnostics on or off therefore cannot change the trajectory.

For each fixed physical step, temperature is advanced `N` times with
`dtTemperature = dtPhysical / N`, then collision, streaming, and conservative
Allen-Cahn each run once. Auto mode uses the applied retiming multiplier;
Manual supports 1, 2, 4, 8, 16, 32, and 64. Boundary response uses
`1 - exp(-dtTemperature / responseTime)` on every substep, preserving the
composed response over the full physical step. Retimed thermal diffusivities
are not divided or otherwise altered.

The observation prepass reports raw diffusion, advection, and total CFL using
the physical dt, effective total CFL `raw / N`, cells above the target before
and after substeps, and `ceil(rawMax / target)` required substeps. Non-finite
inputs and temperature samples are counted separately; extrema are unavailable
when no finite samples exist. No temperature clamp is performed.

Per-step dispatch count is `N + 3`, plus one optional diagnostic dispatch.
The prepass uses the existing bounded compact readback path and does not add a
full-field CPU readback. Recipe version 4 stores the boundary model,
diagnostics enabled/target, and
Auto/Manual substep settings. Legacy version 2 guard-On migrates to diagnostics
On plus Auto; it never re-enables the removed limiter.

Low-tier headless Chrome measurements on 2026-08-22 used retiming `2x` for
Manual rows (except the `1x` baseline) and Time scale `1x`:

| Temperature N | Display FPS | Physical steps/s | GPU ms/physical step | Passes/step | Field memory |
| ------------: | ----------: | ---------------: | -------------------: | ----------: | -----------: |
|             1 |        60.0 |             60.0 |                 0.13 |           4 |       12 MiB |
|             2 |        59.9 |             59.9 |                 0.20 |           5 |       12 MiB |
|             4 |        59.9 |             59.9 |                 0.26 |           7 |       12 MiB |
|             8 |        59.9 |             59.9 |                 0.33 |          11 |       12 MiB |

At retiming `2x`, Auto `N=2`, observation reported raw diffusion/advection/
total CFL `0.800 / 0.011 / 0.810` and effective total `0.405`. An accelerated
wall-clock run reached physical step 10,516 with zero non-finite cells,
temperature range `0..1`, and maximum speed `0.1015 lu/step`; this clears the
former step-10,313 immediate failure but is not a long-term stability claim.

## Experimental parameter retiming

Parameter retiming is an explicit Experimental / Numerical / Sandbox control,
separate from the fixed-step Time scale above. It changes coefficients used by
each fixed solver step and does not execute additional steps. It is an
approximate instability/exploration tool: it does not promise an `N`-times
trajectory, dynamic similarity, or event times scaled by `1 / N`. The default
and Physical recipe remain at `1x`.

The UI accepts only `1x`, `2x`, `4x`, `8x`, `16x`, `32x`, and `64x`. For a
selected `N`, a pure CPU function derives the GPU-facing values from unchanged
base controls on every application:

```text
tauCarrier' = 0.5 + N * (tauCarrier - 0.5)
tauWax' = 0.5 + N * (tauWax - 0.5)
alphaCarrier' = N * alphaCarrier
alphaWax' = N * alphaWax
mobility' = N * mobility
buoyancy' = N^2 * buoyancy
surfaceTension' = N^2 * surfaceTension
heaterResponse' = heaterResponse / N
coolingResponse' = coolingResponse / N
```

A fixed response encoded as zero remains exactly zero. Solver timestep,
FixedStepClock, grid and dispatch count, interface width, density/temperature
curves, reference density, expansion coefficients, boundary temperatures and
geometry, layer geometry and mass, contact angle, Time scale, and pointer-tool
parameters are unchanged. The internal base mobility is `0.1` and is shown in
the comparison table even though it has no ordinary slider.

Normal DOM and solver validation still constrain base values. Derived values
are checked only for finiteness and float32 representability; ordinary upper
bounds are intentionally warning thresholds rather than clamps. The UI lists
thermal-diffusion, mobility, LBM relaxation, buoyancy, and surface-tension
range violations independently. It also warns when Time scale and retiming are
both above `1x`, without presenting their product as an exact speed.

Changing the selection only previews derived values. `Apply retiming & reset
state` commits the multiplier, recreates the initial phase and temperature,
and resets momentum/distributions while preserving all base controls. This
prevents a coefficient change from being silently applied to an incompatible
live state. `Reset state only` retains the applied multiplier; the full reset
reload restores base defaults and `1x`. Repeated selections never accumulate,
and `2x -> 64x -> 1x` returns exactly to the original base.

The existing compact reduction now includes temperature extrema in addition

## Semi-Lagrangian temperature transport (performance experiment)

Phase 3 adds a second temperature transport scheme behind the
`Temperature transport scheme` Numerical / Sandbox control. `Upwind —
Canonical` is the default and keeps the existing conservative upwind pass with
Auto substeps equal to the parameter-retiming multiplier. `Semi-Lagrangian —
Experimental` is an opt-in performance experiment; it never replaces the
canonical path and old recipes always migrate to Upwind.

The experimental pass uses a one-shot Semi-Lagrangian update per temperature
substep. For each arrival-cell center `x` it backtraces

```text
x_d = x - u(x) * dt_sub
```

with the same f32 velocity reconstruction as the canonical pass (also under
f16 D2Q9 storage, which is converted to f32 immediately after load), samples
the departure temperature by bilinear interpolation, and adds the
departure-point diffusion:

```text
T^(n+1)(x) = T^n(x_d) + dt_sub * div(alpha grad(T^n))(x_d).
```

Departure-point diffusion reuses the five-point face-diffusivity convention of
the Upwind pass (arithmetic face averages of phase-interpolated diffusivity),
sampling temperature and phase at `x_d`, `x_d ± x`, and `x_d ± y`. Periodic
validation cases wrap the departure point; physical walls clamp it to the
valid cell-center region, and the arrival-cell heater, top cooling, side
cooling, and response-time coupling are unchanged. No temperature clamp is
added and non-finite values are not hidden.

Semi-Lagrangian Auto substeps depend only on the diffusion CFL:

```text
requiredSubsteps = max(1, ceil(rawDiffusionCfl / target))
rawDiffusionCfl = 4 * max(alphaCarrier', alphaWax')
```

Advection CFL never increases the Auto substep count. The advection CFL
remains an observational stability indicator, while the maximum backtrace
distance (per sample and lifetime) is reported as an accuracy diagnostic, with
wall-clipped and periodic-wrapped departure counts and a non-finite velocity
count. Manual substeps are still available and warn when they leave the
per-substep diffusion CFL above the target.

The scheme is non-conservative and numerically diffusive because of bilinear
interpolation, and it is not claimed to be physically equivalent or more
accurate than Upwind. The performance goal is a single temperature dispatch
per fixed step at `2x` retiming (`Upwind` uses two), but the extra bilinear
samples can offset the dispatch saving, so GPU ms/fixed step must be measured
rather than inferred from pass count. Recipe version 8 serializes
`temperatureTransportScheme`; versions 1 through 7 migrate to Upwind.

### Human perceptual comparison checklist

Both schemes are playable side by side by reloading the same recipe with
`Temperature transport scheme` set to Upwind or Semi-Lagrangian and pressing
`Reset state only` for the same initial state. The final adoption decision is
a human perceptual judgement, not a trajectory or pixel match. Compare:

- heated Wax rise speed;
- mushroom-shape formation;
- neck thinness and how it breaks;
- left-right wobble;
- blob roundness;
- fragmentation into small pieces;
- whether temperature gradients look unnaturally blurred;
- whether buoyancy appears weakened;
- post-detachment rise speed;
- top cooling and descent;
- bottom reconnection;
- bottom Wax film maintenance;
- whether motion feels too sticky, too slippery, or over-damped.

Short machine measurements are limited to performance and immediate
instability. A different numerical trajectory is not itself a failure. Reject
the scheme if it visibly smooths temperature, weakens buoyancy, stops
circulation, or collapses shapes. Keep it as Experimental if performance
improves and perception is equivalent or better; do not promote it to the
canonical default without human approval.

to phase extrema, phase mass, maximum speed, and non-finite count. On the first
non-finite result the solver automatically pauses without resetting or
clamping. The UI retains a JSON-like experiment record containing multiplier,
base and derived parameters, detection step, non-finite count, maximum speed,
phase and temperature ranges, phase-mass drift, and latest presentation/step
rates. WebGPU device loss remains a separate unrecoverable-device message.
Future recipe serialization must store the base and multiplier, never derived
values as the source of truth.

The phase-dependent collision shader reads both relaxation times from
`MaterialUniforms`; it does not read the legacy-compatible `relaxationTime`
member in `FlowUniforms`. A previous implementation wrote the retimed carrier
value only to that unused FlowUniforms member while leaving the authoritative
material carrier value fixed at `0.8`. Uniform construction is now a pure CPU
operation shared by GPU buffer writes and the failure-report snapshot. Liquid
Motion therefore writes the float32-resolved retimed carrier and Wax relaxation
times, thermal diffusivities, buoyancy, surface tension, mobility, and boundary
response times through one path. Explicit validation scenarios preserve their
pre-existing carrier `tau = 0.8` baseline.

Retimed experiments at `2x` and above request the compact diagnostic reduction
every 64 simulation steps, independent of display FPS; a pending asynchronous
readback is never duplicated. The `1x` path retains the normal 30-display-frame
cadence. The expanded reduction classifies phase, temperature, any of the nine
D2Q9 distributions, and derived speed independently, reports finite sample
counts, and retains the last healthy diagnostic step and ranges. If a field has
no finite samples, its range is JSON `null` rather than the internal
`[3e38, -3e38]` reduction sentinels. These observations identify where failure
first appears without asserting a cause such as timestep size or heat
diffusion.

The 2026-08-22 Low-tier headless Chrome regression run observed `1x` through
diagnostic step 93 and `2x` through step 256 with zero non-finite cells and no
console, page, request, or WebGPU validation errors. The `2x` UI/GPU parameter
path was carrier/Wax `tau = 1.5/2.5`, carrier/Wax diffusivity `0.04/0.2`,
buoyancy `0.006`, surface tension `0.08`, and mobility `0.2`; the LBM,
buoyancy, and surface-tension warnings remained visible. This short result is
not a stability guarantee. A separate `64x` diagnostic exercise retained a
healthy step-0 sample and detected the first abnormal sample at step 64. All
131,072 Low-tier cells were non-finite in each field category by then, so phase
and temperature ranges were correctly reported as `null` with zero finite
samples instead of sentinel extrema. This establishes the failure-report path,
not the numerical cause of the failure.

Before the corrected uniform and diagnostic paths, a short Low-tier headless
Chrome smoke verified that `1x` was an identity,
`2x` initialized and advanced with the displayed derived values, and the
Time-scale-plus-retiming warning appeared when both controls were `2x`. The
`64x` preview and applied table retained the deliberately out-of-range values
carrier/Wax `alpha = 1.28/6.4`, `buoyancy = 6.144`, surface tension `81.92`,
carrier `tau = 32.5`, Wax `tau = 64.5`, and mobility `6.4`; none were clamped.
This candidate became non-finite at step 32 (92,109 cells in the first detected
sample) and automatically paused. The retained snapshot recorded maximum speed
about `4.92e-1`, temperature range `[0.55, 0.55]`, and phase-mass drift `-1`.
A state reset followed by applying `1x` restored the exact base table and zero
non-finite cells. No console, page, request, or WebGPU validation errors were
observed. This deliberately demonstrates a stability boundary, not 64-times
physical speed.

### Time-scale browser measurements

Five-second headless Chrome runs on the development NVIDIA Ampere adapter
produced the following final half-second samples. Every case reported `On
target`, zero non-finite cells, and no console, page, request, or WebGPU
validation errors.

| Tier   | Scale | Display FPS | Submitted steps/s | Target steps/s | GPU ms/step | GPU capacity steps/s |
| ------ | ----: | ----------: | ----------------: | -------------: | ----------: | -------------------: |
| Low    |    1x |        59.9 |              59.9 |             60 |        0.13 |               7629.4 |
| Low    |    2x |        59.9 |             119.9 |            120 |        0.13 |               7629.4 |
| Low    |    4x |        60.0 |             239.8 |            240 |        0.31 |               3212.4 |
| Low    |    8x |        59.9 |             479.5 |            480 |        0.35 |               2886.8 |
| Normal |    1x |        59.9 |              59.9 |             60 |        0.33 |               3051.8 |
| Normal |    2x |        59.9 |             119.9 |            120 |        0.82 |               1220.7 |
| Normal |    4x |        59.9 |             241.7 |            240 |        0.70 |               1419.4 |
| Normal |    8x |        59.9 |             481.5 |            480 |        0.39 |               2543.1 |

After raising the selectable ceiling, five-to-six-second 64x runs used the new
16% default layer and requested 3,840 physical steps/s. Low delivered about
2,302 steps/s at 18.0 display FPS and 0.43 ms/step; Normal delivered about 677
steps/s at 5.3 display FPS and 1.44 ms/step. Both correctly displayed the
sustained-rate warning rather than changing the fixed timestep or recipe.
Their final compact diagnostics reported zero non-finite cells. Low ended with
maximum speed `9.575e-3`, phase range `[0, 1.000128]`, and relative mass drift
`-2.077e-7`; Normal ended with maximum speed `1.588e-2`, phase range
`[0, 1.000338]`, and relative mass drift `-2.445e-6`. Thus 64x is available as
an explicit request but is not sustainable on this development adapter at
either tier.

Timestamp-derived per-step values vary with dispatch batch size, GPU clock
state, and short sampling duration, but remain far above every requested rate;
the reported interval excludes diagnostics and rendering and is divided by the
actual step count. Low worst observed absolute phase-mass drift across the four
runs was `7.223e-7`; Normal worst drift across 1x–4x was `3.749e-6`. All phase
ranges remained within the existing `[-0.0005, 1.0005]` tolerance.

At Normal 8x, the run reached step 2671 in the measured wall-clock interval,
with maximum lattice speed `8.394e-3`, phase range `[0, 1.000297]`, mass drift
`3.488e-7`, and zero non-finite cells. These wall-clock runs cover different
amounts of simulated time and therefore are performance/stability smoke tests,
not trajectory-equivalence comparisons.

The interaction check selected 8x, paused at step 48, remained at step 48 over
two observations, and advanced to exactly step 49 after one single-step action.
Resume, pointer heat/cool, and subsequent return to 1x worked without errors.
A paused reset check changed to 2x before reload and returned to the deterministic
step-zero field at the default 1x.

A pre-wall-energy 30-second headless Playwright run on the development NVIDIA
Ampere adapter confirmed the Normal grid, four passes per physical step, and 44 MiB of primary
GPU-resident fields. It sustained 59.9 display FPS and 59.9 submitted steps/s;
the timestamp query reported 0.33 ms per GPU step. The run ended with zero
non-finite cells and no console, page, failed-request, or WebGPU validation
errors. This exceeds the initial 30 steps/s Normal target on this adapter, but
does not substitute for measurement on the specified RTX 3080 Ti/3090 target.

## Periodic Wax mass projection (wall free-energy)

The per-step bottom-wall Lagrange correction for the wall free-energy boundary
is replaced by a **periodic global mass projection**. This is an Experimental /
Sandbox numerical stabilization, not local conservation, not a
momentum-consistent mass flux, and not bottom adhesion.

- The phase update no longer accumulates a per-cell single global atomic. The
  per-step reset and full-screen correction dispatches are gone, so the normal
  step returns to the four-pass baseline (plus temperature substeps and the
  optional CFL prepass).
- On projection steps only, the updated phase is reduced hierarchically: a
  workgroup-shared partial pass writes per-workgroup partial sums, then a
  series of 64-wide reduction dispatches contract the partial-sum buffer until
  one `(mass, weight)` pair remains in a GPU-resident scalar. Dispatch ordering,
  not in-dispatch global synchronization, provides visibility.
- The projection then computes `M = sum(phi)`, `q = max(0, 4 clamp(phi,0,1)
(1 - clamp(phi,0,1)))`, `W = sum(q)`, and `E = targetWaxMass - M`. When
  `W > epsilon`, every cell receives `deltaPhi = E * q / W`. The weight `q`
  uses the clamped phase only; the transported field itself is never clamped.
  The existing Kahan compensation residual is reused for the correction write.
- The interval is a fixed-simulation-step cadence (`Off`, `8`, or `16`), not a
  render-frame or Time-scale cadence. Wall free-energy defaults to `8`; plain
  Legacy wetting never runs the projection. Named projection paths
  `legacy-projection` and `legacy-projection-bottom-film` keep the geometric
  Legacy wall flux and add the same periodic projection. Parameter retiming and
  the fixed `dt` are unchanged.
- `targetWaxMass` is the discrete total phase mass at initialization or state
  reset. Switching into a projection-enabled path (wall free-energy,
  legacy-projection, or legacy-projection-bottom-film) mid-run re-targets to
  the most recent measured phase mass (or the initial mass if none is available
  yet) to avoid a sudden large correction. Contact-angle and Time-scale changes
  do not re-target.
- The interval is serialized in recipe version 7. Versions 1 through 6 migrate
  to the default `8`-step interval without changing the pre-existing boundary
  or temperature settings.

The compact projection diagnostics (enabled state, interval, target Wax mass,
latest pre-projection mass and error, latest requested correction, projection
count, maximum absolute pre-projection error, last projection step, reduction
dispatches per projection, and average additional dispatches per fixed step)
are folded into the existing low-frequency diagnostics readback; there is no
per-step CPU synchronization and no full-field readback.

This is an explicit trade-off between correction cadence and shape behavior:
coarser intervals reduce average dispatch overhead but allow the mass error to
accumulate between projections, which can visibly perturb the interface. The
default remains `8` unless measurements show `16` is clearly better on Normal.

Measured Normal-tier comparisons (wall free-energy at interval 8, interval 16,
and Off versus Legacy wetting) remain pending on the target hardware. Until
those measurements exist, the wall free-energy path stays labelled Experimental
rather than a validated Physical boundary.

## Assisted bottom Wax film (`legacy-projection-bottom-film`)

An Assisted/Sandbox boundary path keeps a thin Wax film pinned across the full
bottom width while preserving total Wax mass. It is explicitly **not** local
conservation, **not** a momentum-consistent mass flux, **not** a contact-angle
boundary, and **not** bottom adhesion.

- A two-cell **pinned core** (`phi = 1`) is enforced inside the existing phase
  update; no extra full-screen pass is added. Pinned cells reset their Kahan
  compensation residual. Only the phase composition is pinned — the temperature
  and fluid fields are still Wax and still evolve.
- Above the pinned core a **minimum transition film** decays smoothly to zero
  using the same `0.5 * (1 + tanh(2 * (core - d) / W))` profile and the same
  interface-width convention as the flat Wax-layer initialization.
- On each projection step the updated phase is reduced for `M = sum(phi)`,
  the bottom-film deficit `D = sum(max(0, minimum - phi))`, and sign-split
  interface weights `addWeight = q * (1 - clamp(phi))` and
  `removeWeight = q * clamp(phi)`, with the film band excluded.
- Let `E = targetWaxMass - M`. The bottom refill is `D * scale` and the
  interface transfer is `(E - D) * scale`, so their sum equals `E` and the
  post-projection mass returns to the target. A shared scale factor (bounded by
  the measured add/remove interface weight) keeps the bottom refill and
  interface transfer consistent; any unapplied amount is reported as a residual
  and re-measured next projection. Pure phase interiors are never padded and
  the field is never post-clamped.
- The reduction reuses the existing workgroup-shared hierarchical reduction
  with an extended partial-sum entry; no single global atomic is reintroduced,
  no per-step CPU readback is added, and no additional full-screen pass is
  introduced relative to the other projection paths.

The known side effect is that maintaining the bottom film non-locally moves Wax
from the interface (and therefore potentially from floating blobs) to the bottom
wall. This is the cost of the explicit bottom minimum constraint and must be
measured, not assumed, before the mode can be judged.

Browser verification on the development adapter (Low tier, headed Chrome,
flat 16% layer, default parameters) showed the pinned core retained `phi = 1`
with 100% bottom coverage, bounded phase, zero non-finite cells, and no WebGPU
validation errors. Normal-tier comparisons at Time scale x64 and Parameter
retiming x1/x2 remain pending on the target hardware.

As of 2026-08-22 this Assisted path is the provisional Phase 3 default at a
16-step projection cadence. It remains labelled Assisted/Sandbox rather than
Physical, and the long-run mass-drift and Normal-tier implications of using it
as the default remain pending measurement.
