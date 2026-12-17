import { build } from 'vite'
import { copyFile, cp, rename, writeFile } from 'node:fs/promises'
const out = 'tmp/pages/editor-pdf'
await build({
  mode: 'pages',
  base: './',
  build: { outDir: out, emptyOutDir: true, target: 'esnext', rollupOptions: { input: 'pages.html' } },
})
await rename(out + '/pages.html', out + '/index.html')
await writeFile(out + '/.nojekyll', '')
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
  await cp('node_modules/pdfjs-dist/' + dir, out + '/' + dir, { recursive: true })
await copyFile('assets/demo.pdf', out + '/demo.pdf')
await copyFile('node_modules/pdfjs-dist/LICENSE', out + '/pdfjs-dist-LICENSE.txt')
await copyFile('node_modules/pdf-lib/LICENSE.md', out + '/pdf-lib-LICENSE.txt')
await copyFile('LICENSE', out + '/LICENSE.txt')
for (const lib of ['react', 'react-dom', 'lucide-react', '@fontsource-variable/inter'])
  await copyFile('node_modules/' + lib + '/LICENSE', out + '/' + lib.split('/').at(-1) + '-LICENSE.txt')
