export const computeShader = /* wgsl */ `
struct ProbeUniforms {
  grid: vec2<u32>,
  time: f32,
  deltaTime: f32,
}

@group(0) @binding(0) var<storage, read> source: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> destination: array<vec4<f32>>;
@group(0) @binding(2) var<uniform> params: ProbeUniforms;

fn indexAt(position: vec2<u32>) -> u32 {
  return position.y * params.grid.x + position.x;
}

fn clamped(position: vec2<i32>) -> vec2<u32> {
  let upper = vec2<i32>(params.grid) - vec2<i32>(1);
  return vec2<u32>(clamp(position, vec2<i32>(0), upper));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }

  let cell = vec2<i32>(id.xy);
  let center = source[indexAt(id.xy)];
  let north = source[indexAt(clamped(cell + vec2<i32>(0, -1)))];
  let south = source[indexAt(clamped(cell + vec2<i32>(0, 1)))];
  let west = source[indexAt(clamped(cell + vec2<i32>(-1, 0)))];
  let east = source[indexAt(clamped(cell + vec2<i32>(1, 0)))];
  let laplacian = north + south + west + east - 4.0 * center;

  let uv = (vec2<f32>(id.xy) + 0.5) / vec2<f32>(params.grid);
  let sourceWave = sin(uv.x * 19.0 + params.time * 0.7) *
    cos(uv.y * 13.0 - params.time * 0.43);
  let swirl = vec2<f32>(-center.y, center.x) * 0.018;
  let next = center + laplacian * 0.145 +
    vec4<f32>(swirl, sourceWave * 0.0025, 0.0) * params.deltaTime * 60.0;

  destination[indexAt(id.xy)] = vec4<f32>(next.xyz, 1.0);
}
`;

export const renderShader = /* wgsl */ `
struct RenderUniforms {
  grid: vec2<u32>,
  viewport: vec2<u32>,
}

@group(0) @binding(0) var<storage, read> field: array<vec4<f32>>;
@group(0) @binding(1) var<uniform> params: RenderUniforms;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  let positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0),
  );
  var output: VertexOutput;
  output.position = vec4<f32>(positions[vertexIndex], 0.0, 1.0);
  return output;
}

fn fieldAt(position: vec2<u32>) -> vec4<f32> {
  return field[position.y * params.grid.x + position.x];
}

@fragment
fn fragmentMain(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = clamp(position.xy / vec2<f32>(params.viewport), vec2<f32>(0.0), vec2<f32>(0.999999));
  let gridPosition = uv * vec2<f32>(params.grid - vec2<u32>(1));
  let low = vec2<u32>(floor(gridPosition));
  let high = min(low + vec2<u32>(1), params.grid - vec2<u32>(1));
  let blend = fract(gridPosition);

  let a = mix(fieldAt(low), fieldAt(vec2<u32>(high.x, low.y)), blend.x);
  let b = mix(fieldAt(vec2<u32>(low.x, high.y)), fieldAt(high), blend.x);
  let value = mix(a, b, blend.y);

  let energy = clamp(value.z * 0.9 + length(value.xy) * 0.75 + 0.35, 0.0, 1.0);
  let deep = vec3<f32>(0.025, 0.012, 0.08);
  let violet = vec3<f32>(0.35, 0.08, 0.72);
  let ember = vec3<f32>(1.0, 0.32, 0.12);
  let color = mix(mix(deep, violet, smoothstep(0.05, 0.65, energy)), ember, smoothstep(0.62, 1.0, energy));
  return vec4<f32>(color, 1.0);
}
`;
