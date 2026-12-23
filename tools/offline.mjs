// Package only the public browser assets. No field identities or trial state.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const asset = name => readFile(new URL('../docs/' + name, import.meta.url), 'utf8')

export async function standalone(view = 'dashboard') {
  if (!['dashboard','lab'].includes(view)) throw Error('Choose dashboard or lab')
  const lab = view === 'lab'
  const scriptName = lab ? 'demo' : 'dashboard'
  const deskCSS=lab?'':await asset('desk.css')
  const logo = Buffer.from(await asset('mark.svg')).toString('base64')
  const css = await asset(scriptName + '.css')
  let page = (await asset(lab ? 'lab.html' : 'index.html'))
    .replaceAll('"mark.svg"', '"data:image/svg+xml;base64,' + logo + '"')
    .replaceAll('href="./"', 'href="https://hajw1215-sketch.github.io/shares/"')
    .replace('href="lab.html"', 'href="https://hajw1215-sketch.github.io/shares/lab.html"')
    .replace(/<link rel="stylesheet" href="desk\.css[^"]*">/,()=>'<style>'+deskCSS+'</style>')
    .replace(/<link rel="stylesheet" href="(?:dashboard|demo)\.css[^"]*">/, () => '<style>' + css + '</style>')
  if (!lab) page = page.replace('<script type="module" src="dashboard.js','<script src="dashboard.js')
  for (const name of (lab ? ['modules', scriptName] : ['modules', 'qr-reader', 'quality', 'screens', 'programs', 'plans', 'operations', 'center', 'poster', 'paint', 'examples', 'desk', 'access', 'diagnosis', scriptName])) {
    let js = await asset(name + '.js')
    if (name === 'dashboard') {
      const shared = (await asset('fleet.js')).replace(/^export function /gm,'function ')
      js = js.replace(/^import .* from '\.\/fleet\.js[^']*'/m, () => shared)
    }
    if (/<\/script/i.test(js)) throw Error('Cannot safely inline ' + name)
    const script = new RegExp('<script src="' + name + '\\.js[^"]*"></script>')
    page = page.replace(script, () => '<script>\n' + js + '\n</script>')
  }
  if (/<script src=|<link rel="stylesheet"|src="mark.svg"/.test(page)) throw Error('Unbundled asset')
  return page
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (![3,4].includes(process.argv.length)) throw Error('Usage: node tools/offline.mjs <new-output.html> [dashboard|lab]')
  await writeFile(process.argv[2], await standalone(process.argv[3]), { flag: 'wx' })
}
