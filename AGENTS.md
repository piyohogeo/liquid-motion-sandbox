# AGENTS.md

## Mission

Build **Liquid Motion Sandbox**, a playable real-time WebGPU 2D thermal multiphase-fluid sandbox. `DESIGN.md` is the product and architecture source of truth.

Optimize work toward a visible, measurable application. Infrastructure, tests, and abstractions support that goal; they are not substitutes for it.

## Before changing code

1. Read `DESIGN.md` completely.
2. Inspect the current repository state and existing changes.
3. Identify the smallest end-to-end behavior that advances the current phase.
4. State any assumption that changes physics, user-visible behavior, saved formats, or browser support.

Do not discard or overwrite unrelated user changes. Do not perform destructive Git operations unless explicitly requested.

## Default implementation choices

- TypeScript with strict type checking.
- Vite for development and static production builds.
- WGSL and the raw WebGPU API for compute and final rendering.
- Lightweight DOM UI initially. Do not introduce a large framework or 3D engine without a demonstrated need.
- `npm` unless an existing lockfile establishes another package manager.
- Browser-side simulation and capture; no backend or secrets.

Feature-detect WebGPU and optional capabilities. Provide a clear unsupported-browser message instead of silently switching to an unrelated fake simulation.

## Architectural boundaries

Keep these concerns separable:

- GPU/device lifecycle
- Solver and simulation state
- Rendering and visual parameters
- UI/controller state
- Recipe serialization/migration
- Capture/recording
- Diagnostics and benchmarks

The solver must not depend on the UI framework. Visual settings must not mutate physical state. Numerical parameters must not be mislabeled as material properties.

Avoid premature general-purpose engine abstractions. Add an abstraction when at least one current use and one credible near-term use require it.

## Physics rules

- Core motion comes from the coupled thermal two-phase solver, not scripted metaballs or hidden blob forces.
- The initial domain is planar and rectangular. Do not describe its parameters as directly predictive of a 3D lamp.
- Use a fixed simulation timestep independent of rendering FPS.
- Bound catch-up work after tab suspension.
- Keep the initial wax-like phase liquid. Do not add full phase change without a documented decision and validation plan.
- Treat bottom heating as an effective thermal boundary initially; do not add spectral radiative transfer unless the design decision changes.
- Keep Physical, Sandbox, Assisted, and Visual behaviors explicit.
- Any assisted force must be independently switchable, named, visible in the UI, and serialized.

When a numerical formulation is selected, document pass ordering, boundary treatment, force discretization, and relevant stability limits in `DESIGN.md` or a linked technical note.

## Rendering rules

- Render from GPU-resident simulation fields without full per-frame CPU readback.
- Material colors are user-selectable visual parameters.
- Convert UI sRGB colors to linear RGB before interpolation and lighting.
- Derive the visible interface from the continuous `phi` field.
- Use filtered sampling, a visual transition control, and screen-space antialiasing for the `phi = 0.5` contour.
- Do not make the numerical diffuse interface artificially thin merely to sharpen rendering.
- Keep a diagnostic unshaded phase-field view.
- Do not extract CPU boundary polygons each frame unless a later vector/geometry feature requires them.

## Performance discipline

The primary target is the Normal grid at 512 × 1024 on RTX 3080 Ti/3090-class hardware.

Report both:

- display FPS; and
- physical simulation steps per second.

They are not interchangeable. Where available, also report GPU step timing, percentile timing, pass count, resource dimensions, and approximate memory use.

Do not claim a phase or optimization complete without running the relevant measurement. If the target system is unavailable, say that the measurement remains pending and leave a reproducible benchmark path.

Prefer an early representative bandwidth probe over reasoning from nominal GPU FLOPS. Profile before fusing passes or changing resource layouts.

## Validation requirements

For solver changes, run the relevant focused validation case and a playable smoke test. Important cases include:

- uniform rest state;
- thermal diffusion;
- phase-mass conservation;
- isolated-droplet relaxation and Laplace pressure;
- coalescence;
- controlled buoyant rise/fall;
- wall and thermal-boundary behavior;
- non-finite detection; and
- sustained default-recipe operation.

For UI/recipe changes, test round trips, bounds checking, defaults, and old-version decoding where applicable.

For rendering changes, inspect at multiple grid sizes, canvas sizes, and zoom levels. Verify that color changes remain visual-only and that contour thickness is stable enough in screen space.

For capture changes, test repeated start/stop/discard/download cycles, track cleanup, object-URL cleanup, MIME detection, extension matching, and FPS during recording.

## Testing and verification

Before handing off a change:

1. Run formatting, type checking, and relevant automated tests.
2. Build the production bundle.
3. For user-visible work, run or inspect the actual browser application when the environment permits.
4. Record measured results for performance-sensitive work.
5. Report what was verified and what could not be verified.

Do not replace meaningful tests with mocks that only reproduce the implementation. Prefer small analytic/reference cases and end-to-end browser behavior.

## Development sequence

Follow the phases in `DESIGN.md` unless the user changes priorities. In particular, Phase 0 must produce a visible animated WebGPU field and real measurements before a large solver architecture is built.

At the end of each phase, provide the user a playable demo or an explicit reason it cannot yet be played. Avoid long stretches of internal infrastructure work without a visible checkpoint.

## Recipe compatibility

- All shared recipe formats are versioned.
- Decoding is atomic, validated, and bounded before GPU allocation.
- Procedural initialization uses a specified integer PRNG/hash.
- Preserve old decoders or explicit migration fixtures after public URLs exist.
- Shareable visual settings are logically separate from canonical physics parameters even if transported in one payload.
- Never promise bit-identical long-term trajectories across GPU vendors.

## Capture behavior

Use `canvas.captureStream()` plus `MediaRecorder` for the initial real-time recorder. Prefer feature-detected MP4/H.264 and fall back to WebM/VP9 or VP8. Never assume a codec from the browser name alone.

Recording may lower presentation performance, but it must not silently alter the fixed physical timestep or recipe. Display the observed FPS and offer an explicit 30 FPS or lower-quality option when needed.

## Documentation

Update `DESIGN.md` when implementation establishes or changes a durable architectural, numerical, UX, compatibility, or performance decision. Do not rewrite it merely to narrate routine code changes.

Keep comments focused on invariants, numerical intent, GPU synchronization/resource assumptions, and non-obvious browser behavior.

Use the generic project name **Liquid Motion Sandbox**. Avoid branding the application as “LAVA” or “LAVA LAMP”; descriptive references to lava-lamp-like behavior are acceptable where useful.

## Git and handoff

- Keep changes scoped to the requested work.
- Preserve unrelated modifications in a dirty worktree.
- Do not use `git reset --hard`, destructive checkout, or broad deletion.
- Do not create commits, branches, tags, or remote operations unless the user asks.
- Never commit generated recordings, benchmark dumps, build output, credentials, or machine-specific configuration.

A handoff should lead with the working outcome and briefly include:

- files or behavior changed;
- tests/build/browser checks run;
- measured performance when relevant;
- known limitations; and
- the next concrete playable milestone.
