export interface LiquidMotionThermalBoundary {
  heaterCenterX: number;
  heaterWidth: number;
  heaterTemperature: number;
  heaterResponseTime: number;
  topTemperature: number;
  sideTemperature: number;
  coolingResponseTime: number;
}

export const DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY: LiquidMotionThermalBoundary =
  {
    heaterCenterX: 0.5,
    heaterWidth: 0.8,
    heaterTemperature: 1,
    heaterResponseTime: 0,
    topTemperature: 0,
    sideTemperature: 0.05,
    coolingResponseTime: 0,
  };

export const boundaryTemperatureAt = (
  x: number,
  y: number,
  width: number,
  height: number,
  boundary: LiquidMotionThermalBoundary,
): number | null => {
  validateBoundaryGrid(width, height);
  validateLiquidMotionThermalBoundary(boundary);
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new Error("Boundary coordinates must be integers.");
  }
  if (x < 0 || x >= width || y < 0 || y >= height) {
    throw new Error("Boundary coordinates must be inside the grid.");
  }
  if (y === 0) return boundary.topTemperature;
  if (y === height - 1) {
    const horizontal = x / (width - 1);
    return Math.abs(horizontal - boundary.heaterCenterX) <=
      boundary.heaterWidth / 2
      ? boundary.heaterTemperature
      : boundary.sideTemperature;
  }
  if (x === 0 || x === width - 1) return boundary.sideTemperature;
  return null;
};

export const boundaryCouplingForTimestep = (
  timestep: number,
  responseTime: number,
): number => {
  if (
    !Number.isFinite(timestep) ||
    timestep <= 0 ||
    !Number.isFinite(responseTime) ||
    responseTime < 0
  ) {
    throw new Error("Boundary response values must be finite and bounded.");
  }
  return responseTime === 0 ? 1 : 1 - Math.exp(-timestep / responseTime);
};

export const relaxBoundaryTemperature = (
  transportedTemperature: number,
  targetTemperature: number,
  timestep: number,
  responseTime: number,
): number => {
  if (
    !Number.isFinite(transportedTemperature) ||
    !Number.isFinite(targetTemperature)
  ) {
    throw new Error("Boundary temperatures must be finite.");
  }
  const coupling = boundaryCouplingForTimestep(timestep, responseTime);
  return (
    transportedTemperature +
    coupling * (targetTemperature - transportedTemperature)
  );
};

export const validateLiquidMotionThermalBoundary = (
  boundary: LiquidMotionThermalBoundary,
): void => {
  if (
    !Number.isFinite(boundary.heaterCenterX) ||
    boundary.heaterCenterX < 0 ||
    boundary.heaterCenterX > 1 ||
    !Number.isFinite(boundary.heaterWidth) ||
    boundary.heaterWidth <= 0 ||
    boundary.heaterWidth > 1 ||
    !Number.isFinite(boundary.heaterTemperature) ||
    !Number.isFinite(boundary.heaterResponseTime) ||
    boundary.heaterResponseTime < 0 ||
    boundary.heaterResponseTime > 600 ||
    !Number.isFinite(boundary.topTemperature) ||
    !Number.isFinite(boundary.sideTemperature) ||
    boundary.sideTemperature < 0 ||
    boundary.sideTemperature > 0.6 ||
    !Number.isFinite(boundary.coolingResponseTime) ||
    boundary.coolingResponseTime < 0 ||
    boundary.coolingResponseTime > 600
  ) {
    throw new Error("Thermal boundary values must be finite and bounded.");
  }
};

const validateBoundaryGrid = (width: number, height: number): void => {
  if (
    !Number.isInteger(width) ||
    width < 2 ||
    !Number.isInteger(height) ||
    height < 2
  ) {
    throw new Error("Thermal boundary grid dimensions must be integers >= 2.");
  }
};
