// Export the verified storefront as a standalone, local-only GitHub Pages demo.
import {readSources,editSources,compile,build} from './build.mjs'
import {builds} from './pins.mjs'
import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const dest=process.argv[2]
assert.ok(dest)
const src=editSources(await readSources(),{amount:'quantity',layout:'fluid'})
assert.deepEqual(await build(src),builds[1])
await mkdir(dest,{recursive:true})
const write=(name,text)=>writeFile(join(dest,name),text)
await write('shop.css',src[1])
await write('shop.js',await compile(src))
await write('orders.mjs',await readFile(new URL('orders.mjs',import.meta.url)))
await write('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Moru — café kiosk by ShareS</title><meta name="description" content="Try a two-latte order and watch a real ShareS browser test fix the basket total. No account, install or payments."><link rel="stylesheet" href="shop.css"><link rel="stylesheet" href="story.css"><body>'+src[0]+await readFile(new URL('story.html',import.meta.url),'utf8')+'<script src="shop.js"></script><script type="module" src="demo.mjs"></script></body></html>')
for(const file of ['demo.mjs','story.css'])await write(file,await readFile(new URL(file,import.meta.url)))
