import { measure } from './measure'

export function solve(preferred: number, ...points: number[]): number {
 const title = String.fromCodePoint(...points)
 const cell = Math.min(preferred, Math.floor(960 / Array.from(title).length))
 return measure(title, cell)
}
