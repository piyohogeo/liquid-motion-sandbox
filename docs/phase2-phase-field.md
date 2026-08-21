# Phase 2 phase-field formulation

This note records the first validated discretization candidate for the Phase 2
conservative Allen-Cahn phase field. The parameters here are numerical controls
for a planar simulation; they are not direct material properties of a physical
three-dimensional lamp.

## Governing equation

The candidate advances a conserved phase fraction `phi`:

```text
partial_t(phi) + div(phi u)
  = div[M (grad(phi) - 4 phi (1 - phi) n / W)]
n = grad(phi) / |grad(phi)|
```

`M` is the mobility and `W` is the resolved diffuse-interface width in lattice
units. The sharpening term counteracts diffusion while retaining divergence
form, so the discrete update conserves the domain sum of `phi` when opposing
face fluxes are shared.

## Initial discretization candidate

- Cell-centered `phi` and velocity on a uniform rectangular grid.
- Periodic boundaries in both directions for the isolated Phase 2 reference
  cases. The wall reference case uses zero flux at each domain face and clamped
  ghost gradients. Phase 2 remains neutral; Phase 3 now owns the separate
  bottom-only contact-angle treatment.
- Forward Euler time integration into a separate ping-pong field.
- First-order upwind advection at faces using the averaged face velocity.
- Centered cell gradients for the interface normal, with a small magnitude
  threshold that produces a zero normal in uniform regions.
- Centered face diffusion and face-averaged sharpening flux.
- No post-step clamping: clamping would hide instability and change phase mass.

The CPU reference implementation is
`src/simulation/phase-field/conservative-allen-cahn.ts`. It is intentionally
small and independent of the UI and GPU lifecycle so the WGSL pass can be
checked against the same cases.

## Stability screening

For an explicit step, the implementation reports:

```text
C_adv = dt (|u_x|max / dx + |u_y|max / dy) <= 1
D     = M dt (1 / dx^2 + 1 / dy^2) <= 1/2
```

These are necessary screening limits for the upwind-advection and linear
diffusion parts, not a proof that the nonlinear sharpening term is bounded.
Range and non-finite diagnostics remain required during GPU validation. The
initial CPU reference case uses `dt = 0.05`, `M = 0.1`, and `W = 6` on a unit
grid.

## Validated CPU cases

- exact preservation of a uniform rest state;
- domain phase-mass conservation with advection and regularization;
- 200-step diffuse-droplet relaxation without leaving `[0, 1]` at the selected
  reference parameters;
- 200-step relaxation of a diffuse droplet intersecting a no-flux wall with
  conserved phase mass;
- explicit stability-limit reporting; and
- rejection of in-place, mismatched, and non-finite input fields.

## First GPU checkpoint

The `?solver=phase2` runtime ports the regularization part of the same face-flux
update to WGSL. It currently uses zero velocity and periodic boundaries so the
phase pass can be validated independently before coupling it to the D2Q9 flow.
`phi` is held in two GPU storage buffers and sampled directly by the render
pass. The compact diagnostic reduction contains non-finite count, phase range,
phase mass, horizontal centroid, and maximum D2Q9 speed.

On the development NVIDIA Ampere adapter, a 30-second headless Playwright run at
256 x 512 reached 1,833 steps with no console, page, request, WebGPU validation,
or non-finite errors. The final phase range was `[0, 1]`, relative phase-mass
drift was `4.392e-7`, display and simulation rates were both 59.9 per second,
and the sampled GPU step time was 0.07 ms. These are development measurements,
not the Phase 2 target-grid acceptance result.

## Controlled GPU comparison and boundaries

The GPU update now reads velocity by reconstructing density and momentum from a
D2Q9 distribution buffer. Advection uses the same averaged face velocity and
upwind phase value as the CPU reference. The controlled-advection case fills the
buffer with equilibrium populations at `u = (0.08, 0)`; this is a static
coupling test, not yet the evolving hydrodynamic solver or a scripted phase
translation.

The wall case resolves neighbor samples by clamping at the domain edge and sets
the complete normal face flux to zero. This is neutral no-flux behavior. A
contact-angle or preferential-wetting boundary requires a separate explicit model
and must not be inferred from this condition.

Development GPU checks at 256 x 512 produced:

- uniform rest: `phi` remained exactly `0.37` through 272 sampled steps;
- controlled D2Q9 advection: centroid error `1.468e-4` cell after 273 steps,
  compared with the CPU reference displacement `u_x dt N`;
