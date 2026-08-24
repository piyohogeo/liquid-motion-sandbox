import { createBottomWettingPhaseSamplerWgsl } from "../phase-field/bottom-wetting-boundary";
import {
  distributionStorageWgsl,
  type DistributionPrecision,
} from "./distribution-precision";

export const temperatureAdvectionCflPrepassShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct FlowUniforms {
  grid: vec2<u32>, timestep: f32, carrierThermalDiffusivity: f32,
  relaxationTime: f32, referenceTemperature: f32, thermalExpansion: f32,
  gravityY: f32, bottomTemperature: f32, topTemperature: f32, time: f32,
  scenario: u32, heaterCenterX: f32, heaterWidth: f32, sideTemperature: f32,
  heaterResponseTime: f32, coolingResponseTime: f32,
  padding0: u32, padding1: u32, padding2: u32,
}

struct MaterialUniforms {
  carrierDensityRatio: f32, dispersedDensityRatio: f32,
  carrierThermalExpansion: f32, dispersedThermalExpansion: f32,
  carrierRelaxationTime: f32, dispersedRelaxationTime: f32,
  surfaceTension: f32, normalEpsilon: f32, boundaryMode: u32,
  dispersedThermalDiffusivity: f32, bottomWettingCoefficient: f32,
  padding2: u32,
}

struct CflUniforms {
  diagnosticsEnabled: u32, cflTarget: f32, physicalTimestep: f32,
  temperatureTimestep: f32, effectiveSubsteps: u32, scheme: u32,
  padding1: u32, padding2: u32,
}
struct CflStatistics {
  evaluatedCellUpdates: atomic<u32>,
  maximumRawDiffusionCflBits: atomic<u32>,
  maximumRawAdvectionCflBits: atomic<u32>,
  maximumRawTotalCflBits: atomic<u32>,
  maximumEffectiveSubstepCflBits: atomic<u32>,
  cellsExceedingTargetBeforeSubsteps: atomic<u32>,
  cellsExceedingTargetAfterSubsteps: atomic<u32>,
  observedRequiredSubsteps: atomic<u32>,
  cflNonFiniteInputCount: atomic<u32>,
  minimumTemperatureReverseOrdered: atomic<u32>,
  maximumTemperatureOrdered: atomic<u32>,
  nonFiniteTemperatureCellUpdates: atomic<u32>,
  maximumBacktraceDistanceBits: atomic<u32>,
  wallClippedDepartureCount: atomic<u32>,
  periodicWrappedDepartureCount: atomic<u32>,
  nonFiniteVelocityCount: atomic<u32>,
  diffusionRequiredSubsteps: atomic<u32>,
}

@group(0) @binding(0) var<storage, read> distributions: ${d.arrayType};
@group(0) @binding(1) var<storage, read> phase: array<f32>;
@group(0) @binding(2) var<uniform> flow: FlowUniforms;
@group(0) @binding(3) var<uniform> material: MaterialUniforms;
@group(0) @binding(4) var<uniform> cfl: CflUniforms;
@group(0) @binding(5) var<storage, read_write> statistics: CflStatistics;
@group(0) @binding(6) var<storage, read> temperature: array<f32>;

