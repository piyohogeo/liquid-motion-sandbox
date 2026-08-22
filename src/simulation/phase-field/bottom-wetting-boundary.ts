export interface BottomWettingBoundary {
  contactAngleDegrees: number;
  model: BottomWettingModel;
}

export type BottomWettingModel =
  | "legacy"
  | "legacy-projection"
  | "legacy-projection-bottom-film"
  | "wall-free-energy";

export const BOTTOM_WETTING_MODELS: readonly BottomWettingModel[] = [
  "legacy",
  "legacy-projection",
  "legacy-projection-bottom-film",
  "wall-free-energy",
];

export const isBottomWettingModel = (
  value: unknown,
): value is BottomWettingModel =>
  value === "legacy" ||
  value === "legacy-projection" ||
  value === "legacy-projection-bottom-film" ||
  value === "wall-free-energy";

// The periodic Wax mass projection is enabled for the wall free-energy
// boundary and for the opt-in legacy-projection and legacy-projection-bottom-film
// paths. Plain legacy never runs it. This is a numerical stabilization, not a
// boundary model.
export const usesPeriodicMassProjection = (
  model: BottomWettingModel,
): boolean =>
  model === "wall-free-energy" ||
  model === "legacy-projection" ||
  model === "legacy-projection-bottom-film";

// The Assisted bottom-film path keeps a pinned Wax core at the bottom wall.
export const isBottomFilmModel = (model: BottomWettingModel): boolean =>
  model === "legacy-projection-bottom-film";

// Ghost sampling at the bottom wall: only wall-free-energy uses the cubic wall
// energy; the other models use the geometric legacy relation.
export const isWallFreeEnergyModel = (model: BottomWettingModel): boolean =>
  model === "wall-free-energy";

export interface BottomWettingGrid {
  width: number;
  height: number;
}

export const PHASE_BOUNDARY_MODE = {
  periodic: 0,
  neutralNoFlux: 1,
  bottomWettingLegacy: 2,
  bottomWallFreeEnergy: 3,
} as const;

export type PhaseBoundaryMode =
  (typeof PHASE_BOUNDARY_MODE)[keyof typeof PHASE_BOUNDARY_MODE];

export const isImpermeablePhaseBoundaryMode = (
  mode: PhaseBoundaryMode,
): boolean =>
  mode === PHASE_BOUNDARY_MODE.neutralNoFlux ||
  mode === PHASE_BOUNDARY_MODE.bottomWallFreeEnergy;

export const MIN_BOTTOM_CONTACT_ANGLE_DEGREES = 5;
export const MAX_BOTTOM_CONTACT_ANGLE_DEGREES = 165;
export const DEFAULT_BOTTOM_WETTING_BOUNDARY: BottomWettingBoundary = {
  contactAngleDegrees: 15,
  model: "legacy-projection-bottom-film",
};

export const validateBottomWettingBoundary = (
  boundary: BottomWettingBoundary,
): void => {
  if (
    !Number.isFinite(boundary.contactAngleDegrees) ||
    boundary.contactAngleDegrees < MIN_BOTTOM_CONTACT_ANGLE_DEGREES ||
    boundary.contactAngleDegrees > MAX_BOTTOM_CONTACT_ANGLE_DEGREES
  ) {
    throw new Error(
      `Bottom contact angle must be finite and between ${MIN_BOTTOM_CONTACT_ANGLE_DEGREES} and ${MAX_BOTTOM_CONTACT_ANGLE_DEGREES} degrees.`,
    );
  }
  if (!isBottomWettingModel(boundary.model)) {
    throw new Error("Unsupported bottom wetting model.");
  }
};

export const bottomContactAngleCotangent = (angleDegrees: number): number => {
  validateBottomWettingBoundary({
    contactAngleDegrees: angleDegrees,
    model: "legacy",
  });
  if (angleDegrees === 90) return 0;
  const radians = (angleDegrees * Math.PI) / 180;
  return Math.cos(radians) / Math.sin(radians);
};

export const bottomWallEnergyCoefficient = (
  angleDegrees: number,
  interfaceWidth: number,
): number => {
  validateBottomWettingBoundary({
    contactAngleDegrees: angleDegrees,
    model: "wall-free-energy",
  });
  if (!Number.isFinite(interfaceWidth) || interfaceWidth <= 0) {
    throw new Error("Bottom wall interface width must be finite and positive.");
  }
  if (angleDegrees === 90) return 0;
  const radians = (angleDegrees * Math.PI) / 180;
  return (-4 * Math.cos(radians)) / interfaceWidth;
};

