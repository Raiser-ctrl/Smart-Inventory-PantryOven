# API Documentation — PantryOven

Dokumentasi endpoint API aplikasi PantryOven (Next.js App Router + Python FastAPI ML & RAG).

## 1. Authentication & Security

- API Next.js memverifikasi sesi Supabase Auth, status akun (`active`), dan role (`admin` atau `staff`) pada server.
- Seluruh endpoint mutasi (`POST`, `PATCH`, `DELETE`) memvalidasi header `Origin` terhadap `APP_ORIGIN` serta `Content-Type: application/json` bila membutuhkan body JSON.
- Operasi penting pada inventory dan produksi menggunakan idempotency key dan fungsi RPC Postgres (`SECURITY DEFINER`).
- Endpoint AI (`chat`, `predict`, `rag`) dan export transaksi menerapkan sliding-window rate limiter per user (`429 Too Many Requests` dengan header `Retry-After`).

## 2. Inventory API

### `GET /api/v1/items`
- **Akses**: Admin & Staff aktif.
- **Caching**: Server cache (`unstable_cache`) + header `ETag` (`304 Not Modified` jika `If-None-Match` cocok).
- **Response**: Daftar item aktif dari view `inventory_current_stock`.

### `POST /api/v1/items`
- **Akses**: Admin & Staff aktif.
- **Body**: `name`, `category` (`raw_material` | `finished_product`), `unit` (`kg` | `pcs` | `liter` | `gram`), `initial_stock`, `minimum_stock`, `idempotency_key` (opsional).
- **Efek**: Menginvalidasi cache inventory & analytics.

### `GET /api/v1/items/{id}`
- **Akses**: Admin & Staff aktif.

### `PATCH /api/v1/items/{id}`
- **Akses**: Admin & Staff aktif.
- **Efek**: Memperbarui metadata/batas minimum item dan menginvalidasi cache terkait.

### `DELETE /api/v1/items/{id}`
- **Akses**: Admin aktif saja.
- **Efek**: Mengarsipkan item (soft delete) tanpa menghapus riwayat transaksi.

### `POST /api/v1/items/{id}/archive`
- **Akses**: Admin aktif saja.
- **Efek**: Mengarsipkan item secara eksplisit.

### `POST /api/v1/items/{id}/restore`
- **Akses**: Admin aktif saja.
- **Efek**: Mengaktifkan kembali item yang diarsipkan.

## 3. Stock Transaction & Analytics API

### `GET /api/v1/transactions`
- **Akses**: Admin & Staff aktif.
- **Query**: `search`, `type`, `status`, `period`, `startDate`, `endDate`, `page`.

### `POST /api/v1/transactions`
- **Akses**: Admin & Staff aktif.
- **Body**: `item_id`, `transaction_type` (`stock_in` | `stock_out` | `usage` | `waste`), `quantity` (maksimal 4 angka desimal), `notes`, `idempotency_key` (opsional).
- **Efek**: Mencatat mutasi stok dan menginvalidasi cache transaksi, inventory, dan analytics.

### `GET /api/v1/transactions/export`
- **Akses**: Admin & Staff aktif.
- **Rate Limit**: 10 request / menit per user.
- **Query**: `format` (`csv` | `xlsx`), `search`, `type`, `status`, `startDate`, `endDate`.

### `GET /api/v1/analytics`
- **Akses**: Admin & Staff aktif.
- **Query**: `period` (`7` | `30`, default `7`).
- **Caching**: Server cache + `ETag` (`304 Not Modified`), menggunakan SQL RPC `get_inventory_analytics_summary` dengan fallback otomatis ke agregasi TypeScript.

## 4. Recipes & Production Orders API

### `GET /api/v1/recipes`
- **Akses**: Admin & Staff aktif.
- **Caching**: Server cache + `ETag` (`304 Not Modified`).

### `POST /api/v1/recipes`
- **Akses**: Admin aktif saja.
- **Body**: `product_item_id`, `name`, `description`, `yield_quantity`, `ingredients[]` (`raw_material_item_id`, `quantity`, `unit`, `notes`).

