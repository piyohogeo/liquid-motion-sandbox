import {
  bottomWallFreeEnergyNormalGradient,
  bottomWallLegacyNormalGradient,
  conservativeVolumeDistributionWeight,
  validateBottomWettingBoundary,
} from "./bottom-wetting-boundary";

export interface PhaseFieldGrid {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}

export interface ConservativeAllenCahnStep {
  timestep: number;
  mobility: number;
  interfaceWidth: number;
  normalEpsilon?: number;
  boundary?:
    "periodic" | "no-flux" | "bottom-wetting" | "bottom-wall-free-energy";
  bottomContactAngleDegrees?: number;
}

export interface ConservativeAllenCahnFaceFluxInput {
  grid: Pick<PhaseFieldGrid, "width" | "height">;
  boundary: NonNullable<ConservativeAllenCahnStep["boundary"]>;
  a: readonly [number, number];
  b: readonly [number, number];
  faceVelocity: number;
  upwindPhase: number;
  mobility: number;
  phaseGradient: number;
  compressionNormalComponent: number;
}

export const crossesImpermeablePhaseWall = (
  input: Pick<
    ConservativeAllenCahnFaceFluxInput,
    "grid" | "boundary" | "a" | "b"
  >,
): boolean =>
  input.boundary !== "periodic" &&
  input.boundary !== "bottom-wetting" &&
  [...input.a, ...input.b].some((coordinate, index) =>
    index % 2 === 0
      ? coordinate < 0 || coordinate >= input.grid.width
      : coordinate < 0 || coordinate >= input.grid.height,
  ) &&
  !(
    input.boundary === "bottom-wall-free-energy" &&
    (input.a[1] >= input.grid.height || input.b[1] >= input.grid.height)
  );

export const evaluateConservativeAllenCahnFaceFlux = (
  input: Readonly<ConservativeAllenCahnFaceFluxInput>,
): number => {
  if (crossesImpermeablePhaseWall(input)) return 0;
  const values = [
    input.faceVelocity,
    input.upwindPhase,
    input.mobility,
    input.phaseGradient,
    input.compressionNormalComponent,
  ];
  if (values.some((value) => !Number.isFinite(value)) || input.mobility < 0) {
    throw new Error("Conservative Allen-Cahn face flux inputs must be finite.");
  }
  return (
    input.faceVelocity * input.upwindPhase -
    input.mobility * (input.phaseGradient - input.compressionNormalComponent)
  );
};

export interface PhaseFieldStability {
  advectiveCourant: number;
  diffusionNumber: number;
  stable: boolean;
}

export const evaluatePhaseFieldStability = (
  grid: PhaseFieldGrid,
  step: ConservativeAllenCahnStep,
  maximumVelocityX: number,
  maximumVelocityY: number,
): PhaseFieldStability => {
  validateConfiguration(grid, step);
  if (
    !Number.isFinite(maximumVelocityX) ||
    maximumVelocityX < 0 ||
    !Number.isFinite(maximumVelocityY) ||
    maximumVelocityY < 0
  ) {
    throw new Error(
      "Maximum phase-field velocities must be finite and nonnegative.",
    );
  }
  const advectiveCourant =
    step.timestep *
    (maximumVelocityX / grid.cellWidth + maximumVelocityY / grid.cellHeight);
  const diffusionNumber =
    step.mobility *
    step.timestep *
    (1 / (grid.cellWidth * grid.cellWidth) +
      1 / (grid.cellHeight * grid.cellHeight));
  return {
    advectiveCourant,
    diffusionNumber,
    stable: advectiveCourant <= 1 && diffusionNumber <= 0.5,
  };
};