fn indexAt(position: vec2<u32>) -> u32 { return position.y * flow.grid.x + position.x; }
fn periodic() -> bool { return flow.scenario == 2u || flow.scenario == 3u; }
fn neighbor(position: vec2<i32>) -> vec2<u32> {
  if (periodic()) {
    let dimensions = vec2<i32>(flow.grid);
    return vec2<u32>((position + dimensions) % dimensions);
  }
  return vec2<u32>(clamp(position, vec2<i32>(0), vec2<i32>(flow.grid) - 1));
}
fn diffusivityAt(position: vec2<u32>) -> f32 {
  let phaseValue = clamp(phase[indexAt(position)], 0.0, 1.0);
  return mix(flow.carrierThermalDiffusivity, material.dispersedThermalDiffusivity, phaseValue);
}
fn velocityAt(position: vec2<u32>) -> vec2<f32> {
  let offset = indexAt(position) * 9u;
  let f0 = ${d.load("distributions", "offset")}; let f1 = ${d.load("distributions", "offset + 1u")};
  let f2 = ${d.load("distributions", "offset + 2u")}; let f3 = ${d.load("distributions", "offset + 3u")};
  let f4 = ${d.load("distributions", "offset + 4u")}; let f5 = ${d.load("distributions", "offset + 5u")};
  let f6 = ${d.load("distributions", "offset + 6u")}; let f7 = ${d.load("distributions", "offset + 7u")};
  let f8 = ${d.load("distributions", "offset + 8u")};
  let density = max(f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8, 1e-6);
  return vec2<f32>(f1 - f3 + f5 - f6 - f7 + f8, f2 - f4 + f5 + f6 - f7 - f8) / density;
}
fn isFiniteValue(value: f32) -> bool { return value >= -3.0e38 && value <= 3.0e38; }
fn orderedFloatBits(value: f32) -> u32 {
  let bits = bitcast<u32>(value);
  return select(~bits, bits | 0x80000000u, (bits & 0x80000000u) == 0u);
}
var<workgroup> evaluated: array<u32, 64>;
var<workgroup> invalidCfl: array<u32, 64>;
var<workgroup> beforeExceeded: array<u32, 64>;
var<workgroup> afterExceeded: array<u32, 64>;
var<workgroup> requiredSubsteps: array<u32, 64>;
var<workgroup> maximumDiffusionCfl: array<f32, 64>;
var<workgroup> maximumAdvectionCfl: array<f32, 64>;
var<workgroup> maximumTotalCfl: array<f32, 64>;
var<workgroup> maximumEffectiveCfl: array<f32, 64>;
var<workgroup> minimumTemperature: array<f32, 64>;
var<workgroup> maximumTemperature: array<f32, 64>;
var<workgroup> invalidTemperature: array<u32, 64>;
var<workgroup> maximumBacktraceDistance: array<f32, 64>;
var<workgroup> wallClipped: array<u32, 64>;
var<workgroup> periodicWrapped: array<u32, 64>;
var<workgroup> invalidVelocity: array<u32, 64>;
var<workgroup> diffusionRequired: array<u32, 64>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>, @builtin(local_invocation_index) localIndex: u32) {
  let inside = id.x < flow.grid.x && id.y < flow.grid.y;
  let safePosition = min(id.xy, flow.grid - vec2<u32>(1u));
  let cell = vec2<i32>(safePosition);
  let west = neighbor(cell + vec2<i32>(-1, 0));
  let east = neighbor(cell + vec2<i32>(1, 0));
  let north = neighbor(cell + vec2<i32>(0, -1));
  let south = neighbor(cell + vec2<i32>(0, 1));
  let centerVelocity = velocityAt(safePosition);
  let eastVelocity = 0.5 * (centerVelocity.x + velocityAt(east).x);
  let westVelocity = 0.5 * (velocityAt(west).x + centerVelocity.x);
  let southVelocity = 0.5 * (centerVelocity.y + velocityAt(south).y);
  let northVelocity = 0.5 * (velocityAt(north).y + centerVelocity.y);
  let centerDiffusivity = diffusivityAt(safePosition);
  let westActive = periodic() || id.x > 0u;
  let eastActive = periodic() || id.x + 1u < flow.grid.x;
  let northActive = periodic() || id.y > 0u;
  let southActive = periodic() || id.y + 1u < flow.grid.y;
  let diffusionCfl = cfl.physicalTimestep * (
    select(0.0, 0.5 * (centerDiffusivity + diffusivityAt(west)), westActive) +
    select(0.0, 0.5 * (centerDiffusivity + diffusivityAt(east)), eastActive) +
    select(0.0, 0.5 * (centerDiffusivity + diffusivityAt(north)), northActive) +
    select(0.0, 0.5 * (centerDiffusivity + diffusivityAt(south)), southActive)
  );
  let outgoingAdvectionCfl = cfl.physicalTimestep * (
    select(0.0, max(eastVelocity, 0.0), eastActive) +
    select(0.0, max(-westVelocity, 0.0), westActive) +
    select(0.0, max(southVelocity, 0.0), southActive) +
    select(0.0, max(-northVelocity, 0.0), northActive)
  );
  let rawTotal = diffusionCfl + outgoingAdvectionCfl;
  let valid = inside && isFiniteValue(diffusionCfl) && isFiniteValue(outgoingAdvectionCfl) && isFiniteValue(rawTotal);
  let temperatureValue = temperature[indexAt(safePosition)];
  let temperatureFinite = inside && isFiniteValue(temperatureValue);
  let effectiveTotal = rawTotal / f32(cfl.effectiveSubsteps);
  let velocityFinite = inside && isFiniteValue(centerVelocity.x) && isFiniteValue(centerVelocity.y);
  let backtraceDistance = length(centerVelocity) * cfl.temperatureTimestep;
  let backtraceFinite = velocityFinite && isFiniteValue(backtraceDistance);
  let arrivalCenter = vec2<f32>(id.xy) + vec2<f32>(0.5);
  let departure = arrivalCenter - centerVelocity * cfl.temperatureTimestep;
  let departureInside =
    departure.x >= 0.5 && departure.x <= f32(flow.grid.x) - 0.5 &&
    departure.y >= 0.5 && departure.y <= f32(flow.grid.y) - 0.5;
  let wallClippedDeparture = inside && backtraceFinite && !periodic() && !departureInside;
  let wrappedDeparture = inside && backtraceFinite && periodic() && !departureInside;
  let diffusionRequiredSubsteps = select(
    1u,
    max(1u, u32(ceil(diffusionCfl / cfl.cflTarget))),
    valid,
  );
  let requiredFromTotal = select(
    1u,
    max(1u, u32(ceil(rawTotal / cfl.cflTarget))),
    valid,
  );
  let requiredForScheme = select(
    requiredFromTotal,
    diffusionRequiredSubsteps,
    cfl.scheme == 1u,
  );
  evaluated[localIndex] = select(0u, 1u, inside);
  invalidCfl[localIndex] = select(0u, 1u, inside && !valid);
  beforeExceeded[localIndex] = select(0u, 1u, valid && rawTotal > cfl.cflTarget);
  afterExceeded[localIndex] = select(0u, 1u, valid && effectiveTotal > cfl.cflTarget);
  requiredSubsteps[localIndex] = select(0u, requiredForScheme, valid);
  maximumDiffusionCfl[localIndex] = select(0.0, diffusionCfl, valid);
  maximumAdvectionCfl[localIndex] = select(0.0, outgoingAdvectionCfl, valid);
  maximumTotalCfl[localIndex] = select(0.0, rawTotal, valid);
  maximumEffectiveCfl[localIndex] = select(0.0, effectiveTotal, valid);
  minimumTemperature[localIndex] = select(3.0e38, temperatureValue, temperatureFinite);
  maximumTemperature[localIndex] = select(-3.0e38, temperatureValue, temperatureFinite);
  invalidTemperature[localIndex] = select(0u, 1u, inside && !temperatureFinite);
  maximumBacktraceDistance[localIndex] = select(0.0, backtraceDistance, backtraceFinite);
  wallClipped[localIndex] = select(0u, 1u, wallClippedDeparture);
  periodicWrapped[localIndex] = select(0u, 1u, wrappedDeparture);
  invalidVelocity[localIndex] = select(0u, 1u, inside && !velocityFinite);
  diffusionRequired[localIndex] = select(0u, diffusionRequiredSubsteps, valid);
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (localIndex < stride) {
      let other = localIndex + stride;
      evaluated[localIndex] += evaluated[other];
      invalidCfl[localIndex] += invalidCfl[other];
      beforeExceeded[localIndex] += beforeExceeded[other];
      afterExceeded[localIndex] += afterExceeded[other];
      requiredSubsteps[localIndex] = max(requiredSubsteps[localIndex], requiredSubsteps[other]);
      maximumDiffusionCfl[localIndex] = max(maximumDiffusionCfl[localIndex], maximumDiffusionCfl[other]);
      maximumAdvectionCfl[localIndex] = max(maximumAdvectionCfl[localIndex], maximumAdvectionCfl[other]);
      maximumTotalCfl[localIndex] = max(maximumTotalCfl[localIndex], maximumTotalCfl[other]);
      maximumEffectiveCfl[localIndex] = max(maximumEffectiveCfl[localIndex], maximumEffectiveCfl[other]);
      minimumTemperature[localIndex] = min(minimumTemperature[localIndex], minimumTemperature[other]);
      maximumTemperature[localIndex] = max(maximumTemperature[localIndex], maximumTemperature[other]);
      invalidTemperature[localIndex] += invalidTemperature[other];
      maximumBacktraceDistance[localIndex] = max(maximumBacktraceDistance[localIndex], maximumBacktraceDistance[other]);
      wallClipped[localIndex] += wallClipped[other];
      periodicWrapped[localIndex] += periodicWrapped[other];
      invalidVelocity[localIndex] += invalidVelocity[other];
      diffusionRequired[localIndex] = max(diffusionRequired[localIndex], diffusionRequired[other]);
    }
    workgroupBarrier();
  }
  if (localIndex == 0u) {
    atomicAdd(&statistics.evaluatedCellUpdates, evaluated[0]);
    atomicMax(&statistics.maximumRawDiffusionCflBits, bitcast<u32>(maximumDiffusionCfl[0]));
    atomicMax(&statistics.maximumRawAdvectionCflBits, bitcast<u32>(maximumAdvectionCfl[0]));
    atomicMax(&statistics.maximumRawTotalCflBits, bitcast<u32>(maximumTotalCfl[0]));
    atomicMax(&statistics.maximumEffectiveSubstepCflBits, bitcast<u32>(maximumEffectiveCfl[0]));
    atomicAdd(&statistics.cellsExceedingTargetBeforeSubsteps, beforeExceeded[0]);
    atomicAdd(&statistics.cellsExceedingTargetAfterSubsteps, afterExceeded[0]);
    atomicMax(&statistics.observedRequiredSubsteps, requiredSubsteps[0]);
    atomicAdd(&statistics.cflNonFiniteInputCount, invalidCfl[0]);
    atomicMax(&statistics.minimumTemperatureReverseOrdered, ~orderedFloatBits(minimumTemperature[0]));
    atomicMax(&statistics.maximumTemperatureOrdered, orderedFloatBits(maximumTemperature[0]));
    atomicAdd(&statistics.nonFiniteTemperatureCellUpdates, invalidTemperature[0]);
    atomicMax(&statistics.maximumBacktraceDistanceBits, bitcast<u32>(maximumBacktraceDistance[0]));
    atomicAdd(&statistics.wallClippedDepartureCount, wallClipped[0]);
    atomicAdd(&statistics.periodicWrappedDepartureCount, periodicWrapped[0]);
    atomicAdd(&statistics.nonFiniteVelocityCount, invalidVelocity[0]);
    atomicMax(&statistics.diffusionRequiredSubsteps, diffusionRequired[0]);
  }
}
`;
};

export const phaseTemperatureTransportShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct FlowUniforms {
  grid: vec2<u32>,
  timestep: f32,
  carrierThermalDiffusivity: f32,
  relaxationTime: f32,
  referenceTemperature: f32,
  thermalExpansion: f32,
  gravityY: f32,
  bottomTemperature: f32,
  topTemperature: f32,
  time: f32,
  scenario: u32,
  heaterCenterX: f32,
  heaterWidth: f32,
  sideTemperature: f32,
  heaterResponseTime: f32,
  coolingResponseTime: f32,
  padding0: u32,
  padding1: u32,
  padding2: u32,
}

struct MaterialUniforms {
  carrierDensityRatio: f32,
  dispersedDensityRatio: f32,
  carrierThermalExpansion: f32,
  dispersedThermalExpansion: f32,
  carrierRelaxationTime: f32,
  dispersedRelaxationTime: f32,
  surfaceTension: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  dispersedThermalDiffusivity: f32,
  bottomWettingCoefficient: f32,
  padding2: u32,
}

struct CflUniforms {
  diagnosticsEnabled: u32, cflTarget: f32, physicalTimestep: f32,
  temperatureTimestep: f32, effectiveSubsteps: u32,
  padding0: u32, padding1: u32, padding2: u32,
}

@group(0) @binding(0) var<storage, read> temperatureSource: array<f32>;
@group(0) @binding(1) var<storage, read_write> temperatureDestination: array<f32>;
@group(0) @binding(2) var<storage, read> distributions: ${d.arrayType};
@group(0) @binding(3) var<uniform> flow: FlowUniforms;
@group(0) @binding(4) var<storage, read> phase: array<f32>;
@group(0) @binding(5) var<uniform> material: MaterialUniforms;
@group(0) @binding(6) var<uniform> cfl: CflUniforms;

fn cellIndex(position: vec2<u32>) -> u32 {
  return position.y * flow.grid.x + position.x;
}

fn neighbor(position: vec2<i32>) -> vec2<u32> {
  if (flow.scenario == 2u || flow.scenario == 3u) {
    let dimensions = vec2<i32>(flow.grid);
    return vec2<u32>((position + dimensions) % dimensions);
  }
  return vec2<u32>(clamp(position, vec2<i32>(0), vec2<i32>(flow.grid) - 1));
}

fn diffusivityAt(position: vec2<u32>) -> f32 {
  let phaseValue = clamp(phase[cellIndex(position)], 0.0, 1.0);
  return mix(
    flow.carrierThermalDiffusivity,
    material.dispersedThermalDiffusivity,
    phaseValue,
  );
}

fn couplingForResponseTime(responseTime: f32) -> f32 {
  if (responseTime <= 0.0) {
    return 1.0;
  }
  return 1.0 - exp(-cfl.temperatureTimestep / responseTime);
}

fn velocityAt(position: vec2<u32>) -> vec2<f32> {
  let offset = cellIndex(position) * 9u;
  let f0 = ${d.load("distributions", "offset")};
  let f1 = ${d.load("distributions", "offset + 1u")};
  let f2 = ${d.load("distributions", "offset + 2u")};
  let f3 = ${d.load("distributions", "offset + 3u")};
  let f4 = ${d.load("distributions", "offset + 4u")};
  let f5 = ${d.load("distributions", "offset + 5u")};
  let f6 = ${d.load("distributions", "offset + 6u")};
  let f7 = ${d.load("distributions", "offset + 7u")};
  let f8 = ${d.load("distributions", "offset + 8u")};
  let density = max(f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8, 1e-6);
  return vec2<f32>(
    f1 - f3 + f5 - f6 - f7 + f8,
    f2 - f4 + f5 + f6 - f7 - f8,
  ) / density;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= flow.grid.x || id.y >= flow.grid.y) {
    return;
  }
  let index = cellIndex(id.xy);
  if (flow.scenario == 4u) {
    temperatureDestination[index] = temperatureSource[index];
    return;
  }
  var boundaryTarget = temperatureSource[index];
  var boundaryResponseTime = -1.0;
  if (flow.scenario == 5u) {
    if (id.y == 0u) {
      boundaryTarget = flow.topTemperature;
      boundaryResponseTime = flow.coolingResponseTime;
    } else if (id.y + 1u == flow.grid.y) {
      let horizontal = f32(id.x) / f32(flow.grid.x - 1u);
      let onHeater = abs(horizontal - flow.heaterCenterX) <= 0.5 * flow.heaterWidth;
      boundaryTarget = select(
        flow.sideTemperature,
        flow.bottomTemperature,
        onHeater,
      );
      boundaryResponseTime = select(
        flow.coolingResponseTime,
        flow.heaterResponseTime,
        onHeater,
      );
    } else if (id.x == 0u || id.x + 1u == flow.grid.x) {
      boundaryTarget = flow.sideTemperature;
      boundaryResponseTime = flow.coolingResponseTime;
    }
  }
  if (
    flow.scenario != 2u &&
    flow.scenario != 3u &&
    flow.scenario != 5u &&
    id.y == 0u
  ) {
    temperatureDestination[index] = flow.topTemperature;
    return;
  }
  if (
    flow.scenario != 2u &&
    flow.scenario != 3u &&
    flow.scenario != 5u &&
    id.y + 1u == flow.grid.y
  ) {
    temperatureDestination[index] = flow.bottomTemperature;
    return;
  }

  let cell = vec2<i32>(id.xy);
  let westPosition = neighbor(cell + vec2<i32>(-1, 0));
  let eastPosition = neighbor(cell + vec2<i32>(1, 0));
  let northPosition = neighbor(cell + vec2<i32>(0, -1));
  let southPosition = neighbor(cell + vec2<i32>(0, 1));
  let center = temperatureSource[index];
  let west = temperatureSource[cellIndex(westPosition)];
  let east = temperatureSource[cellIndex(eastPosition)];
  let north = temperatureSource[cellIndex(northPosition)];
  let south = temperatureSource[cellIndex(southPosition)];
  let centerVelocity = velocityAt(id.xy);
  let eastFaceVelocity = 0.5 * (centerVelocity.x + velocityAt(eastPosition).x);
  let westFaceVelocity = 0.5 * (velocityAt(westPosition).x + centerVelocity.x);
  let southFaceVelocity = 0.5 * (centerVelocity.y + velocityAt(southPosition).y);
  let northFaceVelocity = 0.5 * (velocityAt(northPosition).y + centerVelocity.y);
  let eastFlux = eastFaceVelocity * select(east, center, eastFaceVelocity >= 0.0);
  let westFlux = westFaceVelocity * select(center, west, westFaceVelocity >= 0.0);
  let southFlux = southFaceVelocity * select(south, center, southFaceVelocity >= 0.0);
  let northFlux = northFaceVelocity * select(center, north, northFaceVelocity >= 0.0);
  let advection = -(eastFlux - westFlux) - (southFlux - northFlux);
  let centerDiffusivity = diffusivityAt(id.xy);
  let diffusion =
    0.5 * (centerDiffusivity + diffusivityAt(westPosition)) * (west - center) +
    0.5 * (centerDiffusivity + diffusivityAt(eastPosition)) * (east - center) +
    0.5 * (centerDiffusivity + diffusivityAt(northPosition)) * (north - center) +
    0.5 * (centerDiffusivity + diffusivityAt(southPosition)) * (south - center);
  let transported = center + cfl.temperatureTimestep * (advection + diffusion);
  let boundaryCoupling = select(
    couplingForResponseTime(boundaryResponseTime),
    0.0,
    boundaryResponseTime < 0.0,
  );
  temperatureDestination[index] = mix(transported, boundaryTarget, boundaryCoupling);
}
`;
};

export const phaseSemiLagrangianTemperatureShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct FlowUniforms {
  grid: vec2<u32>,
  timestep: f32,
  carrierThermalDiffusivity: f32,
  relaxationTime: f32,
  referenceTemperature: f32,
  thermalExpansion: f32,
  gravityY: f32,
  bottomTemperature: f32,
  topTemperature: f32,
  time: f32,
  scenario: u32,
  heaterCenterX: f32,
  heaterWidth: f32,
  sideTemperature: f32,
  heaterResponseTime: f32,
  coolingResponseTime: f32,
  padding0: u32,
  padding1: u32,
  padding2: u32,
}

struct MaterialUniforms {
  carrierDensityRatio: f32,
  dispersedDensityRatio: f32,
  carrierThermalExpansion: f32,
  dispersedThermalExpansion: f32,
  carrierRelaxationTime: f32,
  dispersedRelaxationTime: f32,
  surfaceTension: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  dispersedThermalDiffusivity: f32,
  bottomWettingCoefficient: f32,
  padding2: u32,
}

struct CflUniforms {
  diagnosticsEnabled: u32, cflTarget: f32, physicalTimestep: f32,
  temperatureTimestep: f32, effectiveSubsteps: u32,
  padding0: u32, padding1: u32, padding2: u32,
}

@group(0) @binding(0) var<storage, read> temperatureSource: array<f32>;
@group(0) @binding(1) var<storage, read_write> temperatureDestination: array<f32>;
@group(0) @binding(2) var<storage, read> distributions: ${d.arrayType};
@group(0) @binding(3) var<uniform> flow: FlowUniforms;
@group(0) @binding(4) var<storage, read> phase: array<f32>;
@group(0) @binding(5) var<uniform> material: MaterialUniforms;
@group(0) @binding(6) var<uniform> cfl: CflUniforms;

fn cellIndex(position: vec2<u32>) -> u32 {
  return position.y * flow.grid.x + position.x;
}

fn periodic() -> bool {
  return flow.scenario == 2u || flow.scenario == 3u;
}

fn wrapIndex(value: i32, size: i32) -> i32 {
  let remainder = value % size;
  return select(remainder, remainder + size, remainder < 0);
}

fn wrapFloat(value: f32, size: f32) -> f32 {
  let remainder = value % size;
  return select(remainder, remainder + size, remainder < 0.0);
}

fn bilinearSample(
  field: ptr<storage, array<f32>, read>,
  position: vec2<f32>,
) -> f32 {
  let indexSpace = position - vec2<f32>(0.5);
  let base = vec2<i32>(floor(indexSpace));
  let fraction = indexSpace - vec2<f32>(base);
  var x0 = base.x;
  var y0 = base.y;
  var x1 = base.x + 1;
  var y1 = base.y + 1;
  if (periodic()) {
    let dimensions = vec2<i32>(flow.grid);
    x0 = wrapIndex(x0, dimensions.x);
    y0 = wrapIndex(y0, dimensions.y);
    x1 = wrapIndex(x1, dimensions.x);
    y1 = wrapIndex(y1, dimensions.y);
  } else {
    x0 = clamp(x0, 0, i32(flow.grid.x) - 1);
    y0 = clamp(y0, 0, i32(flow.grid.y) - 1);
    x1 = clamp(x1, 0, i32(flow.grid.x) - 1);
    y1 = clamp(y1, 0, i32(flow.grid.y) - 1);
  }
  let index00 = u32(y0) * flow.grid.x + u32(x0);
  let index10 = u32(y0) * flow.grid.x + u32(x1);
  let index01 = u32(y1) * flow.grid.x + u32(x0);
  let index11 = u32(y1) * flow.grid.x + u32(x1);
  let value00 = (*field)[index00];
  let value10 = (*field)[index10];
  let value01 = (*field)[index01];
  let value11 = (*field)[index11];
  return mix(
    mix(value00, value10, fraction.x),
    mix(value01, value11, fraction.x),
    fraction.y,
  );
}

fn velocityAt(position: vec2<u32>) -> vec2<f32> {
  let offset = cellIndex(position) * 9u;
  let f0 = ${d.load("distributions", "offset")};
  let f1 = ${d.load("distributions", "offset + 1u")};
  let f2 = ${d.load("distributions", "offset + 2u")};
  let f3 = ${d.load("distributions", "offset + 3u")};
  let f4 = ${d.load("distributions", "offset + 4u")};
  let f5 = ${d.load("distributions", "offset + 5u")};
  let f6 = ${d.load("distributions", "offset + 6u")};
  let f7 = ${d.load("distributions", "offset + 7u")};
  let f8 = ${d.load("distributions", "offset + 8u")};
  let density = max(f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8, 1e-6);
  return vec2<f32>(
    f1 - f3 + f5 - f6 - f7 + f8,
    f2 - f4 + f5 + f6 - f7 - f8,
  ) / density;
}

fn couplingForResponseTime(responseTime: f32) -> f32 {
  if (responseTime <= 0.0) {
    return 1.0;
  }
  return 1.0 - exp(-cfl.temperatureTimestep / responseTime);
}

