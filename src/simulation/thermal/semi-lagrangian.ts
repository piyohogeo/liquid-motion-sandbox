/**
 * CPU reference for the experimental Semi-Lagrangian temperature transport.
 *
 * The GPU shader uses the same conventions so short focused tests can be
 * written against this reference. Cell centers live at `(x + 0.5, y + 0.5)`
 * with `y` increasing downward, matching the GPU temperature field.
 */
export type SemiLagrangianBoundary = "clamp" | "periodic";

export interface SemiLagrangianGrid {
  width: number;
  height: number;
}

export interface SemiLagrangianStep {
  carrierThermalDiffusivity: number;
  waxThermalDiffusivity: number;
  timestep: number;
}

export interface SemiLagrangianCellInput {
  arrival: { x: number; y: number };
  velocity: { x: number; y: number };
}

const wrapIndex = (value: number, size: number): number => {
  const remainder = value % size;
  return remainder < 0 ? remainder + size : remainder;
};

const clampIndex = (value: number, size: number): number =>
  Math.max(0, Math.min(size - 1, value));

/**
 * Bilinear sample of a cell-centered field at a position in cell-center
 * coordinates. Integer cell centers reproduce the stored value exactly; a
 * half-cell offset averages the four surrounding cells.
 */
export const bilinearSample = (
  field: ArrayLike<number>,
  position: { x: number; y: number },
  grid: SemiLagrangianGrid,
  boundary: SemiLagrangianBoundary,
): number => {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    throw new Error("Bilinear sample position must be finite.");
  }
  if (grid.width <= 0 || grid.height <= 0) {
    throw new Error("Bilinear sampling grid must be non-empty.");
  }
  const sampleX = position.x - 0.5;
  const sampleY = position.y - 0.5;
  const x0 = Math.floor(sampleX);
  const y0 = Math.floor(sampleY);
  const fx = sampleX - x0;
  const fy = sampleY - y0;
  const resolve =
    boundary === "periodic"
      ? wrapIndex
      : (value: number, size: number) => clampIndex(value, size);
  const x0i = resolve(x0, grid.width);
  const x1i = resolve(x0 + 1, grid.width);
  const y0i = resolve(y0, grid.height);
  const y1i = resolve(y0 + 1, grid.height);
  const v00 = field[y0i * grid.width + x0i] ?? 0;
  const v10 = field[y0i * grid.width + x1i] ?? 0;
  const v01 = field[y1i * grid.width + x0i] ?? 0;
  const v11 = field[y1i * grid.width + x1i] ?? 0;
  const top = v00 * (1 - fx) + v10 * fx;
  const bottom = v01 * (1 - fx) + v11 * fx;
  return top * (1 - fy) + bottom * fy;
};

const phaseDependentDiffusivity = (
  phase: number,
  step: SemiLagrangianStep,
): number => {
  const bounded = Math.max(0, Math.min(1, phase));
  return (
    step.carrierThermalDiffusivity +
    (step.waxThermalDiffusivity - step.carrierThermalDiffusivity) * bounded
  );
};

/**
 * One Semi-Lagrangian arrival-cell update:
 *
 * ```text
 * T_new(x) = T^n(x_d) + dt * div(alpha grad(T^n))(x_d)
 * ```
 *
 * with `x_d = x_center - u * dt`. Advection is the backtrace bilinear sample;
 * diffusion uses the same five-point face-diffusivity convention as the
 * canonical upwind pass, evaluated around the departure point. No post-clamp
 * is applied.
 */
export const semiLagrangianTransportedTemperature = (input: {
  temperature: ArrayLike<number>;
  phase: ArrayLike<number>;
  cell: SemiLagrangianCellInput;
  grid: SemiLagrangianGrid;
  boundary: SemiLagrangianBoundary;
  step: SemiLagrangianStep;
}): number => {
  const { temperature, phase, cell, grid, boundary, step } = input;
  const departure = {
    x: cell.arrival.x + 0.5 - cell.velocity.x * step.timestep,
    y: cell.arrival.y + 0.5 - cell.velocity.y * step.timestep,
  };
  const sampleTemperature = (position: { x: number; y: number }): number =>
    bilinearSample(temperature, position, grid, boundary);
  const diffusivityAt = (position: { x: number; y: number }): number =>
    phaseDependentDiffusivity(
      bilinearSample(phase, position, grid, boundary),
      step,
    );
  const center = sampleTemperature(departure);
  const west = sampleTemperature({ x: departure.x - 1, y: departure.y });
  const east = sampleTemperature({ x: departure.x + 1, y: departure.y });
  const north = sampleTemperature({ x: departure.x, y: departure.y - 1 });
  const south = sampleTemperature({ x: departure.x, y: departure.y + 1 });
  const centerDiffusivity = diffusivityAt(departure);
  const westDiffusivity = diffusivityAt({
    x: departure.x - 1,
    y: departure.y,
  });
  const eastDiffusivity = diffusivityAt({
    x: departure.x + 1,
    y: departure.y,
  });
  const northDiffusivity = diffusivityAt({
    x: departure.x,
    y: departure.y - 1,
  });
  const southDiffusivity = diffusivityAt({
    x: departure.x,
    y: departure.y + 1,
  });
  const diffusion =
    0.5 * (centerDiffusivity + westDiffusivity) * (west - center) +
    0.5 * (centerDiffusivity + eastDiffusivity) * (east - center) +
    0.5 * (centerDiffusivity + northDiffusivity) * (north - center) +
    0.5 * (centerDiffusivity + southDiffusivity) * (south - center);
  return center + step.timestep * diffusion;
};
