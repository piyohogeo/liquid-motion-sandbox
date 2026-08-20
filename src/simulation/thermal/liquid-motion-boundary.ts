export interface LiquidMotionThermalBoundary {
  heaterCenterX: number;
  heaterWidth: number;
  heaterTemperature: number;
  topTemperature: number;
  sideTemperature: number;
}

export const DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY: LiquidMotionThermalBoundary =
  {
    heaterCenterX: 0.5,
    heaterWidth: 0.45,
    heaterTemperature: 1,
    topTemperature: 0,
    sideTemperature: 0.05,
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
    !Number.isFinite(boundary.topTemperature) ||
    !Number.isFinite(boundary.sideTemperature)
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
