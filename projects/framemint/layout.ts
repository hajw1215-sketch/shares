import { content } from './inset'
export function solve(canvas: number, padding: number, imageWidth: number, imageHeight: number): number {
  const inner = content(canvas, padding)
  return Math.floor(inner * imageHeight / imageWidth) + 2 * padding
}