### `GET /api/v1/recipes/{id}`
- **Akses**: Admin & Staff aktif.

### `PATCH /api/v1/recipes/{id}`
- **Akses**: Admin aktif saja.
- **Body**: `name`, `description` (opsional), `yield_quantity`, `ingredients[]`.

### `GET /api/v1/production-orders`
- **Akses**: Admin & Staff aktif.
- **Caching**: Server cache + `ETag` (`304 Not Modified`).

### `POST /api/v1/production-orders`
- **Akses**: Admin & Staff aktif.
- **Body**: `production_start_at`, `due_at`, `notes`, `items[]` (`product_item_id`, `recipe_id`, `quantity`).

### `POST /api/v1/production-orders/{id}/start`
- **Akses**: Admin & Staff aktif.
- **Efek**: Memulai order `planned` → `in_progress` dan memotong stok bahan baku sesuai komposisi resep.

### `POST /api/v1/production-orders/{id}/complete`
- **Akses**: Admin & Staff aktif *(memerlukan migrasi 017)*.
- **Efek**: Menyelesaikan order `in_progress` → `completed` dan mencatat stok masuk (`stock_in`) untuk produk jadi.

### `POST /api/v1/production-orders/{id}/cancel`
- **Akses**: Admin & Staff aktif *(memerlukan migrasi 017)*.
- **Efek**: Membatalkan order yang masih berstatus `planned`.

## 5. Profile & Admin User Management API

### `PATCH /api/v1/profile`
- **Akses**: Admin & Staff aktif (mengubah `full_name` profil sendiri).

### `GET /api/v1/admin/users`
- **Akses**: Admin aktif saja.

### `PATCH /api/v1/admin/users/{id}/status`
- **Akses**: Admin aktif saja. Mengubah status akun (`active` / `suspended`).

### `PATCH /api/v1/admin/users/{id}/role`
- **Akses**: Admin aktif saja. Mengubah role akun (`admin` / `staff`).

## 6. AI & ML API

### `POST /api/v1/ai/chat`
- **Akses**: Admin & Staff aktif.
- **Rate Limit**: 20 request / menit per user.
- **Mode**: Mengembalikan JSON standar (`Accept: application/json`) atau SSE progress/token stream (`Accept: text/event-stream`).

### `POST /api/v1/ai/predict`
- **Akses**: Admin & Staff aktif.
- **Rate Limit**: 30 request / menit per user.
- **Body**: `item_id`, `lead_time_days`.

### `POST /api/v1/ai/rag`
- **Akses**: Admin & Staff aktif.
- **Rate Limit**: 20 request / menit per user.
- **Body**: `item_id`, `lead_time_days`.

### Python FastAPI Backend (`ml_model` & `rag`)

| Endpoint | Kegunaan |
|---|---|
| `GET /health` | Memeriksa status backend dan model DecisionTree |
| `POST /predict` | Mengklasifikasikan status stok (`Restock` / `Sufficient` / `Excess`) |
| `POST /rag/generate` | Membuat ringkasan rekomendasi stok berbasis konteks & RAG |
| `POST /rag/chat` | Menjawab percakapan Bready Copilot dengan konteks inventory & knowledge base |

## 7. HTTP Status Codes

| Status | Keterangan |
|---|---|
| `200` | Request berhasil |
| `201` | Resource baru berhasil dibuat |
| `304` | Cache client masih valid (`ETag` cocok) |
| `400` | Request tidak valid |
| `401` | Belum terautentikasi |
| `403` | Tidak memiliki izin atau origin ditolak |
| `404` | Data tidak ditemukan |
| `409` | Konflik status atau idempotensi |
| `413` | Payload terlalu besar |
| `415` | `Content-Type` tidak didukung |
| `422` | Validasi input gagal |
| `429` | Rate limit terlampaui (`Retry-After`) |
| `501` | Fitur DB memerlukan migrasi terbaru |
| `502` | Backend AI bermasalah |
| `503` | Layanan sementara tidak tersedia |
| `504` | Backend mengalami timeout |