// Grid y increases downward, so the bottom-wall outward normal is (0, +1).
// The phase normal points from carrier (phi=0) into Wax (phi=1).
export const bottomWallFreeEnergyNormalGradient = (
  phase: number,
  angleDegrees: number,
  interfaceWidth: number,
): number => {
  if (!Number.isFinite(phase)) {
    throw new Error("Bottom wall phase must be finite.");
  }
  const boundedPhase = Math.min(1, Math.max(0, phase));
  return (
    bottomWallEnergyCoefficient(angleDegrees, interfaceWidth) *
    boundedPhase *
    (1 - boundedPhase)
  );
};

export const bottomWallLegacyNormalGradient = (
  tangentialGradient: number,
  angleDegrees: number,
): number =>
  -bottomContactAngleCotangent(angleDegrees) * Math.abs(tangentialGradient);

export const bottomWallFreeEnergyDensity = (
  phase: number,
  angleDegrees: number,
  interfaceWidth: number,
): number => {
  if (!Number.isFinite(phase)) {
    throw new Error("Bottom wall phase must be finite.");
  }
  const boundedPhase = Math.min(1, Math.max(0, phase));
  return (
    bottomWallEnergyCoefficient(angleDegrees, interfaceWidth) *
    (0.5 * boundedPhase ** 2 - boundedPhase ** 3 / 3)
  );
};

export const conservativeVolumeDistributionWeight = (phase: number): number => {
  if (!Number.isFinite(phase)) {
    throw new Error("Phase compensation weight requires a finite phase.");
  }
  return Math.max(0, 4 * phase * (1 - phase));
};

export const samplePhaseWithBottomWetting = (
  phase: ArrayLike<number>,
  grid: BottomWettingGrid,
  x: number,
  y: number,
  angleDegrees: number,
  interfaceWidth = 6,
  model: BottomWettingModel = "legacy",
): number => {
  validateGrid(grid, phase.length);
  validateBottomWettingBoundary({ contactAngleDegrees: angleDegrees, model });
  if (!Number.isInteger(x) || !Number.isInteger(y))
    throw new Error("Phase sample coordinates must be integers.");

  const resolvedX = Math.min(grid.width - 1, Math.max(0, x));
  const resolvedY = Math.min(grid.height - 1, Math.max(0, y));
  const clamped = finitePhaseAt(phase, resolvedY * grid.width + resolvedX);
  if (y < grid.height) return clamped;

  const wallY = grid.height - 1;
  const outwardDistance = y - wallY;
  if (!isWallFreeEnergyModel(model)) {
    const westX = Math.max(0, resolvedX - 1);
    const eastX = Math.min(grid.width - 1, resolvedX + 1);
    const west = finitePhaseAt(phase, wallY * grid.width + westX);
    const east = finitePhaseAt(phase, wallY * grid.width + eastX);
    const tangentialGradient = 0.5 * (east - west);
    return (
      clamped +
      outwardDistance *
        bottomWallLegacyNormalGradient(tangentialGradient, angleDegrees)
    );
  }
  return (
    clamped +
    outwardDistance *
      bottomWallFreeEnergyNormalGradient(clamped, angleDegrees, interfaceWidth)
  );
};

export const bottomWallNormalAdvectivePhaseFlux = (): 0 => 0;

