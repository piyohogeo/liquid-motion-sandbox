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
  ghost gradients; contact-angle wetting remains a later, separate treatment.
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
`phi` is held in two GPU storage buffers, updated by one compute dispatch per
fixed step, and sampled directly by the render pass. Only a 16-byte diagnostic
reduction containing non-finite count, phase range, and phase mass is read back.

On the development NVIDIA Ampere adapter, a 30-second headless Playwright run at
256 x 512 reached 1,833 steps with no console, page, request, WebGPU validation,
or non-finite errors. The final phase range was `[0, 1]`, relative phase-mass
drift was `4.392e-7`, display and simulation rates were both 59.9 per second,
and the sampled GPU step time was 0.07 ms. These are development measurements,
not the Phase 2 target-grid acceptance result.

The next checkpoint adds controlled GPU/CPU comparison cases and phase-field
wall treatment, then connects the phase update to D2Q9 velocity before adding
surface tension and phase-dependent density and viscosity.
