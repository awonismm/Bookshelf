// Ambil isi database Bookshelf dari Notion, simpan ke folder site/
import { mkdir, writeFile, copyFile, cp } from 'node:fs/promises';
const DS = 'fe36524e-9d3a-827e-ba0d-872e77bbd631';
const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) throw new Error('NOTION_TOKEN belum diisi di Secrets');

async function api(path, body) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch('https://api.notion.com/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + TOKEN, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body)
    });
    if (r.status === 429) { await new Promise(s => setTimeout(s, 2000)); continue; }
    if (!r.ok) throw new Error(path + ' -> ' + r.status + ' ' + await r.text());
    return r.json();
  }
  throw new Error('Notion membatasi permintaan, coba jalankan lagi');
}

// Kolom Audio/Ebook boleh bertipe URL atau Files & media.
// File yang diunggah ke Notion TIDAK disalin ke situs publik; rak hanya menautkan halaman Notion-nya.
const tautan = (prop, page) => {
  if (prop?.url) return prop.url;
  const f = prop?.files?.[0];
  return f?.external?.url ?? (f ? page.url : '');
};

const cache = new Map();
async function title(id) {
  if (!cache.has(id)) {
    const p = await api('pages/' + id);
    const t = Object.values(p.properties).find(x => x.type === 'title');
    cache.set(id, t.title.map(x => x.plain_text).join(''));
  }
  return cache.get(id);
}
const titles = async rel => { const a = []; for (const r of rel?.relation ?? []) a.push(await title(r.id)); return a; };

await mkdir('site/covers', { recursive: true });
const books = [];
let cursor;
do {
  const res = await api(`data_sources/${DS}/query`, { page_size: 100, start_cursor: cursor });
  for (const page of res.results) {
    const p = page.properties;
    // Cover, kalau kosong pakai sampul halaman
    const file = p.Cover?.files?.[0] ?? page.cover;
    const src = file?.file?.url ?? file?.external?.url;
    let cover = '';
    if (src) {
      // disalin karena tautan file Notion cepat kedaluwarsa
      const img = await fetch(src).catch(() => null);
      if (img?.ok) {
        cover = 'covers/' + page.id;
        await writeFile('site/' + cover, Buffer.from(await img.arrayBuffer()));
      }
    }
    let spine = '';
    const sf = p.Spine?.files?.[0];
    const surl = sf?.file?.url ?? sf?.external?.url;
    if (surl) {
      const img = await fetch(surl).catch(() => null);
      if (img?.ok) {
        spine = 'covers/' + page.id + '-spine';
        await writeFile('site/' + spine, Buffer.from(await img.arrayBuffer()));
      }
    }
    books.push({
      name: p.Name.title.map(x => x.plain_text).join('') || 'Tanpa judul',
      author: (p.Author?.multi_select ?? []).map(x => x.name),
      year: await titles(p['Year Read']),
      genre: (p.Genres?.multi_select ?? []).map(x => x.name),
      lang: p['Language ']?.select?.name ?? '',
      rating: p.Rating?.select?.name ?? '',
      pages: p['Total Page']?.number ?? 250,
      type: p['Type Books']?.select?.name ?? '',
      status: p.Status?.formula?.string ?? '',
      read: p['Pages read']?.rollup?.number ?? 0,
      total: p['Total Page']?.number ?? 0,
      favorite: p['Add to favorites']?.checkbox ?? false,
      url: page.url, cover, spine, audio: tautan(p.Audio, page), ebook: tautan(p.Ebook, page)
    });
  }
  cursor = res.has_more ? res.next_cursor : undefined;
} while (cursor);

await writeFile('site/books.json', JSON.stringify(books));
await copyFile('index.html', 'site/index.html');
// foto penulis untuk bingkai lukisan (folder boleh tidak ada)
await cp('penulis', 'site/penulis', { recursive: true }).catch(() => {});
console.log(books.length + ' buku');
