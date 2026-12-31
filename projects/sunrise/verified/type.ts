export function headingSize(designSize: number, zoom: number): number {
  return Math.min(61, Math.max(0, designSize * zoom))
}