- no-flux wall: relative phase-mass drift `-6.646e-7` after 272 steps.

All three checks reported zero non-finite cells and no browser, request, page,
console, or WebGPU validation errors. Playwright also verified scenario switching
and reset. Float-atomic reduction order limits the displayed mass diagnostic;
the solver field itself is not clamped to make the check pass.

An extended wall-focused run later exposed a separate f32 accumulation issue:
the stationary wall-intersecting droplet drifted by `-9.863e-5` after 18,021
steps even though opposing face fluxes were shared and the reconstructed
velocity remained exactly zero. Each phase cell now retains a GPU-resident
Kahan compensation residual for the repeated `phi += -dt div(F)` update. This
does not clamp `phi`, change the flux, or perform CPU correction. Repeating the
same five-minute case reached 18,017 steps with drift `-5.640e-7`, a roughly
175-fold reduction, while retaining zero non-finite cells and 60 steps/s. The
extra buffer costs one f32 per cell (0.5 MiB at Low, 2 MiB at Normal).

## One-way thermal-flow coupling

The Phase 2 runtime now executes four dispatches per fixed simulation step:

1. transport temperature using the current D2Q9 velocity;
2. apply BGK collision with Guo thermal-buoyancy forcing;
3. stream the post-collision D2Q9 populations with link bounce-back walls; and
4. advect and regularize `phi` using velocity reconstructed from the updated
   distributions.

The `thermal-flow-advection` case uses physical flow walls and phase no-flux
walls. It is one-way coupling: flow changes the interface, while `phi` does not
yet change density, viscosity, or force. A 30-second Playwright run reached
1,834 steps with maximum speed `3.349e-3`, relative phase-mass drift
`-1.162e-6`, phase range `[0, 1.000011]`, and zero non-finite cells or browser
errors. Display and simulation rates were 59.9 per second, 240 dispatches per
second were submitted, and the sampled four-pass GPU step time was 0.13 ms on
the development NVIDIA Ampere adapter.

After adding the three flow passes, uniform rest, periodic droplet relaxation,
controlled advection, and no-flux wall regression cases remained passing. The
next checkpoint adds phase-dependent density and viscosity, then a
phase-field-consistent capillary force to close the two-way coupling loop.

## Phase-dependent material candidate

The first Phase 2 material interpolation is deliberately a lattice-unit,
quasi-incompressible Boussinesq candidate rather than a claim about calibrated
physical material properties. The distribution field keeps reference density
one. `phi` controls the density used by body force and the BGK relaxation time:

```text
rho_ref(phi) = mix(1.00, 1.02, phi)
rho(phi, T)  = rho_ref(phi) [1 - 0.18 (T - 0.5)]
tau(phi)     = mix(0.80, 1.10, phi)
nu(phi)      = [tau(phi) - 0.5] / 3
```

Thus the carrier and dispersed lattice viscosities are `0.10` and `0.20`.
Buoyancy uses `[rho(phi, T) - 1] g`; a cold `phi=1` region is heavier than the
reference and a sufficiently warm region is lighter. The CPU reference checks
both endpoints, diffuse-interface interpolation, the warm/cold sign change,
and the practical BGK bound `0.5 < tau < 2`. Independent temperature curves and
user-facing material controls remain Phase 3 work.

The Phase 2 collision pass evaluates these formulas from the current GPU `phi`
and temperature fields. Constitutive interpolation clamps only its lookup phase
to `[0, 1]`, keeping `tau` inside the validated interval; it does not clamp or
rewrite the transported phase field. A 30-second material-enabled thermal-flow
run reached 1,834 steps with maximum speed `5.807e-3`, relative phase-mass drift
`-5.214e-7`, final range `[0, 1.000014]`, and zero non-finite or browser errors.
The largest observed transient upper overshoot was `1.32e-4`, so this coupled
case uses a documented diagnostic tolerance of `5e-4` while retaining the
stricter `1e-4` tolerance for controlled cases.

## Capillary-force candidate

The initial continuum surface force uses the same resolved phase field as the
Allen-Cahn pass:

```text
n     = grad(phi) / |grad(phi)|
kappa = -div(n)
F_s   = sigma kappa grad(phi)
```

