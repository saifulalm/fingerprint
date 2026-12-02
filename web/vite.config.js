import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { fileURLToPath } from 'url';

// `__dirname` tidak ada di ESM; Vite menyuntikkannya saat membundel config,
// tapi versi Node baru bisa membuat proses itu gagal sebelum config dieksekusi.
// Diturunkan dari `import.meta.url` agar config valid tanpa suntikan apa pun.
const rootDir = path.dirname(fileURLToPath(import.meta.url));

// ─── Eksposur dev server ─────────────────────────────────────────────────────
//
// Dev server Vite TIDAK boleh terbuka ke internet. Vite 5.4.21 menjalankan
// opsi `import.meta.glob` lewat `new Function` (dep-BK3b2jBa.js:17559) yang
// hanya menutupi `process`, bukan `globalThis` — sehingga payload
// `globalThis.process.getBuiltinModule('child_process').execSync(...)`
// dieksekusi sebagai user pemilik proyek. RCE ini tercatat di log PM2 server.
// Belum ada rilis Vite yang menutup jalur tersebut (6.4.6 dan 8.4.1 masih
// memakai evaluator yang sama), jadi satu-satunya pertahanan adalah dev server
// tidak dijangkau publik.
//
// DEFAULT: hanya loopback (127.0.0.1). Akses dari domain publik harus
// dinyalakan secara sadar:
//
//   VITE_DEV_PUBLIC=1            → bind 0.0.0.0 + host publik di bawah
//   VITE_DEV_ALLOWED_HOSTS=a.com,b.com → daftar host pengganti (opsional)
//
// Untuk produksi JANGAN pakai dev server: `npm run build:web` lalu `npm start`
// (Express menyajikan web/dist di 6601 di belakang reverse proxy).
const publicDev = process.env.VITE_DEV_PUBLIC === '1';

const DEFAULT_PUBLIC_HOSTS = [
  'fingerprint.educationpartnerships.net',
  '.educationpartnerships.net',
];

const envHosts = (process.env.VITE_DEV_ALLOWED_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

// Vite selalu mengizinkan localhost dan alamat IP; entri berawalan "." adalah
// sufiks domain sehingga mencakup seluruh subdomain.
const allowedHosts = publicDev
  ? (envHosts.length ? envHosts : DEFAULT_PUBLIC_HOSTS)
  : [];

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, './src'),
    },
  },
  server: {
    port: 6602,
    // strictPort: Vite DILARANG diam-diam pindah ke port lain kalau 6602 sibuk.
    // Kalau pindah port, proxy /api tetap mengarah ke 6601 tetapi URL yang
    // dibuka user jadi berbeda dari yang dikonfigurasi → sumber kebingungan
    // "Tidak dapat terhubung ke server". Dengan strictPort, Vite gagal loudly.
    strictPort: true,
    // Loopback saja secara default. `host: true` (0.0.0.0) membuka dev server
    // ke seluruh jaringan dan internet lewat reverse proxy — itulah yang
    // membuat RCE di atas bisa dieksploitasi dari luar. 127.0.0.1 dipakai
    // (bukan 'localhost') karena 'localhost' bisa ter-resolve ke [::1] saja,
    // sehingga proxy yang mengarah ke 127.0.0.1 tidak bisa menjangkau Vite.
    host: publicDev ? true : '127.0.0.1',
    allowedHosts,
    proxy: {
      '/api': {
        target: 'http://localhost:6601',
        changeOrigin: true,
      },
    },
  },
  // `vite preview` hanya untuk smoke test hasil build. Ia mengikuti aturan
  // eksposur yang sama agar tidak menjadi dev server publik kedua.
  preview: {
    host: publicDev ? true : '127.0.0.1',
    allowedHosts,
  },
});
