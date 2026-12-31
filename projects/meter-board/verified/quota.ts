export function usage(requested: number, maximum: number): number {
  return Math.min(requested, maximum)
}
