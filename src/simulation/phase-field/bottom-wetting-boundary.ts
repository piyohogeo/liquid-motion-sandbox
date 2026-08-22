export interface BottomWettingBoundary {
  contactAngleDegrees: number;
}

export interface BottomWettingGrid {
  width: number;
  height: number;
}

export const PHASE_BOUNDARY_MODE = {
  periodic: 0,
  neutralNoFlux: 1,
  bottomWetting: 2,
} as const;

export type PhaseBoundaryMode =
  (typeof PHASE_BOUNDARY_MODE)[keyof typeof PHASE_BOUNDARY_MODE];

export const isImpermeablePhaseBoundaryMode = (
  mode: PhaseBoundaryMode,
): boolean => mode === PHASE_BOUNDARY_MODE.neutralNoFlux;

export const MIN_BOTTOM_CONTACT_ANGLE_DEGREES = 5;
export const MAX_BOTTOM_CONTACT_ANGLE_DEGREES = 165;
export const DEFAULT_BOTTOM_WETTING_BOUNDARY: BottomWettingBoundary = {
  contactAngleDegrees: 15,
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
};

export const bottomContactAngleCotangent = (angleDegrees: number): number => {
  validateBottomWettingBoundary({ contactAngleDegrees: angleDegrees });
  if (angleDegrees === 90) return 0;
  const radians = (angleDegrees * Math.PI) / 180;
  return Math.cos(radians) / Math.sin(radians);
};

// Grid y increases downward, so the bottom-wall outward normal is (0, +1).
// The phase normal points from carrier (phi=0) into Wax (phi=1).
export const bottomWallNormalGradient = (
  tangentialGradient: number,
  angleDegrees: number,
): number =>
  -bottomContactAngleCotangent(angleDegrees) * Math.abs(tangentialGradient);

export const samplePhaseWithBottomWetting = (
  phase: ArrayLike<number>,
  grid: BottomWettingGrid,
  x: number,
  y: number,
  angleDegrees: number,
): number => {
  validateGrid(grid, phase.length);
  validateBottomWettingBoundary({ contactAngleDegrees: angleDegrees });
  if (!Number.isInteger(x) || !Number.isInteger(y))
    throw new Error("Phase sample coordinates must be integers.");

  const resolvedX = Math.min(grid.width - 1, Math.max(0, x));
  const resolvedY = Math.min(grid.height - 1, Math.max(0, y));
  const clamped = finitePhaseAt(phase, resolvedY * grid.width + resolvedX);
  if (y < grid.height) return clamped;

  const wallY = grid.height - 1;
  const westX = Math.max(0, resolvedX - 1);
  const eastX = Math.min(grid.width - 1, resolvedX + 1);
  const west = finitePhaseAt(phase, wallY * grid.width + westX);
  const east = finitePhaseAt(phase, wallY * grid.width + eastX);
  const tangentialGradient = 0.5 * (east - west);
  const outwardDistance = y - wallY;
  return (
    clamped +
    outwardDistance * bottomWallNormalGradient(tangentialGradient, angleDegrees)
  );
};

export const wallNormalConservativePhaseFlux = (): 0 => 0;

export const createBottomWettingPhaseSamplerWgsl = (configuration: {
  gridExpression: string;
  boundaryModeExpression: string;
  cotangentExpression: string;
  phaseArrayName: string;
}): string => `
const PHASE_BOUNDARY_PERIODIC: u32 = ${PHASE_BOUNDARY_MODE.periodic}u;
const PHASE_BOUNDARY_NEUTRAL_NO_FLUX: u32 = ${PHASE_BOUNDARY_MODE.neutralNoFlux}u;
const PHASE_BOUNDARY_BOTTOM_WETTING: u32 = ${PHASE_BOUNDARY_MODE.bottomWetting}u;

fn crossesNeutralNoFluxPhaseBoundary(a: vec2<i32>, b: vec2<i32>) -> bool {
  let dimensions = vec2<i32>(${configuration.gridExpression});
  return ${configuration.boundaryModeExpression} == PHASE_BOUNDARY_NEUTRAL_NO_FLUX && (
    any(a < vec2<i32>(0)) || any(a >= dimensions) ||
    any(b < vec2<i32>(0)) || any(b >= dimensions)
  );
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
  if (${configuration.boundaryModeExpression} != PHASE_BOUNDARY_BOTTOM_WETTING || position.y < dimensions.y) {
    return clampedValue;
  }
  let wallY = dimensions.y - 1;
  let wallX = clamp(position.x, 0, dimensions.x - 1);
  let westX = max(wallX - 1, 0);
  let eastX = min(wallX + 1, dimensions.x - 1);
  let west = rawPhaseAt(vec2<i32>(westX, wallY));
  let east = rawPhaseAt(vec2<i32>(eastX, wallY));
  let tangentialGradient = 0.5 * (east - west);
  let outwardDistance = f32(position.y - wallY);
  return clampedValue - outwardDistance *
    ${configuration.cotangentExpression} * abs(tangentialGradient);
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
