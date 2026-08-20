export interface PeriodicThermalMode {
  meanTemperature: number;
  amplitude: number;
  thermalDiffusivity: number;
  wavelength: number;
  phaseRadians?: number;
}

export const periodicThermalModeTemperature = (
  position: number,
  time: number,
  mode: PeriodicThermalMode,
): number => {
  if (
    !Number.isFinite(position) ||
    !Number.isFinite(time) ||
    time < 0 ||
    !Number.isFinite(mode.meanTemperature) ||
    !Number.isFinite(mode.amplitude) ||
    !Number.isFinite(mode.thermalDiffusivity) ||
    mode.thermalDiffusivity < 0 ||
    !Number.isFinite(mode.wavelength) ||
    mode.wavelength <= 0 ||
    !Number.isFinite(mode.phaseRadians ?? 0)
  ) {
    throw new Error(
      "Thermal-mode inputs must be finite and within their physical bounds.",
    );
  }

  const waveNumber = (2 * Math.PI) / mode.wavelength;
  const decay = Math.exp(
    -mode.thermalDiffusivity * waveNumber * waveNumber * time,
  );
  return (
    mode.meanTemperature +
    mode.amplitude *
      decay *
      Math.sin(waveNumber * position + (mode.phaseRadians ?? 0))
  );
};

export const periodicThermalModeAmplitude = (
  time: number,
  mode: PeriodicThermalMode,
): number => {
  const maximum = periodicThermalModeTemperature(mode.wavelength / 4, time, {
    ...mode,
    phaseRadians: 0,
  });
  return maximum - mode.meanTemperature;
};