fn diffusivityAt(position: vec2<f32>) -> f32 {
  let phaseValue = clamp(bilinearSample(&phase, position), 0.0, 1.0);
  return mix(
    flow.carrierThermalDiffusivity,
    material.dispersedThermalDiffusivity,
    phaseValue,
  );
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= flow.grid.x || id.y >= flow.grid.y) {
    return;
  }
  let index = cellIndex(id.xy);
  if (flow.scenario == 4u) {
    temperatureDestination[index] = temperatureSource[index];
    return;
  }
  var boundaryTarget = temperatureSource[index];
  var boundaryResponseTime = -1.0;
  if (flow.scenario == 5u) {
    if (id.y == 0u) {
      boundaryTarget = flow.topTemperature;
      boundaryResponseTime = flow.coolingResponseTime;
    } else if (id.y + 1u == flow.grid.y) {
      let horizontal = f32(id.x) / f32(flow.grid.x - 1u);
      let onHeater = abs(horizontal - flow.heaterCenterX) <= 0.5 * flow.heaterWidth;
      boundaryTarget = select(
        flow.sideTemperature,
        flow.bottomTemperature,
        onHeater,
      );
      boundaryResponseTime = select(
        flow.coolingResponseTime,
        flow.heaterResponseTime,
        onHeater,
      );
    } else if (id.x == 0u || id.x + 1u == flow.grid.x) {
      boundaryTarget = flow.sideTemperature;
      boundaryResponseTime = flow.coolingResponseTime;
    }
  }
  if (
    flow.scenario != 2u &&
    flow.scenario != 3u &&
    flow.scenario != 5u &&
    id.y == 0u
  ) {
    temperatureDestination[index] = flow.topTemperature;
    return;
  }
  if (
    flow.scenario != 2u &&
    flow.scenario != 3u &&
    flow.scenario != 5u &&
    id.y + 1u == flow.grid.y
  ) {
    temperatureDestination[index] = flow.bottomTemperature;
    return;
  }

  let velocity = velocityAt(id.xy);
  let arrivalCenter = vec2<f32>(id.xy) + vec2<f32>(0.5);
  var departure = arrivalCenter - velocity * cfl.temperatureTimestep;
  if (periodic()) {
    departure = vec2<f32>(
      wrapFloat(departure.x, f32(flow.grid.x)),
      wrapFloat(departure.y, f32(flow.grid.y)),
    );
  } else {
    departure = clamp(
      departure,
      vec2<f32>(0.5),
      vec2<f32>(flow.grid) - vec2<f32>(0.5),
    );
  }
  let center = bilinearSample(&temperatureSource, departure);
  let west = bilinearSample(
    &temperatureSource,
    departure - vec2<f32>(1.0, 0.0),
  );
  let east = bilinearSample(
    &temperatureSource,
    departure + vec2<f32>(1.0, 0.0),
  );
  let north = bilinearSample(
    &temperatureSource,
    departure - vec2<f32>(0.0, 1.0),
  );
  let south = bilinearSample(
    &temperatureSource,
    departure + vec2<f32>(0.0, 1.0),
  );
  let centerDiffusivity = diffusivityAt(departure);
  let westDiffusivity = diffusivityAt(departure - vec2<f32>(1.0, 0.0));
  let eastDiffusivity = diffusivityAt(departure + vec2<f32>(1.0, 0.0));
  let northDiffusivity = diffusivityAt(departure - vec2<f32>(0.0, 1.0));
  let southDiffusivity = diffusivityAt(departure + vec2<f32>(0.0, 1.0));
  let diffusion =
    0.5 * (centerDiffusivity + westDiffusivity) * (west - center) +
    0.5 * (centerDiffusivity + eastDiffusivity) * (east - center) +
    0.5 * (centerDiffusivity + northDiffusivity) * (north - center) +
    0.5 * (centerDiffusivity + southDiffusivity) * (south - center);
  let transported = center + cfl.temperatureTimestep * diffusion;
  let boundaryCoupling = select(
    couplingForResponseTime(boundaryResponseTime),
    0.0,
    boundaryResponseTime < 0.0,
  );
  temperatureDestination[index] = mix(transported, boundaryTarget, boundaryCoupling);
}
`;
};

export const phaseDependentCollisionShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct FlowUniforms {
  grid: vec2<u32>,
  timestep: f32,
  thermalDiffusivity: f32,
  relaxationTime: f32,
  referenceTemperature: f32,
  thermalExpansion: f32,
  gravityY: f32,
  bottomTemperature: f32,
  topTemperature: f32,
  time: f32,
  scenario: u32,
}

struct MaterialUniforms {
  carrierDensityRatio: f32,
  dispersedDensityRatio: f32,
  carrierThermalExpansion: f32,
  dispersedThermalExpansion: f32,
  carrierRelaxationTime: f32,
  dispersedRelaxationTime: f32,
  surfaceTension: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  padding0: u32,
  bottomWettingCoefficient: f32,
  padding2: u32,
}

@group(0) @binding(0) var<storage, read> distributionsSource: ${d.arrayType};
@group(0) @binding(1) var<storage, read_write> distributionsPostCollision: ${d.arrayType};
@group(0) @binding(2) var<storage, read> temperature: array<f32>;
@group(0) @binding(3) var<uniform> flow: FlowUniforms;
@group(0) @binding(4) var<storage, read> phase: array<f32>;
@group(0) @binding(5) var<uniform> material: MaterialUniforms;

const directions = array<vec2<f32>, 9>(
  vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
  vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
  vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
);
const weights = array<f32, 9>(
  4.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0,
  1.0 / 36.0, 1.0 / 36.0, 1.0 / 36.0, 1.0 / 36.0,
);

${createBottomWettingPhaseSamplerWgsl({
  gridExpression: "flow.grid",
  boundaryModeExpression: "material.boundaryMode",
  wettingCoefficientExpression: "material.bottomWettingCoefficient",
  phaseArrayName: "phase",
})}

fn gradientAt(position: vec2<i32>) -> vec2<f32> {
  return 0.5 * vec2<f32>(
    phaseAt(position + vec2<i32>(1, 0)) - phaseAt(position - vec2<i32>(1, 0)),
    phaseAt(position + vec2<i32>(0, 1)) - phaseAt(position - vec2<i32>(0, 1)),
  );
}

fn normalAt(position: vec2<i32>) -> vec2<f32> {
  let gradient = gradientAt(position);
  let magnitude = length(gradient);
  return select(vec2<f32>(0.0), gradient / magnitude, magnitude > material.normalEpsilon);
}

fn curvatureAt(position: vec2<i32>) -> f32 {
  return -0.5 * (
    normalAt(position + vec2<i32>(1, 0)).x -
      normalAt(position - vec2<i32>(1, 0)).x +
    normalAt(position + vec2<i32>(0, 1)).y -
      normalAt(position - vec2<i32>(0, 1)).y
  );
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= flow.grid.x || id.y >= flow.grid.y) {
    return;
  }
  let cell = id.y * flow.grid.x + id.x;
  let offset = cell * 9u;
  var density = 0.0;
  var rawMomentum = vec2<f32>(0.0);
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = ${d.load("distributionsSource", "offset + direction")};
    density += distribution;
    rawMomentum += distribution * directions[direction];
  }
  density = max(density, 1e-6);
  let phaseValue = clamp(phase[cell], 0.0, 1.0);
  let temperatureDelta = temperature[cell] - flow.referenceTemperature;
  let carrierDensityRatio = material.carrierDensityRatio *
    (1.0 - material.carrierThermalExpansion * temperatureDelta);
  let dispersedDensityRatio = material.dispersedDensityRatio *
    (1.0 - material.dispersedThermalExpansion * temperatureDelta);
  let modeledDensityRatio = mix(
    carrierDensityRatio,
    dispersedDensityRatio,
    phaseValue,
  );
  let buoyancyForce = vec2<f32>(
    0.0,
    (modeledDensityRatio - 1.0) * flow.gravityY,
  );
  let position = vec2<i32>(id.xy);
  let capillaryForce = material.surfaceTension *
    curvatureAt(position) * gradientAt(position);
  let force = buoyancyForce + capillaryForce;
  let relaxationTime = mix(
    material.carrierRelaxationTime,
    material.dispersedRelaxationTime,
    phaseValue,
  );
  let inverseRelaxationTime = 1.0 / relaxationTime;
  let velocity = (rawMomentum + 0.5 * force) / density;
  let velocitySquared = dot(velocity, velocity);
  let forcePrefactor = 1.0 - 0.5 * inverseRelaxationTime;

  for (var direction = 0u; direction < 9u; direction++) {
    let latticeVelocity = directions[direction];
    let directionDotVelocity = dot(latticeVelocity, velocity);
    let directionDotForce = dot(latticeVelocity, force);
    let equilibrium = weights[direction] * density *
      (1.0 + 3.0 * directionDotVelocity +
        4.5 * directionDotVelocity * directionDotVelocity -
        1.5 * velocitySquared);
    let forcingTerm = weights[direction] *
      (3.0 * dot(latticeVelocity - velocity, force) +
        9.0 * directionDotVelocity * directionDotForce);
    let distribution = ${d.load("distributionsSource", "offset + direction")};
    ${d.store(
      "distributionsPostCollision",
      "offset + direction",
      "distribution - inverseRelaxationTime * (distribution - equilibrium) + forcePrefactor * forcingTerm",
    )}
  }
}
`;
};

export const phaseFieldUpdateShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct PhaseUniforms {
  grid: vec2<u32>,
  timestep: f32,
  mobility: f32,
  interfaceWidth: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  bottomWettingCoefficient: f32,
  bottomFilmPinnedCoreCells: u32,
  padding0: u32,
  padding1: u32,
  padding2: u32,
}

@group(0) @binding(0) var<storage, read> source: array<f32>;
@group(0) @binding(1) var<storage, read_write> destination: array<f32>;
@group(0) @binding(2) var<uniform> params: PhaseUniforms;
@group(0) @binding(3) var<storage, read> distributions: ${d.arrayType};
@group(0) @binding(4) var<storage, read_write> compensation: array<f32>;

fn indexAt(position: vec2<i32>) -> u32 {
  let resolved = resolvedPhasePosition(position);
  return resolved.y * params.grid.x + resolved.x;
}

${createBottomWettingPhaseSamplerWgsl({
  gridExpression: "params.grid",
  boundaryModeExpression: "params.boundaryMode",
  wettingCoefficientExpression: "params.bottomWettingCoefficient",
  phaseArrayName: "source",
})}

fn normalAt(position: vec2<i32>) -> vec2<f32> {
  let gradient = 0.5 * vec2<f32>(
    phaseAt(position + vec2<i32>(1, 0)) - phaseAt(position - vec2<i32>(1, 0)),
    phaseAt(position + vec2<i32>(0, 1)) - phaseAt(position - vec2<i32>(0, 1)),
  );
  let magnitude = length(gradient);
  return select(vec2<f32>(0.0), gradient / magnitude, magnitude > params.normalEpsilon);
}

fn compressionAt(position: vec2<i32>) -> f32 {
  let phase = phaseAt(position);
  return 4.0 * phase * (1.0 - phase) / params.interfaceWidth;
}

fn velocityAt(position: vec2<i32>) -> vec2<f32> {
  let offset = indexAt(position) * 9u;
  let directions = array<vec2<f32>, 9>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
  );
  var density = 0.0;
  var momentum = vec2<f32>(0.0);
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = ${d.load("distributions", "offset + direction")};
    density += distribution;
    momentum += distribution * directions[direction];
  }
  return momentum / max(density, 1e-6);
}

