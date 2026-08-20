# Liquid Motion Sandbox

Liquid Motion Sandbox is a browser-side WebGPU experiment for a playable 2D
thermal multiphase-fluid simulation.

The current Phase 0 application is a visible feasibility probe. It runs eight
compute stencil passes per fixed-timestep probe step across two 512 × 1024
RGBA32F GPU buffers, then renders the active field directly without a full CPU
readback. It is representative infrastructure and workload, not yet a fluid
solver.

## Run locally

```sh
npm install
npm run dev
```

Open the displayed local URL in a current desktop browser with WebGPU enabled.
The diagnostics panel reports display FPS, probe steps per second, dispatches
per second, adapter information, and GPU step time when timestamp queries are
available.

## Verify

```sh
npm run format:check
npm run typecheck
npm run build
```

Phase 0 is complete only after the visible probe and measurements have been
recorded on the target RTX 3080 Ti/3090-class hardware.
