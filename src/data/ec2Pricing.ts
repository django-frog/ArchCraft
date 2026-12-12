/** EC2 instance families and purchasing models used by the right-sizing exercises. */

export type Ec2FamilyKind = 'general' | 'burstable' | 'compute' | 'memory' | 'storage';

export const EC2_FAMILIES: Record<string, { kind: Ec2FamilyKind; label: string; largeRate: number }> = {
  T3: { kind: 'burstable', label: 'General Purpose (burstable)', largeRate: 0.0832 },
  M5: { kind: 'general', label: 'General Purpose', largeRate: 0.096 },
  C5: { kind: 'compute', label: 'Compute Optimized', largeRate: 0.085 },
  C6g: { kind: 'compute', label: 'Compute Optimized (Graviton)', largeRate: 0.068 },
  R5: { kind: 'memory', label: 'Memory Optimized', largeRate: 0.126 },
  R6i: { kind: 'memory', label: 'Memory Optimized', largeRate: 0.126 },
  I3: { kind: 'storage', label: 'Storage Optimized', largeRate: 0.156 },
};

export const EC2_FAMILY_OPTIONS = ['Not set', ...Object.keys(EC2_FAMILIES)];
export const EC2_SIZES: Record<string, number> = { large: 1, xlarge: 2, '2xlarge': 4 };
export const EC2_SIZE_OPTIONS = Object.keys(EC2_SIZES);

export type PurchasingKind = 'unset' | 'on-demand' | 'spot' | 'reserved' | 'savings-plan';

export const PURCHASING_MODELS: Record<string, { kind: PurchasingKind; multiplier: number; termYears: number }> = {
  'Not set': { kind: 'unset', multiplier: 1, termYears: 0 },
  'On-Demand': { kind: 'on-demand', multiplier: 1, termYears: 0 },
  'Spot Instances (-70%)': { kind: 'spot', multiplier: 0.3, termYears: 0 },
  'Reserved Instance 1-Yr (-36%)': { kind: 'reserved', multiplier: 0.64, termYears: 1 },
  'Reserved Instance 3-Yr (-60%)': { kind: 'reserved', multiplier: 0.4, termYears: 3 },
  'Compute Savings Plan 1-Yr (-28%)': { kind: 'savings-plan', multiplier: 0.72, termYears: 1 },
  'Compute Savings Plan 3-Yr (-54%)': { kind: 'savings-plan', multiplier: 0.46, termYears: 3 },
};
export const PURCHASING_MODEL_OPTIONS = Object.keys(PURCHASING_MODELS);

/** Hourly on-demand rate for a type such as "m5.xlarge", or undefined if the family or size is unknown. */
export function familyHourlyRate(instanceType: string): number | undefined {
  const [family, size] = instanceType.split('.');
  const fam = Object.keys(EC2_FAMILIES).find((f) => f.toLowerCase() === family?.toLowerCase());
  if (!fam || !(size in EC2_SIZES)) return undefined;
  return EC2_FAMILIES[fam].largeRate * EC2_SIZES[size];
}

/** The instance type a node effectively runs: the chosen family and size, else its plain instance type. */
export function effectiveInstanceType(cfg: Record<string, unknown>): string {
  const family = String(cfg.instanceFamily ?? 'Not set');
  if (family in EC2_FAMILIES) return `${family.toLowerCase()}.${String(cfg.instanceSize || 'xlarge')}`;
  return String(cfg.instanceType || 't3.medium');
}