fn regularizationFlux(a: vec2<i32>, b: vec2<i32>, axis: u32) -> f32 {
  if (crossesImpermeablePhaseBoundary(a, b)) {
    return 0.0;
  }
  let gradient = phaseAt(b) - phaseAt(a);
  let faceNormal = 0.5 * (normalAt(a) + normalAt(b));
  let faceCompression = 0.5 * (compressionAt(a) + compressionAt(b));
  let normalComponent = select(faceNormal.x, faceNormal.y, axis == 1u);
  let faceVelocityVector = 0.5 * (velocityAt(a) + velocityAt(b));
  let sampledFaceVelocity = select(faceVelocityVector.x, faceVelocityVector.y, axis == 1u);
  let faceVelocity = select(
    sampledFaceVelocity,
    0.0,
    crossesBottomWallFreeEnergyBoundary(a, b),
  );
  let upwindPhase = select(phaseAt(b), phaseAt(a), faceVelocity >= 0.0);
  return faceVelocity * upwindPhase -
    params.mobility * (gradient - faceCompression * normalComponent);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let cell = vec2<i32>(id.xy);
  let east = regularizationFlux(cell, cell + vec2<i32>(1, 0), 0u);
  let west = regularizationFlux(cell - vec2<i32>(1, 0), cell, 0u);
  let south = regularizationFlux(cell, cell + vec2<i32>(0, 1), 1u);
  let north = regularizationFlux(cell - vec2<i32>(0, 1), cell, 1u);
  let divergence = east - west + south - north;
  let index = indexAt(cell);
  let increment = -params.timestep * divergence;
  let correctedIncrement = increment - compensation[index];
  let updated = phaseAt(cell) + correctedIncrement;
  compensation[index] = (updated - phaseAt(cell)) - correctedIncrement;
  destination[index] = updated;
  if (params.bottomFilmPinnedCoreCells > 0u &&
      id.y >= params.grid.y - params.bottomFilmPinnedCoreCells) {
    destination[index] = 1.0;
    compensation[index] = 0.0;
  }
}
`;
};

export const waxMassProjectionPartialShader = /* wgsl */ `
struct ProjectionUniforms {
  targetWaxMass: f32,
  weightEpsilon: f32,
  enabled: u32,
  gridWidth: u32,
  gridHeight: u32,
  reduceInputOffset: u32,
  reduceInputCount: u32,
  reduceOutputOffset: u32,
  finalOffset: u32,
  pinnedCoreCells: u32,
  interfaceWidthCells: f32,
  padding: u32,
}

struct ProjectionPartial {
  mass: f32,
  weight: f32,
  bottomDeficit: f32,
  addWeight: f32,
  removeWeight: f32,
  bottomMinimumPhi: f32,
  bottomCoverage: f32,
}

@group(0) @binding(0) var<storage, read> phase: array<f32>;
@group(0) @binding(1) var<uniform> params: ProjectionUniforms;
@group(0) @binding(2) var<storage, read_write> partial: array<ProjectionPartial>;

var<workgroup> partialMass: array<f32, 64>;
var<workgroup> partialWeight: array<f32, 64>;
var<workgroup> partialBottomDeficit: array<f32, 64>;
var<workgroup> partialAddWeight: array<f32, 64>;
var<workgroup> partialRemoveWeight: array<f32, 64>;
var<workgroup> partialBottomMinimumPhi: array<f32, 64>;
var<workgroup> partialBottomCoverage: array<f32, 64>;

fn bottomFilmMinimumPhase(distance: f32) -> f32 {
  if (params.pinnedCoreCells == 0u) {
    return 0.0;
  }
  if (distance < f32(params.pinnedCoreCells)) {
    return 1.0;
  }
  return 0.5 * (1.0 + tanh(
    2.0 * (f32(params.pinnedCoreCells) - distance) / params.interfaceWidthCells,
  ));
}

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) localIndex: u32,
  @builtin(workgroup_id) workgroup: vec3<u32>,
) {
  let inside = id.x < params.gridWidth && id.y < params.gridHeight;
  let cell = min(id.y, params.gridHeight - 1u) * params.gridWidth +
    min(id.x, params.gridWidth - 1u);
  let value = phase[cell];
  let clamped = clamp(value, 0.0, 1.0);
  let weight = max(0.0, 4.0 * clamped * (1.0 - clamped));
  let distance = f32(params.gridHeight - 1u - min(id.y, params.gridHeight - 1u));
  let minimum = bottomFilmMinimumPhase(distance);
  let inFilmBand = minimum > 0.0;
  let inCore = inside && distance < f32(params.pinnedCoreCells);
  partialMass[localIndex] = select(0.0, value, inside);
  partialWeight[localIndex] = select(0.0, weight, inside);
  partialBottomDeficit[localIndex] = select(
    0.0,
    max(0.0, minimum - value),
    inside,
  );
  partialAddWeight[localIndex] = select(
    0.0,
    weight * (1.0 - clamped),
    inside && !inFilmBand,
  );
  partialRemoveWeight[localIndex] = select(
    0.0,
    weight * clamped,
    inside && !inFilmBand,
  );
  partialBottomMinimumPhi[localIndex] = select(3.0e38, value, inCore);
  partialBottomCoverage[localIndex] = select(
    0.0,
    select(0.0, 1.0, value >= 0.5),
    inCore,
  );
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (localIndex < stride) {
      partialMass[localIndex] += partialMass[localIndex + stride];
      partialWeight[localIndex] += partialWeight[localIndex + stride];
      partialBottomDeficit[localIndex] += partialBottomDeficit[localIndex + stride];
      partialAddWeight[localIndex] += partialAddWeight[localIndex + stride];
      partialRemoveWeight[localIndex] += partialRemoveWeight[localIndex + stride];
      partialBottomMinimumPhi[localIndex] = min(
        partialBottomMinimumPhi[localIndex],
        partialBottomMinimumPhi[localIndex + stride],
      );
      partialBottomCoverage[localIndex] += partialBottomCoverage[localIndex + stride];
    }
    workgroupBarrier();
  }
  if (localIndex == 0u) {
    let workgroupsX = (params.gridWidth + 7u) / 8u;
    let level0 = workgroup.y * workgroupsX + workgroup.x;
    partial[level0].mass = partialMass[0];
    partial[level0].weight = partialWeight[0];
    partial[level0].bottomDeficit = partialBottomDeficit[0];
    partial[level0].addWeight = partialAddWeight[0];
    partial[level0].removeWeight = partialRemoveWeight[0];
    partial[level0].bottomMinimumPhi = partialBottomMinimumPhi[0];
    partial[level0].bottomCoverage = partialBottomCoverage[0];
  }
}
`;

export const waxMassProjectionReduceShader = /* wgsl */ `
struct ProjectionUniforms {
  targetWaxMass: f32,
  weightEpsilon: f32,
  enabled: u32,
  gridWidth: u32,
  gridHeight: u32,
  reduceInputOffset: u32,
  reduceInputCount: u32,
  reduceOutputOffset: u32,
  finalOffset: u32,
  pinnedCoreCells: u32,
  interfaceWidthCells: f32,
  padding: u32,
}

struct ProjectionPartial {
  mass: f32,
  weight: f32,
  bottomDeficit: f32,
  addWeight: f32,
  removeWeight: f32,
  bottomMinimumPhi: f32,
  bottomCoverage: f32,
}

@group(0) @binding(0) var<storage, read_write> partial: array<ProjectionPartial>;
@group(0) @binding(1) var<uniform> params: ProjectionUniforms;

var<workgroup> partialMass: array<f32, 64>;
var<workgroup> partialWeight: array<f32, 64>;
var<workgroup> partialBottomDeficit: array<f32, 64>;
var<workgroup> partialAddWeight: array<f32, 64>;
var<workgroup> partialRemoveWeight: array<f32, 64>;
var<workgroup> partialBottomMinimumPhi: array<f32, 64>;
var<workgroup> partialBottomCoverage: array<f32, 64>;

@compute @workgroup_size(64)
fn main(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) localIndex: u32,
  @builtin(workgroup_id) workgroup: vec3<u32>,
) {
  let inputIndex = id.x;
  let inside = inputIndex < params.reduceInputCount;
  let safeIndex = params.reduceInputOffset +
    min(inputIndex, params.reduceInputCount - 1u);
  partialMass[localIndex] = select(0.0, partial[safeIndex].mass, inside);
  partialWeight[localIndex] = select(0.0, partial[safeIndex].weight, inside);
  partialBottomDeficit[localIndex] = select(
    0.0,
    partial[safeIndex].bottomDeficit,
    inside,
  );
  partialAddWeight[localIndex] = select(0.0, partial[safeIndex].addWeight, inside);
  partialRemoveWeight[localIndex] = select(0.0, partial[safeIndex].removeWeight, inside);
  partialBottomMinimumPhi[localIndex] = select(
    3.0e38,
    partial[safeIndex].bottomMinimumPhi,
    inside,
  );
  partialBottomCoverage[localIndex] = select(
    0.0,
    partial[safeIndex].bottomCoverage,
    inside,
  );
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (localIndex < stride) {
      partialMass[localIndex] += partialMass[localIndex + stride];
      partialWeight[localIndex] += partialWeight[localIndex + stride];
      partialBottomDeficit[localIndex] += partialBottomDeficit[localIndex + stride];
      partialAddWeight[localIndex] += partialAddWeight[localIndex + stride];
      partialRemoveWeight[localIndex] += partialRemoveWeight[localIndex + stride];
      partialBottomMinimumPhi[localIndex] = min(
        partialBottomMinimumPhi[localIndex],
        partialBottomMinimumPhi[localIndex + stride],
      );
      partialBottomCoverage[localIndex] += partialBottomCoverage[localIndex + stride];
    }
    workgroupBarrier();
  }
  if (localIndex == 0u) {
    partial[params.reduceOutputOffset + workgroup.x].mass = partialMass[0];
    partial[params.reduceOutputOffset + workgroup.x].weight = partialWeight[0];
    partial[params.reduceOutputOffset + workgroup.x].bottomDeficit =
      partialBottomDeficit[0];
    partial[params.reduceOutputOffset + workgroup.x].addWeight = partialAddWeight[0];
    partial[params.reduceOutputOffset + workgroup.x].removeWeight =
      partialRemoveWeight[0];
    partial[params.reduceOutputOffset + workgroup.x].bottomMinimumPhi =
      partialBottomMinimumPhi[0];
    partial[params.reduceOutputOffset + workgroup.x].bottomCoverage =
      partialBottomCoverage[0];
  }
}
`;

export const waxMassProjectionCorrectionShader = /* wgsl */ `
struct ProjectionUniforms {
  targetWaxMass: f32,
  weightEpsilon: f32,
  enabled: u32,
  gridWidth: u32,
  gridHeight: u32,
  reduceInputOffset: u32,
  reduceInputCount: u32,
  reduceOutputOffset: u32,
  finalOffset: u32,
  pinnedCoreCells: u32,
  interfaceWidthCells: f32,
  padding: u32,
}

