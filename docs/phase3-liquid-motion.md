# Phase 3 sustained liquid-motion cycle

This note records the numerical and product decisions established while
building the Phase 3 default cycle. Phase 3 is not complete until the default
recipe produces sustained emergent motion at measured target performance and
the basic controls and direct tools are playable.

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