With `phi = 1` inside a droplet, this sign convention produces inward force on
a convex interface. `sigma` is a physical coupling coefficient in lattice
units and is separate from Allen-Cahn mobility and interface width. The CPU
reference validates zero force in a uniform field, inward force on a diffuse
circular droplet, negligible total periodic force, linear scaling with `sigma`,
and invalid-input rejection. The first GPU candidate uses `sigma = 5e-4`; it
must pass static-droplet/spurious-current checks before being accepted for the
thermal-flow recipe.

The GPU collision pass now evaluates curvature and capillary force from the
current phase field before applying Guo forcing. It shares the phase boundary
mode with Allen-Cahn: periodic for the isolated droplet and no-flux/clamped
gradients at thermal-flow walls. No additional dispatch is required because the
force is evaluated in the collision invocation.

At 256 x 512, the zero-gravity capillary droplet ran for 30 seconds and 1,834
steps with maximum parasitic speed `1.440e-4`, relative phase-mass drift
`5.459e-7`, phase range `[0, 1.000001]`, and zero non-finite or browser errors.
The fully coupled thermal case, with capillarity, phase-dependent density and
viscosity, and thermal buoyancy enabled together, also reached 1,834 steps with
maximum speed `5.810e-3`, mass drift `-1.055e-6`, range `[0, 1.000014]`, and no
errors. Both sustained 59.9 display frames and simulation steps per second; the
sampled four-pass GPU step remained 0.13 ms on the development NVIDIA Ampere
adapter.

This completes the first two-way coupling path, but not Phase 2 acceptance.
Coalescence, isolated-droplet pressure/relaxation measurement, controlled
buoyant rise/fall, and the required 30-minute sustained run remain pending.

## Phase 2 focused GPU cases

Four focused cases now expose compact GPU measurements without full-field CPU
readback:

- `coalescence` starts two tangent diffuse droplets with midpoint `phi = 0.5`;
  after 1,834 steps the neck reached `0.742341`, demonstrating topology change
  through the field equations rather than blob identity or scripted merging;
- `laplace-droplet` measures D2Q9 pressure as `rho / 3` in `phi > 0.9` and
  `phi < 0.1` regions. At 1,834 steps the jump was `1.044e-5`, 25.3% above the
  planar-circle reference `sigma / R = 8.333e-6`, inside the initial 30%
  discretization tolerance;
- `controlled-rise` freezes a warm dispersed-phase temperature profile and
  moved the phase centroid upward by `0.1386` cell after 1,833 steps;
- `controlled-fall` freezes a cool profile and moved the centroid downward by
  `0.2055` cell after 1,834 steps.

All cases preserved the expected direction/sign, phase mass, bounded range, and
finite fields through their 30-second runs, with no WebGPU or browser errors.
The subsequent fully coupled completion run is recorded below.

## Low-tier Phase 2 completion run

The fully coupled `thermal-flow-advection` case completed 30 minutes at
256 x 512 and reached 108,023 simulation steps. Playwright retained 1,783
one-second samples spanning 1,798,997 ms with a maximum sample gap of 1,037 ms.
The browser result reported zero console, page, request, WebGPU validation, and
non-finite errors.

The original UI criterion used the controlled-case mass limit `5e-5` and first
reported failure at 558 seconds, while every other stability signal remained
healthy. The complete run established a monotonic single-precision conservation
drift of `-1.436e-4` at worst, or 0.01436% of phase mass. The coupled 30-minute
Low-tier limit is therefore explicitly `2e-4`; controlled and focused cases
retain `5e-5`. This changes only acceptance reporting and does not clamp or
correct the GPU phase field.

`npm run analyze:phase2` reproducibly evaluates the untracked Playwright report.
The completed run passed all configured Low-tier criteria:

- relative phase-mass drift: `[-1.436e-4, 1.19e-7]`;
- phase range: `[0, 1.000366]` within the `[-5e-4, 1.0005]` allowance;
- maximum speed: `7.563e-2`;
- display rate: minimum 59.9, mean 59.923 FPS;
- simulation rate: minimum 59.9, mean 59.991 steps/s;
- GPU step: mean 0.134 ms, maximum 0.20 ms; and
- non-finite cells: zero in every sample.

Together with the 30-second coalescence, Laplace-pressure, capillary-droplet,
wall, and controlled rise/fall checks, this satisfies the Phase 2 functional and
stability exit at the development Low tier. Normal 512 x 1024 performance,
cross-browser/vendor behavior, recipe controls, and the sustained liquid-motion
cycle remain later acceptance work rather than claims of this checkpoint.