struct ProjectionPartial {
  mass: f32,
  weight: f32,
  bottomDeficit: f32,
  addWeight: f32,
  removeWeight: f32,
  bottomMinimumPhi: f32,
  bottomCoverage: f32,
}

struct ProjectionDiagnostics {
  latestMassBits: u32,
  latestErrorBits: u32,
  latestCorrectionBits: u32,
  maximumAbsoluteErrorBits: u32,
  bottomDeficitBits: u32,
  bottomRefillAppliedBits: u32,
  interfaceTransferBits: u32,
  unappliedResidualBits: u32,
  bottomMinimumPhiBits: u32,
  bottomCoverageBits: u32,
  maximumCorrectionAppliedBits: u32,
  cumulativeBottomRefillAppliedBits: u32,
  cumulativeInterfaceTransferPositiveBits: u32,
  cumulativeInterfaceTransferNegativeBits: u32,
}

@group(0) @binding(0) var<storage, read_write> phase: array<f32>;
@group(0) @binding(1) var<storage, read_write> compensation: array<f32>;
@group(0) @binding(2) var<uniform> params: ProjectionUniforms;
@group(0) @binding(3) var<storage, read> partial: array<ProjectionPartial>;
@group(0) @binding(4) var<storage, read_write> diagnostics: ProjectionDiagnostics;