export const advanceConservativeAllenCahn = (
  source: ArrayLike<number>,
  velocityX: ArrayLike<number>,
  velocityY: ArrayLike<number>,
  grid: PhaseFieldGrid,
  step: ConservativeAllenCahnStep,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  validateConfiguration(grid, step);
  const cellCount = grid.width * grid.height;
  if (
    source.length !== cellCount ||
    velocityX.length !== cellCount ||
    velocityY.length !== cellCount ||
    destination.length !== cellCount
  ) {
    throw new Error(
      "Phase and velocity fields must match the configured grid.",
    );
  }
  if (source === destination) {
    throw new Error(
      "Conservative Allen-Cahn updates require ping-pong fields.",
    );
  }

  const epsilon = step.normalEpsilon ?? 1e-9;
  const boundary = step.boundary ?? "periodic";
  const bottomContactAngleDegrees = step.bottomContactAngleDegrees ?? 90;
  if (boundary === "bottom-wetting" || boundary === "bottom-wall-free-energy") {
    validateBottomWettingBoundary({
      contactAngleDegrees: bottomContactAngleDegrees,
      model: boundary === "bottom-wetting" ? "legacy" : "wall-free-energy",
    });
  }
  const phaseAt = (x: number, y: number): number => {
    if (
      (boundary === "bottom-wetting" ||
        boundary === "bottom-wall-free-energy") &&
      y >= grid.height
    ) {
      const wallY = grid.height - 1;
      const wallX = Math.min(grid.width - 1, Math.max(0, x));
      const wallPhase = finiteAt(source, wallY * grid.width + wallX);
      if (boundary === "bottom-wetting") {
        const westX = Math.max(0, wallX - 1);
        const eastX = Math.min(grid.width - 1, wallX + 1);
        const tangentialGradient =
          0.5 *
          (finiteAt(source, wallY * grid.width + eastX) -
            finiteAt(source, wallY * grid.width + westX));
        return (
          wallPhase +
          (y - wallY) *
            bottomWallLegacyNormalGradient(
              tangentialGradient,
              bottomContactAngleDegrees,
            )
        );
      }
      return (
        wallPhase +
        (y - wallY) *
          bottomWallFreeEnergyNormalGradient(
            wallPhase,
            bottomContactAngleDegrees,
            step.interfaceWidth,
          )
      );
    }
    return finiteAt(source, cellIndex(x, y, grid, boundary));
  };
  const normalAt = (x: number, y: number): readonly [number, number] => {
    const gradientX =
      (phaseAt(x + 1, y) - phaseAt(x - 1, y)) / (2 * grid.cellWidth);
    const gradientY =
      (phaseAt(x, y + 1) - phaseAt(x, y - 1)) / (2 * grid.cellHeight);
    const magnitude = Math.hypot(gradientX, gradientY);
    return magnitude > epsilon
      ? [gradientX / magnitude, gradientY / magnitude]
      : [0, 0];
  };
  const compressionAt = (x: number, y: number): number => {
    const phase = phaseAt(x, y);
    return (4 * phase * (1 - phase)) / step.interfaceWidth;
  };

  const xFlux = (leftX: number, rightX: number, y: number): number => {
    const face = {
      grid,
      boundary,
      a: [leftX, y] as const,
      b: [rightX, y] as const,
    };
    if (crossesImpermeablePhaseWall(face)) {
      return evaluateConservativeAllenCahnFaceFlux({
        ...face,
        faceVelocity: velocityX[cellIndex(leftX, y, grid, boundary)] ?? 0,
        upwindPhase: phaseAt(leftX, y),
        mobility: step.mobility,
        phaseGradient: 0,
        compressionNormalComponent: 0,
      });
    }
    const left = cellIndex(leftX, y, grid, boundary);
    const right = cellIndex(rightX, y, grid, boundary);
    const faceVelocity =
      0.5 * (finiteAt(velocityX, left) + finiteAt(velocityX, right));
    const leftPhase = phaseAt(leftX, y);
    const rightPhase = phaseAt(rightX, y);
    const upwindPhase = faceVelocity >= 0 ? leftPhase : rightPhase;
    const gradient = (rightPhase - leftPhase) / grid.cellWidth;
    const leftNormal = normalAt(leftX, y)[0];
    const rightNormal = normalAt(rightX, y)[0];
    const sharpeningAtFace =
      0.25 *
      (compressionAt(leftX, y) + compressionAt(rightX, y)) *
      (leftNormal + rightNormal);
    return evaluateConservativeAllenCahnFaceFlux({
      ...face,
      faceVelocity,
      upwindPhase,
      mobility: step.mobility,
      phaseGradient: gradient,
      compressionNormalComponent: sharpeningAtFace,
    });
  };
  const yFlux = (x: number, topY: number, bottomY: number): number => {
    const face = {
      grid,
      boundary,
      a: [x, topY] as const,
      b: [x, bottomY] as const,
    };
    if (crossesImpermeablePhaseWall(face)) {
      return evaluateConservativeAllenCahnFaceFlux({
        ...face,
        faceVelocity: velocityY[cellIndex(x, topY, grid, boundary)] ?? 0,
        upwindPhase: phaseAt(x, topY),
        mobility: step.mobility,
        phaseGradient: 0,
        compressionNormalComponent: 0,
      });
    }
    const top = cellIndex(x, topY, grid, boundary);
    const bottom = cellIndex(x, bottomY, grid, boundary);
    const crossesBottomWall =
      boundary === "bottom-wall-free-energy" && bottomY >= grid.height;
    const faceVelocity = crossesBottomWall
      ? 0
      : 0.5 * (finiteAt(velocityY, top) + finiteAt(velocityY, bottom));
    const topPhase = phaseAt(x, topY);
    const bottomPhase = phaseAt(x, bottomY);
    const upwindPhase = faceVelocity >= 0 ? topPhase : bottomPhase;
    const gradient = (bottomPhase - topPhase) / grid.cellHeight;
    const topNormal = normalAt(x, topY)[1];
    const bottomNormal = normalAt(x, bottomY)[1];
    const sharpeningAtFace =
      0.25 *
      (compressionAt(x, topY) + compressionAt(x, bottomY)) *
      (topNormal + bottomNormal);
    return evaluateConservativeAllenCahnFaceFlux({
      ...face,
      faceVelocity,
      upwindPhase,
      mobility: step.mobility,
      phaseGradient: gradient,
      compressionNormalComponent: sharpeningAtFace,
    });
  };

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = cellIndex(x, y, grid);
      const divergence =
        (xFlux(x, x + 1, y) - xFlux(x - 1, x, y)) / grid.cellWidth +
        (yFlux(x, y, y + 1) - yFlux(x, y - 1, y)) / grid.cellHeight;
      destination[index] = finiteAt(source, index) - step.timestep * divergence;
    }
  }
  if (boundary === "bottom-wall-free-energy") {
    conserveBottomWettingMass(source, destination);
  }
  return destination;
};

