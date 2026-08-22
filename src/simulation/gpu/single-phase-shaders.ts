import {
  distributionStorageWgsl,
  type DistributionPrecision,
} from "./distribution-precision";

export const temperatureTransportShader = /* wgsl */ `
struct SimulationUniforms {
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
  heaterCenterX: f32,
  heaterWidth: f32,
  sideTemperature: f32,
  padding: u32,
}

@group(0) @binding(0) var<storage, read> temperatureSource: array<f32>;
@group(0) @binding(1) var<storage, read_write> temperatureDestination: array<f32>;
@group(0) @binding(2) var<storage, read> distributions: array<f32>;
@group(0) @binding(3) var<uniform> params: SimulationUniforms;

fn cellIndex(position: vec2<u32>) -> u32 {
  return position.y * params.grid.x + position.x;
}

fn neighbor(position: vec2<i32>) -> vec2<u32> {
  if (params.scenario == 2u || params.scenario == 3u) {
    let dimensions = vec2<i32>(params.grid);
    return vec2<u32>((position + dimensions) % dimensions);
  }
  return vec2<u32>(clamp(position, vec2<i32>(0), vec2<i32>(params.grid) - 1));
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
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let index = cellIndex(id.xy);
  if (params.scenario == 4u) {
    temperatureDestination[index] = temperatureSource[index];
    return;
  }
  if (params.scenario == 5u) {
    if (id.y == 0u) {
      temperatureDestination[index] = params.topTemperature;
      return;
    }
    if (id.y + 1u == params.grid.y) {
      let horizontal = f32(id.x) / f32(params.grid.x - 1u);
      let onHeater = abs(horizontal - params.heaterCenterX) <= 0.5 * params.heaterWidth;
      temperatureDestination[index] = select(
        params.sideTemperature,
        params.bottomTemperature,
        onHeater,
      );
      return;
    }
    if (id.x == 0u || id.x + 1u == params.grid.x) {
      temperatureDestination[index] = params.sideTemperature;
      return;
    }
  }
  if (params.scenario != 2u && params.scenario != 3u && id.y == 0u) {
    temperatureDestination[index] = params.topTemperature;
    return;
  }
  if (params.scenario != 2u && params.scenario != 3u && id.y + 1u == params.grid.y) {
    temperatureDestination[index] = params.bottomTemperature;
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
  let diffusion = params.thermalDiffusivity *
    (west + east + north + south - 4.0 * center);
  temperatureDestination[index] = center + params.timestep * (advection + diffusion);
}
`;

export const collisionShader = /* wgsl */ `
struct SimulationUniforms {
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

@group(0) @binding(0) var<storage, read> distributionsSource: array<f32>;
@group(0) @binding(1) var<storage, read_write> distributionsPostCollision: array<f32>;
@group(0) @binding(2) var<storage, read> temperature: array<f32>;
@group(0) @binding(3) var<uniform> params: SimulationUniforms;

const directions = array<vec2<f32>, 9>(
  vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
  vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
  vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
);
const weights = array<f32, 9>(
  4.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0, 1.0 / 9.0,
  1.0 / 36.0, 1.0 / 36.0, 1.0 / 36.0, 1.0 / 36.0,
);

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let cell = id.y * params.grid.x + id.x;
  let offset = cell * 9u;
  if (params.scenario == 4u) {
    for (var direction = 0u; direction < 9u; direction++) {
      distributionsPostCollision[offset + direction] =
        distributionsSource[offset + direction];
    }
    return;
  }
  var density = 0.0;
  var rawMomentum = vec2<f32>(0.0);
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = distributionsSource[offset + direction];
    density += distribution;
    rawMomentum += distribution * directions[direction];
  }
  density = max(density, 1e-6);
  let densityDifference = -params.thermalExpansion *
    (temperature[cell] - params.referenceTemperature);
  let force = vec2<f32>(0.0, densityDifference * params.gravityY);
  let velocity = (rawMomentum + 0.5 * force) / density;
  let velocitySquared = dot(velocity, velocity);
  let inverseRelaxationTime = 1.0 / params.relaxationTime;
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

export const streamingShader = (
  precision: DistributionPrecision = "f32",
): string => {
  const d = distributionStorageWgsl(precision);
  return /* wgsl */ `
