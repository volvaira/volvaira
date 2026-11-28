// Writes <file>.sha256 ("<hex>  <basename>") next to a build output, for the single-file MCP download.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
const f = process.argv[2]
const hex = createHash('sha256').update(readFileSync(f)).digest('hex')
writeFileSync(`${f}.sha256`, `${hex}  ${basename(f)}\n`)
console.log(`${basename(f)} sha256 ${hex}`)
