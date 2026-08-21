import { createBottomWettingPhaseSamplerWgsl } from "../phase-field/bottom-wetting-boundary";

export const phaseTemperatureTransportShader = /* wgsl */ `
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
  bottomContactAngleCotangent: f32,
  padding2: u32,
}

@group(0) @binding(0) var<storage, read> temperatureSource: array<f32>;
@group(0) @binding(1) var<storage, read_write> temperatureDestination: array<f32>;
@group(0) @binding(2) var<storage, read> distributions: array<f32>;
@group(0) @binding(3) var<uniform> flow: FlowUniforms;
@group(0) @binding(4) var<storage, read> phase: array<f32>;
@group(0) @binding(5) var<uniform> material: MaterialUniforms;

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
  return 1.0 - exp(-flow.timestep / responseTime);
}

fn velocityAt(position: vec2<u32>) -> vec2<f32> {
  let offset = cellIndex(position) * 9u;
  let f0 = distributions[offset];
  let f1 = distributions[offset + 1u];
  let f2 = distributions[offset + 2u];
  let f3 = distributions[offset + 3u];
  let f4 = distributions[offset + 4u];
  let f5 = distributions[offset + 5u];
  let f6 = distributions[offset + 6u];
  let f7 = distributions[offset + 7u];
  let f8 = distributions[offset + 8u];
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
  let transported = center + flow.timestep * (advection + diffusion);
  let boundaryCoupling = select(
    couplingForResponseTime(boundaryResponseTime),
    0.0,
    boundaryResponseTime < 0.0,
  );
  temperatureDestination[index] = mix(transported, boundaryTarget, boundaryCoupling);
}
`;

export const phaseDependentCollisionShader = /* wgsl */ `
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
  bottomContactAngleCotangent: f32,
  padding2: u32,
}

@group(0) @binding(0) var<storage, read> distributionsSource: array<f32>;
@group(0) @binding(1) var<storage, read_write> distributionsPostCollision: array<f32>;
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
  cotangentExpression: "material.bottomContactAngleCotangent",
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
    let distribution = distributionsSource[offset + direction];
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
    let distribution = distributionsSource[offset + direction];
    distributionsPostCollision[offset + direction] = distribution -
      inverseRelaxationTime * (distribution - equilibrium) +
      forcePrefactor * forcingTerm;
  }
}
`;

export const phaseFieldUpdateShader = /* wgsl */ `
struct PhaseUniforms {
  grid: vec2<u32>,
  timestep: f32,
  mobility: f32,
  interfaceWidth: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  bottomContactAngleCotangent: f32,
}

@group(0) @binding(0) var<storage, read> source: array<f32>;
@group(0) @binding(1) var<storage, read_write> destination: array<f32>;
@group(0) @binding(2) var<uniform> params: PhaseUniforms;
@group(0) @binding(3) var<storage, read> distributions: array<f32>;
@group(0) @binding(4) var<storage, read_write> compensation: array<f32>;

fn indexAt(position: vec2<i32>) -> u32 {
  let resolved = resolvedPhasePosition(position);
  return resolved.y * params.grid.x + resolved.x;
}

${createBottomWettingPhaseSamplerWgsl({
  gridExpression: "params.grid",
  boundaryModeExpression: "params.boundaryMode",
  cotangentExpression: "params.bottomContactAngleCotangent",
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
    let distribution = distributions[offset + direction];
    density += distribution;
    momentum += distribution * directions[direction];
  }
  return momentum / max(density, 1e-6);
}

fn regularizationFlux(a: vec2<i32>, b: vec2<i32>, axis: u32) -> f32 {
  let dimensions = vec2<i32>(params.grid);
  if (
    params.boundaryMode == 1u &&
    (any(a < vec2<i32>(0)) || any(b >= dimensions))
  ) {
    return 0.0;
  }
  let gradient = phaseAt(b) - phaseAt(a);
  let faceNormal = 0.5 * (normalAt(a) + normalAt(b));
  let faceCompression = 0.5 * (compressionAt(a) + compressionAt(b));
  let normalComponent = select(faceNormal.x, faceNormal.y, axis == 1u);
  let faceVelocityVector = 0.5 * (velocityAt(a) + velocityAt(b));
  let faceVelocity = select(faceVelocityVector.x, faceVelocityVector.y, axis == 1u);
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
}
`;

export const phaseFieldDiagnosticsShader = /* wgsl */ `
struct PhaseUniforms {
  grid: vec2<u32>,
  timestep: f32,
  mobility: f32,
  interfaceWidth: f32,
  normalEpsilon: f32,
  boundaryMode: u32,
  bottomContactAngleCotangent: f32,
}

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
}

struct RowDiagnostic {
  waxDominantCellCount: atomic<u32>,
  phaseMassFixed: atomic<u32>,
}

@group(0) @binding(0) var<storage, read> phase: array<f32>;
@group(0) @binding(1) var<storage, read_write> output: DiagnosticOutput;
@group(0) @binding(2) var<uniform> params: PhaseUniforms;
@group(0) @binding(3) var<storage, read> distributions: array<f32>;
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
  var invalid = inside && (isNonFinite(value) || isNonFinite(temperatureValue));
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = distributions[offset + direction];
    invalid = invalid || (inside && isNonFinite(distribution));
    density += distribution;
    momentum += distribution * directions[direction];
  }
  let speed = length(momentum / max(density, 1e-6));
  invalid = invalid || (inside && isNonFinite(speed));
  minimumPhase[localIndex] = select(3.0e38, value, inside && !invalid);
  maximumPhase[localIndex] = select(-3.0e38, value, inside && !invalid);
  phaseMass[localIndex] = select(0.0, value, inside && !invalid);
  phaseMomentX[localIndex] = select(0.0, value * f32(id.x), inside && !invalid);
  maximumSpeed[localIndex] = select(0.0, speed, inside && !invalid);
  phaseMomentY[localIndex] = select(0.0, value * f32(id.y), inside && !invalid);
  let isInsidePhase = inside && !invalid && value > 0.9;
  let isOutsidePhase = inside && !invalid && value < 0.1;
  insideDensity[localIndex] = select(0.0, density, isInsidePhase);
  outsideDensity[localIndex] = select(0.0, density, isOutsidePhase);
  insideCount[localIndex] = select(0u, 1u, isInsidePhase);
  outsideCount[localIndex] = select(0u, 1u, isOutsidePhase);
  invalidCount[localIndex] = select(0u, 1u, invalid);
  phaseTemperature[localIndex] = select(
    0.0,
    value * temperatureValue,
    inside && !invalid,
  );
  minimumTemperature[localIndex] = select(3.0e38, temperatureValue, inside && !invalid);
  maximumTemperature[localIndex] = select(-3.0e38, temperatureValue, inside && !invalid);
  if (inside && !invalid) {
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
  }
  if (inside && id.x == params.grid.x / 2u && id.y == params.grid.y / 2u) {
    atomicStore(&output.midpointPhaseBits, bitcast<u32>(value));
  }
}
`;

export const phaseFieldRenderShader = /* wgsl */ `
struct RenderUniforms {
  grid: vec2<u32>,
  viewport: vec2<u32>,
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
  let outside = vec3<f32>(0.012, 0.018, 0.055);
  let interfaceColor = vec3<f32>(0.84, 0.12, 0.78);
  let inside = vec3<f32>(1.0, 0.37, 0.06);
  let color = select(
    mix(outside, interfaceColor, value * 2.0),
    mix(interfaceColor, inside, (value - 0.5) * 2.0),
    value >= 0.5,
  );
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