${d.enableDirective}
struct SimulationUniforms {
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

@group(0) @binding(0) var<storage, read> distributionsPostCollision: ${d.arrayType};
@group(0) @binding(1) var<storage, read_write> distributionsDestination: ${d.arrayType};
@group(0) @binding(2) var<uniform> params: SimulationUniforms;

const directions = array<vec2<i32>, 9>(
  vec2<i32>(0, 0), vec2<i32>(1, 0), vec2<i32>(0, 1),
  vec2<i32>(-1, 0), vec2<i32>(0, -1), vec2<i32>(1, 1),
  vec2<i32>(-1, 1), vec2<i32>(-1, -1), vec2<i32>(1, -1),
);
const opposite = array<u32, 9>(0u, 3u, 4u, 1u, 2u, 7u, 8u, 5u, 6u);

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let cell = id.y * params.grid.x + id.x;
  let offset = cell * 9u;
  let gridUpper = vec2<i32>(params.grid);
  for (var direction = 0u; direction < 9u; direction++) {
    let sourcePosition = vec2<i32>(id.xy) - directions[direction];
    let hitsWall = any(sourcePosition < vec2<i32>(0)) || any(sourcePosition >= gridUpper);
    if (hitsWall && params.scenario == 3u) {
      let wrappedSource = (sourcePosition + gridUpper) % gridUpper;
      let sourceCell = u32(wrappedSource.y) * params.grid.x + u32(wrappedSource.x);
      distributionsDestination[offset + direction] =
        distributionsPostCollision[sourceCell * 9u + direction];
    } else if (hitsWall) {
      distributionsDestination[offset + direction] =
        distributionsPostCollision[offset + opposite[direction]];
    } else {
      let sourceCell = u32(sourcePosition.y) * params.grid.x + u32(sourcePosition.x);
      distributionsDestination[offset + direction] =
        distributionsPostCollision[sourceCell * 9u + direction];
    }
  }
}
`;
};

export const singlePhaseDiagnosticsShader = /* wgsl */ `
struct SimulationUniforms {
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

struct DiagnosticOutput {
  nonFiniteCellCount: atomic<u32>,
  maximumSpeedBits: atomic<u32>,
  minimumTemperatureOrdered: atomic<u32>,
  maximumTemperatureOrdered: atomic<u32>,
  densitySumBits: atomic<u32>,
  momentumXSumBits: atomic<u32>,
  momentumYSumBits: atomic<u32>,
  validCellCount: atomic<u32>,
  wallReflectedPopulationBits: atomic<u32>,
  wallIncomingPopulationBits: atomic<u32>,
}

@group(0) @binding(0) var<storage, read> temperature: array<f32>;
@group(0) @binding(1) var<storage, read> distributions: array<f32>;
@group(0) @binding(2) var<storage, read_write> output: DiagnosticOutput;
@group(0) @binding(3) var<uniform> params: SimulationUniforms;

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
    let oldValue = bitcast<f32>(oldBits);
    let result = atomicCompareExchangeWeak(destination, oldBits, bitcast<u32>(oldValue + value));
    if (result.exchanged) {
      break;
    }
    oldBits = result.old_value;
  }
}

var<workgroup> reducedMinimumTemperature: array<f32, 64>;
var<workgroup> reducedMaximumTemperature: array<f32, 64>;
var<workgroup> reducedMaximumSpeed: array<f32, 64>;
var<workgroup> reducedDensity: array<f32, 64>;
var<workgroup> reducedMomentumX: array<f32, 64>;
var<workgroup> reducedMomentumY: array<f32, 64>;
var<workgroup> reducedInvalidCount: array<u32, 64>;
var<workgroup> reducedValidCount: array<u32, 64>;

