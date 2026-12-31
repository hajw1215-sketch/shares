export function available(canvas: number, padding: number): number {
  return canvas - padding
}

export function capacity(space: number, letters: number): number {
  return Math.ceil(space / letters)
}
