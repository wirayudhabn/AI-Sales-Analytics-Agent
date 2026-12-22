# AI Sales Analytics Agent

<p align="center">
  <strong>Point of Sale modern dengan analytics dan AI assistant untuk bisnis yang ingin tumbuh lebih cepat.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Laravel-13-FF2D20?style=for-the-badge&logo=laravel&logoColor=white" alt="Laravel 13">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8">
  <img src="https://img.shields.io/badge/MongoDB-Database-47A248?style=for-the-badge&logo=mongodb&logoColor=white" alt="MongoDB">
</p>

<p align="center">
  <a href="#fitur-utama">Fitur</a> •
  <a href="#arsitektur">Arsitektur</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#akun-demo">Akun Demo</a> •
  <a href="#api">API</a> •
  <a href="#kontribusi">Kontribusi</a>
</p>

---

## Tentang Project

**AI Sales Analytics Agent** adalah aplikasi full-stack untuk mengelola penjualan, produk, kasir, dan insight bisnis dalam satu platform. Project ini menggabungkan POS berbasis web, dashboard analytics, sinkronisasi offline, serta **asisten AI analitik** yang membantu pemilik bisnis memahami performa penjualan melalui percakapan alami.

Project ini dibangun sebagai aplikasi monorepo dengan dua bagian utama:

- **Frontend**: React + Vite + TypeScript/TSX
- **Backend**: Laravel 13 REST API dengan MongoDB

## Fitur Utama

### 🛒 Point of Sale
- Transaksi kasir dengan pencarian produk dan keranjang
- Perhitungan subtotal, diskon, dan total otomatis
- Cetak struk transaksi
- Riwayat transaksi kasir
- Penyimpanan pesanan antrean saat offline dengan **Dexie/IndexedDB**
- Sinkronisasi otomatis saat koneksi kembali

### 📊 Sales Analytics
- Ringkasan penjualan dan pendapatan
- Produk terlaris dan kategori terbaik
- Analisis margin rendah
- Tren penjualan dan jam tersibuk
- Perbandingan periode serta deteksi anomali

### 🤖 Asisten AI Analitik
- Chat dengan konteks data penjualan
- Streaming response dan riwayat percakapan
- Manajemen sesi chat
- Quota penggunaan AI
- Tampilan report penjualan dalam format kartu

### 👥 Manajemen Bisnis
- Login berbasis role (`owner` dan `cashier`)
- Dashboard khusus pemilik bisnis
- CRUD produk dan kategori
- Manajemen akun kasir
- Pemantauan pesanan

### 🔐 Keamanan & Integrasi
- Autentikasi JWT
- Proteksi endpoint berdasarkan role
- CORS untuk frontend
- Integrasi DeepSeek API
- Laporan penjualan harian ke Telegram

## Arsitektur

```text
AI-Sales-Analytics-Agent/
├── frontend/                # React + Vite client
│   ├── src/pages/           # Owner dashboard & cashier pages
│   ├── src/components/      # UI, layout, chat, dan form
│   ├── src/services/        # API, chat, dan offline sync
│   └── src/db/              # Dexie/IndexedDB offline storage
└── backend/                 # Laravel REST API
    ├── app/Http/Controllers/# Auth, POS, products, orders, analytics
    ├── app/Services/        # Analytics, AI quota, DeepSeek, Telegram
    ├── database/            # MongoDB migrations & seeders
    └── routes/api.php       # API v1 endpoints
```

## Tech Stack

| Bagian | Teknologi |
|---|---|
| Frontend | React 19, Vite 8, React Router 7 |
| UI | Tailwind CSS 4, Radix UI, Iconify |
| Data Offline | Dexie / IndexedDB |
| Backend | Laravel 13, PHP 8.3 |
| Database | MongoDB |
| Autentikasi | JWT Auth |
| AI | DeepSeek API |
| Testing | PHPUnit, Node Test Runner |

## Quick Start

### Prasyarat

- PHP `8.3` atau lebih baru
- Composer
- Node.js `20` atau lebih baru
- npm
- MongoDB aktif secara lokal atau remote
- API key DeepSeek untuk fitur asisten AI analitik

### 1. Clone Repository

```bash
git clone https://github.com/wirayudhabn/AI-Sales-Analytics-Agent.git
cd AI-Sales-Analytics-Agent
```

### 2. Setup Backend

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
php artisan jwt:secret
php artisan migrate --seed
php artisan serve
```

Pastikan `DB_CONNECTION=mongodb` dan konfigurasi `DB_HOST`, `DB_PORT`, serta `DB_DATABASE` sudah sesuai dengan MongoDB Anda.

### 3. Setup Frontend

Buka terminal baru:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Frontend secara default berjalan di `http://localhost:5173`, sedangkan API Laravel di `http://localhost:8000`.

### 4. Konfigurasi Environment

`frontend/.env`:

```env
VITE_API_URL=http://localhost:8000/api
```

Konfigurasi penting pada `backend/.env`:

```env
APP_URL=http://localhost:8000
FRONTEND_URL=http://localhost:5173

DB_CONNECTION=mongodb
DB_HOST=127.0.0.1
DB_PORT=27017
DB_DATABASE=laravel

DEEPSEEK_API_KEY=your_deepseek_api_key
DEEPSEEK_BASE_URL=https://api.deepseek.com/chat/completions
DEEPSEEK_MODEL=deepseek-chat
DEEPSEEK_TIMEOUT=30
```

Untuk laporan Telegram, tambahkan:

```env
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_CHAT_ID=your_chat_id
```

## Akun Demo

Seeder membuat dua akun default:

| Role | Email | Password |
|---|---|---|
| Owner | `admin@pos.com` | `password123` |
| Cashier | `kasir@pos.com` | `password123` |

> Untuk deployment publik, ubah atau hapus akun demo sebelum aplikasi digunakan.

## API

API tersedia di prefix `/api/v1`. Endpoint utama meliputi:

| Area | Endpoint |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout` |
| Products | `GET/POST /products`, `PUT/POST/DELETE /products/{id}` |
| Orders | `GET /orders`, `POST /pos/orders`, `GET /pos/orders/today` |
| Analytics | `GET /analytics/{summary,best-selling,low-margin,sales-by-category,trend,peak-hours,compare,anomalies}` |
| Asisten AI Analitik | `GET /agent/quota`, `POST /agent/chat`, `POST /agent/chat/stream`, `GET /agent/history`, `GET /agent/sessions` |
| Cashiers | `GET/POST /users/cashiers`, `PUT/DELETE /users/cashiers/{id}` |

Endpoint protected membutuhkan JWT pada header:

```http
Authorization: Bearer <token>
```

## Testing

Backend:

```bash
cd backend
php artisan test
```

Frontend:

```bash
cd frontend
npm run test:quota
npm run lint
npm run build
```

## Production Build

Frontend:

```bash
cd frontend
npm run build
```

Output build tersedia pada `frontend/dist`.

Backend dapat dijalankan menggunakan web server pilihan Anda dengan `backend/public` sebagai document root.

## Kontribusi

Kontribusi sangat terbuka! Untuk mulai berkontribusi:

1. Fork repository ini
2. Buat branch dari `main`
3. Commit perubahan dengan pesan yang jelas
4. Jalankan test/lint yang relevan
5. Buka Pull Request

Pastikan perubahan frontend dan backend tetap kompatibel, terutama untuk perubahan endpoint, role, atau format response.

## License

Project ini tersedia di bawah lisensi **MIT**.

---

<p align="center">
  Dibangun untuk membantu bisnis menjual lebih cerdas, mengelola kasir lebih mudah, dan memahami data lebih cepat.
</p>
