# ACCTS — Hardware Resource Management Platform

A simple, clean web app for managing and selling hardware resources — **CPU, RAM, storage, and network connectivity** — priced in **Ethiopian Birr (ETB)** with **15% VAT**.

## Tech Stack
- **Frontend:** React 19, Vite 8, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend:** Express 4 (`server.ts`), TypeScript (`tsx`)
- **Database:** SQLite (`better-sqlite3`, `data/stratum.db`, `journal_mode = DELETE`)
- **Assistants & Help Chat:** Server-side Gemini API integration (`@google/genai`) with grounded local help articles
- **Security:** Session auth, optional TOTP MFA, role-based access control, customer tenant isolation, technical API keys, and audit logging

## Menus

### Admin Menu
1. **Home** — Four large cards showing used vs free CPU, RAM, Storage, and Network, plus **Needs attention** alerts and recent orders.
2. **Servers** — Server list across Ethiopian data centers with status, usage, detail charts, start/stop, and delete confirmation.
3. **Packages** — Compute, Storage, Connectivity, and Bundle packages priced in ETB with Add, Edit, Delete, and Choose actions.
4. **Orders** — Clear step tracker: `Ordered > Checked > Approved > Set up > Active` with strict no-oversell capacity checks, resize, stop, release, and invoice creation.
5. **Customers** — Ethiopian customer organizations, active packages, and payment status.
6. **Billing** — Invoices in ETB (with 15% VAT), amounts due, payment history, printable/emailable receipts, and payment recording.
7. **Support** — Help articles, support tickets, and an assistant chat powered by the grounded help center.
8. **AI Assistants** — Plain-language overview of all 8 assistants, running/paused status, Start/Stop controls, recent actions, and quick checks.

### Customer Menu
`Home`, `Buy Packages`, `My Resources`, `Bills`, `Help`.

## Scripts
- `npm run dev` — Start development server on port 3000 (`tsx server.ts`)
- `npm run build` — Build frontend bundle (`vite build`)
- `npm run lint` — Type-check (`tsc --noEmit`)
- `npm test` — Run platform, agent architecture, and hardware platform tests

## Database Notes
- Migrations live in `server/db/migrations/` and run automatically in order on startup.
- Migration `013_hardware_platform.sql` adds hardware tables non-destructively and preserves all archived historical invoice and legacy tables.
- Sample servers, packages, orders, and alerts are clearly labeled **Example**.
- Environment variables are documented in `.env.example` (set `GEMINI_API_KEY` server-side for live assistant answers).