@compute @workgroup_size(8, 8)
fn main(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) localIndex: u32,
) {
  let inside = id.x < params.grid.x && id.y < params.grid.y;
  let cell = min(id.y, params.grid.y - 1u) * params.grid.x + min(id.x, params.grid.x - 1u);
  let offset = cell * 9u;
  var density = 0.0;
  var momentum = vec2<f32>(0.0);
  let cellTemperature = temperature[cell];
  var invalid = !inside || isNonFinite(cellTemperature);
  let directions = array<vec2<f32>, 9>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
  );
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = distributions[offset + direction];
    invalid = invalid || isNonFinite(distribution);
    density += distribution;
    momentum += distribution * directions[direction];
  }
  invalid = invalid || isNonFinite(density) || abs(density) < 1e-6;
  let speed = length(momentum / density);
  invalid = invalid || isNonFinite(speed);

  reducedMinimumTemperature[localIndex] = select(cellTemperature, 3.0e38, invalid);
  reducedMaximumTemperature[localIndex] = select(cellTemperature, -3.0e38, invalid);
  reducedMaximumSpeed[localIndex] = select(speed, 0.0, invalid);
  reducedDensity[localIndex] = select(density, 0.0, invalid);
  reducedMomentumX[localIndex] = select(momentum.x, 0.0, invalid);
  reducedMomentumY[localIndex] = select(momentum.y, 0.0, invalid);
  reducedInvalidCount[localIndex] = select(0u, 1u, invalid && inside);
  reducedValidCount[localIndex] = select(1u, 0u, invalid);
  workgroupBarrier();

  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (localIndex < stride) {
      let other = localIndex + stride;
      reducedMinimumTemperature[localIndex] = min(
        reducedMinimumTemperature[localIndex], reducedMinimumTemperature[other],
      );
      reducedMaximumTemperature[localIndex] = max(
        reducedMaximumTemperature[localIndex], reducedMaximumTemperature[other],
      );
      reducedMaximumSpeed[localIndex] = max(
        reducedMaximumSpeed[localIndex], reducedMaximumSpeed[other],
      );
      reducedDensity[localIndex] += reducedDensity[other];
      reducedMomentumX[localIndex] += reducedMomentumX[other];
      reducedMomentumY[localIndex] += reducedMomentumY[other];
      reducedInvalidCount[localIndex] += reducedInvalidCount[other];
      reducedValidCount[localIndex] += reducedValidCount[other];
    }
    workgroupBarrier();
  }

  if (localIndex == 0u) {
    atomicAdd(&output.nonFiniteCellCount, reducedInvalidCount[0]);
    atomicMax(&output.maximumSpeedBits, bitcast<u32>(reducedMaximumSpeed[0]));
    atomicMin(
      &output.minimumTemperatureOrdered,
      orderedFloatBits(reducedMinimumTemperature[0]),
    );
    atomicMax(
      &output.maximumTemperatureOrdered,
      orderedFloatBits(reducedMaximumTemperature[0]),
    );
    atomicAddFloat(&output.densitySumBits, reducedDensity[0]);
    atomicAddFloat(&output.momentumXSumBits, reducedMomentumX[0]);
    atomicAddFloat(&output.momentumYSumBits, reducedMomentumY[0]);
    atomicAdd(&output.validCellCount, reducedValidCount[0]);
  }
  if (params.scenario == 4u && id.x == 0u && id.y == params.grid.y / 2u) {
    atomicStore(
      &output.wallReflectedPopulationBits,
      bitcast<u32>(distributions[offset + 1u]),
    );
    atomicStore(
      &output.wallIncomingPopulationBits,
      bitcast<u32>(distributions[offset + 3u]),
    );
  }
}
`;

export const singlePhaseRenderShader = /* wgsl */ `
struct RenderUniforms {
  grid: vec2<u32>,
  viewport: vec2<u32>,
  viewMode: u32,
  padding0: u32,
  padding1: u32,
  padding2: u32,
}

@group(0) @binding(0) var<storage, read> temperature: array<f32>;
@group(0) @binding(1) var<storage, read> distributions: array<f32>;
@group(0) @binding(2) var<uniform> params: RenderUniforms;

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

fn temperatureAt(position: vec2<u32>) -> f32 {
  return temperature[position.y * params.grid.x + position.x];
}

fn speedAt(position: vec2<u32>) -> f32 {
  let offset = (position.y * params.grid.x + position.x) * 9u;
  var density = 0.0;
  var momentum = vec2<f32>(0.0);
  let directions = array<vec2<f32>, 9>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(-1.0, 0.0), vec2<f32>(0.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
  );
  for (var direction = 0u; direction < 9u; direction++) {
    let distribution = distributions[offset + direction];
    density += distribution;
    momentum += distribution * directions[direction];
  }
  return length(momentum / max(density, 1e-6));
}

@fragment
fn fragmentMain(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = clamp(position.xy / vec2<f32>(params.viewport), vec2<f32>(0.0), vec2<f32>(0.999999));
  let gridPosition = uv * vec2<f32>(params.grid - 1u);
  let low = vec2<u32>(floor(gridPosition));
  let high = min(low + 1u, params.grid - 1u);
  let blend = fract(gridPosition);

  if (params.viewMode == 1u) {
    let speed = speedAt(vec2<u32>(round(gridPosition)));
    let value = clamp(speed * 128.0, 0.0, 1.0);
    let color = mix(vec3<f32>(0.015, 0.02, 0.06), vec3<f32>(0.2, 0.9, 1.0), value);
    return vec4<f32>(color, 1.0);
  }

  let a = mix(temperatureAt(low), temperatureAt(vec2<u32>(high.x, low.y)), blend.x);
  let b = mix(temperatureAt(vec2<u32>(low.x, high.y)), temperatureAt(high), blend.x);
  let value = clamp(mix(a, b, blend.y), 0.0, 1.0);
  let cold = vec3<f32>(0.025, 0.018, 0.09);
  let middle = vec3<f32>(0.35, 0.06, 0.65);
  let hot = vec3<f32>(1.0, 0.26, 0.035);
  let color = select(
    mix(cold, middle, value * 2.0),
    mix(middle, hot, (value - 0.5) * 2.0),
    value >= 0.5,
  );
  return vec4<f32>(color, 1.0);
}
`;
