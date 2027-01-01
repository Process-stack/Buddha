import { resolve, url } from './lib/assets';
for (const [name, file, range] of [['Inter', 'Inter', ''], ['Playfair Display', 'Playfair', ''], ['Anek Devanagari', 'AnekDevanagari', 'U+0900-097F,U+200C-200D']]) {
  const f = new FontFace(name, `url("${resolve(url(`/fonts/${file}.woff2`))}") format("woff2")`, { weight: '100 900', display: 'swap', ...(range ? { unicodeRange: range } : {}) });
  document.fonts.add(f); void f.load();
}
