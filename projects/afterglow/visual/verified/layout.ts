export function available(canvas: number, padding: number): number {
  return canvas - 2 * padding
}

export function capacity(space: number, letters: number): number {
  return Math.floor(space / letters)
}