const conserveBottomWettingMass = (
  source: ArrayLike<number>,
  destination: Float64Array<ArrayBufferLike>,
): void => {
  let massChange = 0;
  let weightSum = 0;
  for (let index = 0; index < source.length; index += 1) {
    const phase = finiteAt(source, index);
    massChange += finiteAt(destination, index) - phase;
    weightSum += conservativeVolumeDistributionWeight(phase);
  }
  if (weightSum <= Number.EPSILON) return;
  for (let index = 0; index < source.length; index += 1) {
    const phase = finiteAt(source, index);
    const weight = conservativeVolumeDistributionWeight(phase);
    destination[index] =
      finiteAt(destination, index) - (massChange * weight) / weightSum;
  }
};

const cellIndex = (
  x: number,
  y: number,
  grid: PhaseFieldGrid,
  boundary: ConservativeAllenCahnStep["boundary"] = "periodic",
): number => {
  if (boundary !== "periodic") {
    const clampedX = Math.min(grid.width - 1, Math.max(0, x));
    const clampedY = Math.min(grid.height - 1, Math.max(0, y));
    return clampedY * grid.width + clampedX;
  }
  const wrappedX = (x + grid.width) % grid.width;
  const wrappedY = (y + grid.height) % grid.height;
  return wrappedY * grid.width + wrappedX;
};

const finiteAt = (values: ArrayLike<number>, index: number): number => {
  const value = values[index];
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(`Phase-field input is non-finite at index ${index}.`);
  }
  return value;
};

const validateConfiguration = (
  grid: PhaseFieldGrid,
  step: ConservativeAllenCahnStep,
): void => {
  if (
    !Number.isInteger(grid.width) ||
    grid.width < 3 ||
    !Number.isInteger(grid.height) ||
    grid.height < 3 ||
    !Number.isFinite(grid.cellWidth) ||
    grid.cellWidth <= 0 ||
    !Number.isFinite(grid.cellHeight) ||
    grid.cellHeight <= 0 ||
    !Number.isFinite(step.timestep) ||
    step.timestep <= 0 ||
    !Number.isFinite(step.mobility) ||
    step.mobility < 0 ||
    !Number.isFinite(step.interfaceWidth) ||
    step.interfaceWidth <= 0 ||
    !Number.isFinite(step.normalEpsilon ?? 1e-9) ||
    (step.normalEpsilon ?? 1e-9) <= 0
  ) {
    throw new Error("Phase-field parameters must be finite and within bounds.");
  }
};
