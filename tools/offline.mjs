// Package only the public browser assets. No field identities or trial state.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const asset = name => readFile(new URL('../docs/' + name, import.meta.url), 'utf8')

export async function standalone() {
  const logo = Buffer.from(await asset('mark.svg')).toString('base64')
  const css = await asset('demo.css')
  let page = (await asset('index.html'))
    .replaceAll('"mark.svg"', '"data:image/svg+xml;base64,' + logo + '"')
    .replace('class="brand" href="./"', 'class="brand" href="#order"')
    .replace(/<link rel="stylesheet" href="demo\.css[^"]*">/, () => '<style>' + css + '</style>')
  for (const name of ['modules', 'demo']) {
    const js = await asset(name + '.js')
    if (/<\/script/i.test(js)) throw Error('Cannot safely inline ' + name)
    const script = new RegExp('<script src="' + name + '\\.js[^"]*"></script>')
    page = page.replace(script, () => '<script>\n' + js + '\n</script>')
  }
  if (/<script src=|<link rel="stylesheet"|src="mark.svg"/.test(page)) throw Error('Unbundled asset')
  return page
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw Error('Usage: node tools/offline.mjs <new-output.html>')
  await writeFile(process.argv[2], await standalone(), { flag: 'wx' })
}