fn bottomFilmMinimumPhase(distance: f32) -> f32 {
  if (params.pinnedCoreCells == 0u) {
    return 0.0;
  }
  if (distance < f32(params.pinnedCoreCells)) {
    return 1.0;
  }
  return 0.5 * (1.0 + tanh(
    2.0 * (f32(params.pinnedCoreCells) - distance) / params.interfaceWidthCells,
  ));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (params.enabled == 0u) {
    return;
  }
  if (id.x >= params.gridWidth || id.y >= params.gridHeight) {
    return;
  }
  let mass = partial[params.finalOffset].mass;
  let totalWeight = partial[params.finalOffset].weight;
  let massError = params.targetWaxMass - mass;
  if (id.x == 0u && id.y == 0u) {
    diagnostics.latestMassBits = bitcast<u32>(mass);
    diagnostics.latestErrorBits = bitcast<u32>(massError);
    diagnostics.latestCorrectionBits = bitcast<u32>(massError);
    let previousMaximum = bitcast<f32>(diagnostics.maximumAbsoluteErrorBits);
    diagnostics.maximumAbsoluteErrorBits = bitcast<u32>(
      max(previousMaximum, abs(massError)),
    );
  }
  if (params.pinnedCoreCells == 0u) {
    if (!(totalWeight > params.weightEpsilon)) {
      return;
    }
    let index = id.y * params.gridWidth + id.x;
    let phaseValue = phase[index];
    let clamped = clamp(phaseValue, 0.0, 1.0);
    let weight = max(0.0, 4.0 * clamped * (1.0 - clamped));
    let increment = massError * weight / totalWeight;
    let correctedIncrement = increment - compensation[index];
    let updated = phaseValue + correctedIncrement;
    compensation[index] = (updated - phaseValue) - correctedIncrement;
    phase[index] = updated;
    return;
  }
  let bottomDeficit = partial[params.finalOffset].bottomDeficit;
  let addWeightSum = partial[params.finalOffset].addWeight;
  let removeWeightSum = partial[params.finalOffset].removeWeight;
  let requestedTransfer = massError - bottomDeficit;
  var scale = 1.0;
  if (requestedTransfer > params.weightEpsilon) {
    scale = select(
      0.0,
      min(1.0, requestedTransfer / addWeightSum),
      addWeightSum > params.weightEpsilon,
    );
  } else if (requestedTransfer < -params.weightEpsilon) {
    scale = select(
      0.0,
      min(1.0, -requestedTransfer / removeWeightSum),
      removeWeightSum > params.weightEpsilon,
    );
  }
  let bottomRefillApplied = bottomDeficit * scale;
  let interfaceTransferApplied = requestedTransfer * scale;
  if (id.x == 0u && id.y == 0u) {
    diagnostics.bottomDeficitBits = bitcast<u32>(bottomDeficit);
    diagnostics.bottomRefillAppliedBits = bitcast<u32>(bottomRefillApplied);
    diagnostics.interfaceTransferBits = bitcast<u32>(interfaceTransferApplied);
    diagnostics.unappliedResidualBits = bitcast<u32>(
      massError - (bottomRefillApplied + interfaceTransferApplied),
    );
    diagnostics.bottomMinimumPhiBits = bitcast<u32>(
      partial[params.finalOffset].bottomMinimumPhi,
    );
    diagnostics.bottomCoverageBits = bitcast<u32>(
      partial[params.finalOffset].bottomCoverage,
    );
    let correctionApplied = bottomRefillApplied + interfaceTransferApplied;
    diagnostics.maximumCorrectionAppliedBits = bitcast<u32>(
      max(
        bitcast<f32>(diagnostics.maximumCorrectionAppliedBits),
        abs(correctionApplied),
      ),
    );
    diagnostics.cumulativeBottomRefillAppliedBits = bitcast<u32>(
      bitcast<f32>(diagnostics.cumulativeBottomRefillAppliedBits) +
        bottomRefillApplied,
    );
    diagnostics.cumulativeInterfaceTransferPositiveBits = bitcast<u32>(
      bitcast<f32>(diagnostics.cumulativeInterfaceTransferPositiveBits) +
        max(0.0, interfaceTransferApplied),
    );
    diagnostics.cumulativeInterfaceTransferNegativeBits = bitcast<u32>(
      bitcast<f32>(diagnostics.cumulativeInterfaceTransferNegativeBits) +
        max(0.0, -interfaceTransferApplied),
    );
  }
  if (scale <= 0.0) {
    return;
  }
  let index = id.y * params.gridWidth + id.x;
  let phaseValue = phase[index];
  let clamped = clamp(phaseValue, 0.0, 1.0);
  let distance = f32(params.gridHeight - 1u - id.y);
  let minimum = bottomFilmMinimumPhase(distance);
  var increment = 0.0;
  if (minimum > 0.0) {
    increment = max(0.0, minimum - phaseValue) * scale;
  } else if (interfaceTransferApplied > 0.0) {
    let weight = max(0.0, 4.0 * clamped * (1.0 - clamped));
    increment = interfaceTransferApplied * weight * (1.0 - clamped) / addWeightSum;
  } else if (interfaceTransferApplied < 0.0) {
    let weight = max(0.0, 4.0 * clamped * (1.0 - clamped));
    increment = interfaceTransferApplied * weight * clamped / removeWeightSum;
  }
  if (increment != 0.0) {
    let correctedIncrement = increment - compensation[index];
    let updated = phaseValue + correctedIncrement;
    compensation[index] = (updated - phaseValue) - correctedIncrement;
    phase[index] = updated;
  }
}
`;

/**
 * Shared WGSL layout for the compact phase-field diagnostic output. Both the
 * Validation diagnostics shader and the Product operational (non-finite only)
 * shader write into a buffer with this exact layout, so the CPU decoder uses
 * the same offsets regardless of the active diagnostics profile.
 */
const diagnosticOutputStructWgsl = /* wgsl */ `
struct DiagnosticOutput {
  nonFiniteCellCount: atomic<u32>,
  minimumPhaseOrdered: atomic<u32>,
  maximumPhaseOrdered: atomic<u32>,
  phaseMassBits: atomic<u32>,
  phaseMomentXBits: atomic<u32>,
  maximumSpeedBits: atomic<u32>,
  phaseMomentYBits: atomic<u32>,
  insideDensitySumBits: atomic<u32>,
  outsideDensitySumBits: atomic<u32>,
  insideCellCount: atomic<u32>,
  outsideCellCount: atomic<u32>,
  midpointPhaseBits: atomic<u32>,
  phaseTemperatureSumBits: atomic<u32>,
  bottomContactAngleMilliDegreesSum: atomic<u32>,
  bottomContactAngleSampleCount: atomic<u32>,
  bottomPhaseMassFixed: atomic<u32>,
  minimumTemperatureOrdered: atomic<u32>,
  maximumTemperatureOrdered: atomic<u32>,
  phaseNonFiniteCellCount: atomic<u32>,
  temperatureNonFiniteCellCount: atomic<u32>,
  distributionNonFiniteCellCount: atomic<u32>,
  speedNonFiniteCellCount: atomic<u32>,
  fullyFiniteCellCount: atomic<u32>,
  finitePhaseCellCount: atomic<u32>,
  finiteTemperatureCellCount: atomic<u32>,
  finiteDistributionCellCount: atomic<u32>,
  finiteSpeedCellCount: atomic<u32>,
}
`;

export const phaseFieldDiagnosticsShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct PhaseUniforms {
  grid: vec2<u32>,
  timestep: f32,
  mobility: f32,
  interfaceWidth: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  bottomWettingCoefficient: f32,
}

${diagnosticOutputStructWgsl}

struct RowDiagnostic {
  waxDominantCellCount: atomic<u32>,
  phaseMassFixed: atomic<u32>,
}

@group(0) @binding(0) var<storage, read> phase: array<f32>;
@group(0) @binding(1) var<storage, read_write> output: DiagnosticOutput;
@group(0) @binding(2) var<uniform> params: PhaseUniforms;
@group(0) @binding(3) var<storage, read> distributions: ${d.arrayType};
@group(0) @binding(4) var<storage, read> temperature: array<f32>;
@group(0) @binding(5) var<storage, read_write> rows: array<RowDiagnostic>;

fn isNonFinite(value: f32) -> bool {
  return !(value >= -3.0e38 && value <= 3.0e38);
}

fn orderedFloatBits(value: f32) -> u32 {
  let bits = bitcast<u32>(value);
  return select(~bits, bits | 0x80000000u, (bits & 0x80000000u) == 0u);
}

fn atomicAddFloat(destination: ptr<storage, atomic<u32>, read_write>, value: f32) {
  var oldBits = atomicLoad(destination);
  loop {
    let result = atomicCompareExchangeWeak(
      destination,
      oldBits,
      bitcast<u32>(bitcast<f32>(oldBits) + value),
    );
    if (result.exchanged) {
      break;
    }
    oldBits = result.old_value;
  }
}

var<workgroup> minimumPhase: array<f32, 64>;
var<workgroup> maximumPhase: array<f32, 64>;
var<workgroup> phaseMass: array<f32, 64>;
var<workgroup> phaseMomentX: array<f32, 64>;
var<workgroup> maximumSpeed: array<f32, 64>;
var<workgroup> phaseMomentY: array<f32, 64>;
var<workgroup> insideDensity: array<f32, 64>;
var<workgroup> outsideDensity: array<f32, 64>;
var<workgroup> insideCount: array<u32, 64>;
var<workgroup> outsideCount: array<u32, 64>;
var<workgroup> invalidCount: array<u32, 64>;
var<workgroup> phaseTemperature: array<f32, 64>;
var<workgroup> minimumTemperature: array<f32, 64>;
var<workgroup> maximumTemperature: array<f32, 64>;
var<workgroup> phaseInvalidCount: array<u32, 64>;
var<workgroup> temperatureInvalidCount: array<u32, 64>;
var<workgroup> distributionInvalidCount: array<u32, 64>;
var<workgroup> speedInvalidCount: array<u32, 64>;
var<workgroup> fullyFiniteCount: array<u32, 64>;
var<workgroup> phaseFiniteCount: array<u32, 64>;
var<workgroup> temperatureFiniteCount: array<u32, 64>;
var<workgroup> distributionFiniteCount: array<u32, 64>;
var<workgroup> speedFiniteCount: array<u32, 64>;

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) localIndex: u32,
) {
  let inside = id.x < params.grid.x && id.y < params.grid.y;
  let cell = min(id.y, params.grid.y - 1u) * params.grid.x + min(id.x, params.grid.x - 1u);
  let value = phase[cell];
  let temperatureValue = temperature[cell];
  let offset = cell * 9u;
  let directions = array<vec2<f32>, 9>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
  );
  var density = 0.0;
  var momentum = vec2<f32>(0.0);
  let phaseInvalid = inside && isNonFinite(value);
  let temperatureInvalid = inside && isNonFinite(temperatureValue);
  var distributionInvalid = false;
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = ${d.load("distributions", "offset + direction")};
    distributionInvalid = distributionInvalid || (inside && isNonFinite(distribution));
    density += distribution;
    momentum += distribution * directions[direction];
  }
  let speed = length(momentum / max(density, 1e-6));
  let speedInvalid = inside && isNonFinite(speed);
  let invalid = phaseInvalid || temperatureInvalid || distributionInvalid || speedInvalid;
  let phaseFinite = inside && !phaseInvalid;
  let temperatureFinite = inside && !temperatureInvalid;
  let distributionFinite = inside && !distributionInvalid;
  let speedFinite = inside && !speedInvalid;
  let fullyFinite = inside && !invalid;
  minimumPhase[localIndex] = select(3.0e38, value, phaseFinite);
  maximumPhase[localIndex] = select(-3.0e38, value, phaseFinite);
  phaseMass[localIndex] = select(0.0, value, phaseFinite);
  phaseMomentX[localIndex] = select(0.0, value * f32(id.x), phaseFinite);
  maximumSpeed[localIndex] = select(0.0, speed, speedFinite);
  phaseMomentY[localIndex] = select(0.0, value * f32(id.y), phaseFinite);
  let isInsidePhase = fullyFinite && value > 0.9;
  let isOutsidePhase = fullyFinite && value < 0.1;
  insideDensity[localIndex] = select(0.0, density, isInsidePhase);
  outsideDensity[localIndex] = select(0.0, density, isOutsidePhase);
  insideCount[localIndex] = select(0u, 1u, isInsidePhase);
  outsideCount[localIndex] = select(0u, 1u, isOutsidePhase);
  invalidCount[localIndex] = select(0u, 1u, invalid);
  phaseTemperature[localIndex] = select(
    0.0,
    value * temperatureValue,
    phaseFinite && temperatureFinite,
  );
  minimumTemperature[localIndex] = select(3.0e38, temperatureValue, temperatureFinite);
  maximumTemperature[localIndex] = select(-3.0e38, temperatureValue, temperatureFinite);
  phaseInvalidCount[localIndex] = select(0u, 1u, phaseInvalid);
  temperatureInvalidCount[localIndex] = select(0u, 1u, temperatureInvalid);
  distributionInvalidCount[localIndex] = select(0u, 1u, distributionInvalid);
  speedInvalidCount[localIndex] = select(0u, 1u, speedInvalid);
  fullyFiniteCount[localIndex] = select(0u, 1u, fullyFinite);
  phaseFiniteCount[localIndex] = select(0u, 1u, phaseFinite);
  temperatureFiniteCount[localIndex] = select(0u, 1u, temperatureFinite);
  distributionFiniteCount[localIndex] = select(0u, 1u, distributionFinite);
  speedFiniteCount[localIndex] = select(0u, 1u, speedFinite);
  if (phaseFinite) {
    if (value >= 0.5) {
      atomicAdd(&rows[id.y].waxDominantCellCount, 1u);
    }
    atomicAdd(
      &rows[id.y].phaseMassFixed,
      u32(round(clamp(value, 0.0, 1.0) * 65535.0)),
    );
    if (id.y == params.grid.y - 1u) {
      atomicAdd(
        &output.bottomPhaseMassFixed,
        u32(round(clamp(value, 0.0, 1.0) * 65535.0)),
      );
      let westX = select(id.x - 1u, 0u, id.x == 0u);
      let eastX = min(id.x + 1u, params.grid.x - 1u);
      let west = phase[id.y * params.grid.x + westX];
      let east = phase[id.y * params.grid.x + eastX];
      let tangent = 0.5 * (east - west);
      let north = phase[(id.y - 1u) * params.grid.x + id.x];
      let measuredOutwardGradient = value - north;
      let gradientMagnitude = length(vec2<f32>(tangent, measuredOutwardGradient));
      if (value > 0.05 && value < 0.95 && gradientMagnitude > params.normalEpsilon) {
        let measuredAngle = degrees(acos(clamp(
          -measuredOutwardGradient / gradientMagnitude,
          -1.0,
          1.0,
        )));
        atomicAdd(
          &output.bottomContactAngleMilliDegreesSum,
          u32(round(measuredAngle * 1000.0)),
        );
        atomicAdd(&output.bottomContactAngleSampleCount, 1u);
      }
    }
  }
  workgroupBarrier();

  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (localIndex < stride) {
      let other = localIndex + stride;
      minimumPhase[localIndex] = min(minimumPhase[localIndex], minimumPhase[other]);
      maximumPhase[localIndex] = max(maximumPhase[localIndex], maximumPhase[other]);
      phaseMass[localIndex] += phaseMass[other];
      phaseMomentX[localIndex] += phaseMomentX[other];
      maximumSpeed[localIndex] = max(maximumSpeed[localIndex], maximumSpeed[other]);
      phaseMomentY[localIndex] += phaseMomentY[other];
      insideDensity[localIndex] += insideDensity[other];
      outsideDensity[localIndex] += outsideDensity[other];
      insideCount[localIndex] += insideCount[other];
      outsideCount[localIndex] += outsideCount[other];
      invalidCount[localIndex] += invalidCount[other];
      phaseTemperature[localIndex] += phaseTemperature[other];
      minimumTemperature[localIndex] = min(minimumTemperature[localIndex], minimumTemperature[other]);
      maximumTemperature[localIndex] = max(maximumTemperature[localIndex], maximumTemperature[other]);
      phaseInvalidCount[localIndex] += phaseInvalidCount[other];
      temperatureInvalidCount[localIndex] += temperatureInvalidCount[other];
      distributionInvalidCount[localIndex] += distributionInvalidCount[other];
      speedInvalidCount[localIndex] += speedInvalidCount[other];
      fullyFiniteCount[localIndex] += fullyFiniteCount[other];
      phaseFiniteCount[localIndex] += phaseFiniteCount[other];
      temperatureFiniteCount[localIndex] += temperatureFiniteCount[other];
      distributionFiniteCount[localIndex] += distributionFiniteCount[other];
      speedFiniteCount[localIndex] += speedFiniteCount[other];
    }
    workgroupBarrier();
  }

  if (localIndex == 0u) {
    atomicAdd(&output.nonFiniteCellCount, invalidCount[0]);
    atomicMin(&output.minimumPhaseOrdered, orderedFloatBits(minimumPhase[0]));
    atomicMax(&output.maximumPhaseOrdered, orderedFloatBits(maximumPhase[0]));
    atomicAddFloat(&output.phaseMassBits, phaseMass[0]);
    atomicAddFloat(&output.phaseMomentXBits, phaseMomentX[0]);
    atomicMax(&output.maximumSpeedBits, bitcast<u32>(maximumSpeed[0]));
    atomicAddFloat(&output.phaseMomentYBits, phaseMomentY[0]);
    atomicAddFloat(&output.insideDensitySumBits, insideDensity[0]);
    atomicAddFloat(&output.outsideDensitySumBits, outsideDensity[0]);
    atomicAdd(&output.insideCellCount, insideCount[0]);
    atomicAdd(&output.outsideCellCount, outsideCount[0]);
    atomicAddFloat(&output.phaseTemperatureSumBits, phaseTemperature[0]);
    atomicMin(&output.minimumTemperatureOrdered, orderedFloatBits(minimumTemperature[0]));
    atomicMax(&output.maximumTemperatureOrdered, orderedFloatBits(maximumTemperature[0]));
    atomicAdd(&output.phaseNonFiniteCellCount, phaseInvalidCount[0]);
    atomicAdd(&output.temperatureNonFiniteCellCount, temperatureInvalidCount[0]);
    atomicAdd(&output.distributionNonFiniteCellCount, distributionInvalidCount[0]);
    atomicAdd(&output.speedNonFiniteCellCount, speedInvalidCount[0]);
    atomicAdd(&output.fullyFiniteCellCount, fullyFiniteCount[0]);
    atomicAdd(&output.finitePhaseCellCount, phaseFiniteCount[0]);
    atomicAdd(&output.finiteTemperatureCellCount, temperatureFiniteCount[0]);
    atomicAdd(&output.finiteDistributionCellCount, distributionFiniteCount[0]);
    atomicAdd(&output.finiteSpeedCellCount, speedFiniteCount[0]);
  }
  if (inside && id.x == params.grid.x / 2u && id.y == params.grid.y / 2u) {
    atomicStore(&output.midpointPhaseBits, bitcast<u32>(value));
  }
}
`;
};