export const createBottomWettingPhaseSamplerWgsl = (configuration: {
  gridExpression: string;
  boundaryModeExpression: string;
  wettingCoefficientExpression: string;
  phaseArrayName: string;
}): string => `
const PHASE_BOUNDARY_PERIODIC: u32 = ${PHASE_BOUNDARY_MODE.periodic}u;
const PHASE_BOUNDARY_NEUTRAL_NO_FLUX: u32 = ${PHASE_BOUNDARY_MODE.neutralNoFlux}u;
const PHASE_BOUNDARY_BOTTOM_WETTING_LEGACY: u32 = ${PHASE_BOUNDARY_MODE.bottomWettingLegacy}u;
const PHASE_BOUNDARY_BOTTOM_WALL_FREE_ENERGY: u32 = ${PHASE_BOUNDARY_MODE.bottomWallFreeEnergy}u;

fn crossesPhysicalPhaseBoundary(a: vec2<i32>, b: vec2<i32>) -> bool {
  let dimensions = vec2<i32>(${configuration.gridExpression});
  return (
    any(a < vec2<i32>(0)) || any(a >= dimensions) ||
    any(b < vec2<i32>(0)) || any(b >= dimensions)
  );
}

fn crossesBottomWallFreeEnergyBoundary(a: vec2<i32>, b: vec2<i32>) -> bool {
  let dimensions = vec2<i32>(${configuration.gridExpression});
  return ${configuration.boundaryModeExpression} == PHASE_BOUNDARY_BOTTOM_WALL_FREE_ENERGY &&
    crossesPhysicalPhaseBoundary(a, b) && (a.y >= dimensions.y || b.y >= dimensions.y);
}

fn crossesImpermeablePhaseBoundary(a: vec2<i32>, b: vec2<i32>) -> bool {
  if (${configuration.boundaryModeExpression} == PHASE_BOUNDARY_PERIODIC) {
    return false;
  }
  if (${configuration.boundaryModeExpression} == PHASE_BOUNDARY_BOTTOM_WETTING_LEGACY) {
    return false;
  }
  return crossesPhysicalPhaseBoundary(a, b) &&
    !crossesBottomWallFreeEnergyBoundary(a, b);
}

fn resolvedPhasePosition(position: vec2<i32>) -> vec2<u32> {
  let dimensions = vec2<i32>(${configuration.gridExpression});
  if (${configuration.boundaryModeExpression} == PHASE_BOUNDARY_PERIODIC) {
    return vec2<u32>((position + dimensions) % dimensions);
  }
  return vec2<u32>(clamp(position, vec2<i32>(0), dimensions - 1));
}

fn rawPhaseAt(position: vec2<i32>) -> f32 {
  let resolved = resolvedPhasePosition(position);
  return ${configuration.phaseArrayName}[
    resolved.y * ${configuration.gridExpression}.x + resolved.x
  ];
}

fn phaseAt(position: vec2<i32>) -> f32 {
  let dimensions = vec2<i32>(${configuration.gridExpression});
  let clampedValue = rawPhaseAt(position);
  let boundaryMode = ${configuration.boundaryModeExpression};
  let usesBottomWetting = boundaryMode == PHASE_BOUNDARY_BOTTOM_WETTING_LEGACY ||
    boundaryMode == PHASE_BOUNDARY_BOTTOM_WALL_FREE_ENERGY;
  if (!usesBottomWetting || position.y < dimensions.y) {
    return clampedValue;
  }
  let wallY = dimensions.y - 1;
  if (boundaryMode == PHASE_BOUNDARY_BOTTOM_WETTING_LEGACY) {
    let wallX = clamp(position.x, 0, dimensions.x - 1);
    let westX = max(wallX - 1, 0);
    let eastX = min(wallX + 1, dimensions.x - 1);
    let west = rawPhaseAt(vec2<i32>(westX, wallY));
    let east = rawPhaseAt(vec2<i32>(eastX, wallY));
    let tangentialGradient = 0.5 * (east - west);
    let outwardDistance = f32(position.y - wallY);
    return clampedValue - outwardDistance *
      ${configuration.wettingCoefficientExpression} * abs(tangentialGradient);
  }
  let outwardDistance = f32(position.y - wallY);
  let wallPhase = clamp(clampedValue, 0.0, 1.0);
  let wallNormalGradient = ${configuration.wettingCoefficientExpression} *
    wallPhase * (1.0 - wallPhase);
  return clampedValue + outwardDistance * wallNormalGradient;
}
`;

const finitePhaseAt = (phase: ArrayLike<number>, index: number): number => {
  const value = phase[index];
  if (value === undefined || !Number.isFinite(value))
    throw new Error("Phase field must contain finite values.");
  return value;
};

const validateGrid = (grid: BottomWettingGrid, fieldLength: number): void => {
  if (
    !Number.isInteger(grid.width) ||
    grid.width < 2 ||
    !Number.isInteger(grid.height) ||
    grid.height < 2 ||
    fieldLength !== grid.width * grid.height
  ) {
    throw new Error("Bottom wetting grid and phase field must be compatible.");
  }
};