/**
 * Product-profile operational diagnostics. This shader performs only the
 * hard-failure detection (non-finite counts by field plus finite sample
 * counts) needed for automatic pause. It writes into the same compact
 * `DiagnosticOutput` buffer as the full Validation shader but has no
 * diagnostic-only row/image binding, so Product never allocates, dispatches,
 * or copies per-row Wax shape data.
 */
export const phaseFieldOperationalDiagnosticsShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct PhaseUniforms {
  grid: vec2<u32>,
  timestep: f32,
  mobility: f32,
  interfaceWidth: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  bottomWettingCoefficient: f32,
}

${diagnosticOutputStructWgsl}

@group(0) @binding(0) var<storage, read> phase: array<f32>;
@group(0) @binding(1) var<storage, read_write> output: DiagnosticOutput;
@group(0) @binding(2) var<uniform> params: PhaseUniforms;
@group(0) @binding(3) var<storage, read> distributions: ${d.arrayType};
@group(0) @binding(4) var<storage, read> temperature: array<f32>;

fn isNonFinite(value: f32) -> bool {
  return !(value >= -3.0e38 && value <= 3.0e38);
}

var<workgroup> invalidCount: array<u32, 64>;
var<workgroup> phaseInvalidCount: array<u32, 64>;
var<workgroup> temperatureInvalidCount: array<u32, 64>;
var<workgroup> distributionInvalidCount: array<u32, 64>;
var<workgroup> speedInvalidCount: array<u32, 64>;
var<workgroup> fullyFiniteCount: array<u32, 64>;
var<workgroup> phaseFiniteCount: array<u32, 64>;
var<workgroup> temperatureFiniteCount: array<u32, 64>;
var<workgroup> distributionFiniteCount: array<u32, 64>;
var<workgroup> speedFiniteCount: array<u32, 64>;

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) localIndex: u32,
) {
  let inside = id.x < params.grid.x && id.y < params.grid.y;
  let cell = min(id.y, params.grid.y - 1u) * params.grid.x + min(id.x, params.grid.x - 1u);
  let value = phase[cell];
  let temperatureValue = temperature[cell];
  let offset = cell * 9u;
  let directions = array<vec2<f32>, 9>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
  );
  var density = 0.0;
  var momentum = vec2<f32>(0.0);
  let phaseInvalid = inside && isNonFinite(value);
  let temperatureInvalid = inside && isNonFinite(temperatureValue);
  var distributionInvalid = false;
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = ${d.load("distributions", "offset + direction")};
    distributionInvalid = distributionInvalid || (inside && isNonFinite(distribution));
    density += distribution;
    momentum += distribution * directions[direction];
  }
  let speed = length(momentum / max(density, 1e-6));
  let speedInvalid = inside && isNonFinite(speed);
  let invalid = phaseInvalid || temperatureInvalid || distributionInvalid || speedInvalid;
  let phaseFinite = inside && !phaseInvalid;
  let temperatureFinite = inside && !temperatureInvalid;
  let distributionFinite = inside && !distributionInvalid;
  let speedFinite = inside && !speedInvalid;
  let fullyFinite = inside && !invalid;
  invalidCount[localIndex] = select(0u, 1u, invalid);
  phaseInvalidCount[localIndex] = select(0u, 1u, phaseInvalid);
  temperatureInvalidCount[localIndex] = select(0u, 1u, temperatureInvalid);
  distributionInvalidCount[localIndex] = select(0u, 1u, distributionInvalid);
  speedInvalidCount[localIndex] = select(0u, 1u, speedInvalid);
  fullyFiniteCount[localIndex] = select(0u, 1u, fullyFinite);
  phaseFiniteCount[localIndex] = select(0u, 1u, phaseFinite);
  temperatureFiniteCount[localIndex] = select(0u, 1u, temperatureFinite);
  distributionFiniteCount[localIndex] = select(0u, 1u, distributionFinite);
  speedFiniteCount[localIndex] = select(0u, 1u, speedFinite);
  workgroupBarrier();

  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (localIndex < stride) {
      let other = localIndex + stride;
      invalidCount[localIndex] += invalidCount[other];
      phaseInvalidCount[localIndex] += phaseInvalidCount[other];
      temperatureInvalidCount[localIndex] += temperatureInvalidCount[other];
      distributionInvalidCount[localIndex] += distributionInvalidCount[other];
      speedInvalidCount[localIndex] += speedInvalidCount[other];
      fullyFiniteCount[localIndex] += fullyFiniteCount[other];
      phaseFiniteCount[localIndex] += phaseFiniteCount[other];
      temperatureFiniteCount[localIndex] += temperatureFiniteCount[other];
      distributionFiniteCount[localIndex] += distributionFiniteCount[other];
      speedFiniteCount[localIndex] += speedFiniteCount[other];
    }
    workgroupBarrier();
  }

  if (localIndex == 0u) {
    atomicAdd(&output.nonFiniteCellCount, invalidCount[0]);
    atomicAdd(&output.phaseNonFiniteCellCount, phaseInvalidCount[0]);
    atomicAdd(&output.temperatureNonFiniteCellCount, temperatureInvalidCount[0]);
    atomicAdd(&output.distributionNonFiniteCellCount, distributionInvalidCount[0]);
    atomicAdd(&output.speedNonFiniteCellCount, speedInvalidCount[0]);
    atomicAdd(&output.fullyFiniteCellCount, fullyFiniteCount[0]);
    atomicAdd(&output.finitePhaseCellCount, phaseFiniteCount[0]);
    atomicAdd(&output.finiteTemperatureCellCount, temperatureFiniteCount[0]);
    atomicAdd(&output.finiteDistributionCellCount, distributionFiniteCount[0]);
    atomicAdd(&output.finiteSpeedCellCount, speedFiniteCount[0]);
  }
}
`;
};

export const phaseFieldRenderShader = /* wgsl */ `
struct RenderUniforms {
  grid: vec2<u32>,
  viewport: vec2<u32>,
  carrierColor: vec3<f32>,
  waxColor: vec3<f32>,
  backgroundColor: vec3<f32>,
  interfaceColor: vec3<f32>,
  contourOpacity: f32,
  contourWidthPx: f32,
  visualEdge: f32,
  temperatureTint: f32,
}

@group(0) @binding(0) var<storage, read> phase: array<f32>;
@group(0) @binding(1) var<uniform> params: RenderUniforms;

struct VertexOutput { @builtin(position) position: vec4<f32> }

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  let positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0),
  );
  var output: VertexOutput;
  output.position = vec4<f32>(positions[vertexIndex], 0.0, 1.0);
  return output;
}

fn phaseAt(position: vec2<u32>) -> f32 {
  return phase[position.y * params.grid.x + position.x];
}

@fragment
fn fragmentMain(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = clamp(position.xy / vec2<f32>(params.viewport), vec2<f32>(0.0), vec2<f32>(0.999999));
  let gridPosition = uv * vec2<f32>(params.grid - 1u);
  let low = vec2<u32>(floor(gridPosition));
  let high = min(low + 1u, params.grid - 1u);
  let blend = fract(gridPosition);
  let a = mix(phaseAt(low), phaseAt(vec2<u32>(high.x, low.y)), blend.x);
  let b = mix(phaseAt(vec2<u32>(low.x, high.y)), phaseAt(high), blend.x);
  let value = clamp(mix(a, b, blend.y), 0.0, 1.0);

  // Material + interface band. visualEdge is the half-width of the band
  // centered on phi = 0.5: carrier fades to the interface color over
  // [0.5 - edge, 0.5] and the interface color fades to wax over
  // [0.5, 0.5 + edge], symmetric about phi = 0.5. With visualEdge = 0.5 this
  // is the exact Phase 3 piecewise-linear treatment; a smaller edge narrows
  // the band symmetrically without painting either side flat.
  let halfWidth = clamp(params.visualEdge, 0.02, 0.5);
  let lowerEdge = 0.5 - halfWidth;
  let upperEdge = 0.5 + halfWidth;

  let carrierToInterface = clamp(
    (value - lowerEdge) / halfWidth,
    0.0,
    1.0,
  );
  let interfaceToWax = clamp(
    (value - 0.5) / halfWidth,
    0.0,
    1.0,
  );

  let base = select(
    mix(params.carrierColor, params.interfaceColor, carrierToInterface),
    mix(params.interfaceColor, params.waxColor, interfaceToWax),
    value >= 0.5,
  );

  // Optional anti-aliased phi = 0.5 contour line (default opacity 0 = off).
  let aa = max(fwidth(value), 1e-6);
  let distanceToInterface = abs(value - 0.5);
  let contour = 1.0 - smoothstep(
    aa * params.contourWidthPx,
    aa * (params.contourWidthPx + 1.0),
    distanceToInterface,
  );
  let color = mix(base, params.interfaceColor, contour * params.contourOpacity);
  return vec4<f32>(color, 1.0);
}
`;

export const temperatureInteractionShader = /* wgsl */ `
struct InteractionUniforms {
  grid: vec2<u32>,
  center: vec2<f32>,
  radius: f32,
  targetTemperature: f32,
  padding: vec2<u32>,
}

@group(0) @binding(0) var<storage, read_write> temperature: array<f32>;
@group(0) @binding(1) var<uniform> params: InteractionUniforms;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let uv = vec2<f32>(id.xy) / vec2<f32>(params.grid - 1u);
  let distance = length(uv - params.center);
  if (distance >= params.radius) {
    return;
  }
  let influence = 1.0 - smoothstep(0.0, params.radius, distance);
  let cell = id.y * params.grid.x + id.x;
  temperature[cell] = mix(
    temperature[cell],
    params.targetTemperature,
    0.35 * influence,
  );
}
`;
