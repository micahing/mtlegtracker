# Montana Legislature Tracker ('mtlegtracker')

A local web dashboard, SQLite dataset tool, and CLI sync utility for tracking, categorizing, analyzing, and exporting pending legislation from the Montana State Legislature.

Built to run completely on your own machine with **Node.js 24+** (using Node's built-in `node:sqlite`—no external database server, accounts, or API keys required).

## Where the Data Comes From

All legislative data is pulled directly from the official public **Montana Legislature REST API** (`https://api-public.legmt.gov`, documented at [legmt.gov/reference/api](https://www.legmt.gov/reference/api/)):

- **Bills & LC Drafts** (`/bills/v1/...`) — Active session bills (`HB`, `SB`, resolutions), pre-session `LC` draft requests, short titles, statuses, lifecycle stages, and all **156 official subject codes**.
- **Legislators & Districts** (`/legislators/v1/...`) — Sponsors, requesters, chambers, parties, and House/Senate districts.
- **Standing Committees** (`/committees/v1/...`) — Committee assignments and metadata.
- **Drafted & Introduced Bill Texts** (`/docs/v1/...`) — Published LC draft PDFs and introduced bill version PDFs, downloaded locally into `data/pdfs/` and text-extracted into SQLite (`bill_texts`) for full-text search and in-app reading.

Everything is stored locally in `data/mtleg.db` (ignored by git), alongside your own stars, personal notes, and manual collection overrides so local curation survives every refresh.

## What You Can Do With It

- **Overview Dashboard:** Summary KPIs and interactive charts for curated collections, legislative pipeline stages, top official topics, sponsor party split, and recent 24-hour changes.
- **Curated Collections + All 156 Official Topics:** Slice bills using editable topic collections in [`config/categories.json`](config/categories.json) (led by **Western MT Water Resources**, **MUS & University of Montana**, and 7 adjacent natural-resource/land-use collections) or browse and multi-filter all **156 official Legislature topics** locally.
- **Focused Filters & Full-Text Search:** Combine toggles for **W. MT Signal**, **MUS / UM**, **Has Drafted Text**, **Starred**, **Introduced Only**, stage, party, and chamber—plus search across titles, sponsors, subjects, and downloaded bill body text.
- **In-App Bill Text Viewer & Official Links:** Read extracted bill text with inline line filtering, open the locally cached PDF, or jump straight to the official `bills.legmt.gov` tracker page.
- **Morning Change Tracking:** Each refresh diffs against your local database and logs new drafts, `LC → HB/SB` introductions, status advances, title/subject edits, and newly published bill texts (`TEXT_ADDED`).
- **Exports:** Download a formatted 7-sheet Excel workbook (`.xlsx`) with clickable `bills.legmt.gov` links, or export any filtered view to `.xlsx`, `.csv`, or `.json`.

## Quick Setup

### Prerequisites
- **Node.js 24+** (`node -v` — required for built-in `node:sqlite`)
- **npm** (included with Node.js) and **git**

### 1. Clone and install
```bash
git clone https://github.com/micahing/mtlegtracker.git
cd mtlegtracker
npm install
```
*(Or via SSH: `git clone git@github.com:micahing/mtlegtracker.git`)*

### 2. Pull the active legislative session locally
```bash
npm run sync
```
This pulls the active Montana Legislature session (bills/drafts, legislators, committees, all 156 official topics, and published bill PDFs) into `data/mtleg.db` and `data/pdfs/`. The first run takes ~1–2 minutes; subsequent morning refreshes skip unchanged PDFs and finish much faster.

### 3. Build and start the local dashboard
```bash
npm run build
npm start
```
Open **http://127.0.0.1:3001** in your browser.

*(For development with live reload, run `npm run dev` and open **http://localhost:5173**.)*

## Everyday Commands

| Command | What it does |
|---|---|
| `npm start` | Serves the built dashboard & API at `http://127.0.0.1:3001` |
| `npm run dev` | Runs API (`:3001`) + Vite hot-reload frontend (`:5173`) |
| `npm run sync` | Morning refresh from `api-public.legmt.gov` (or click **Refresh Data** in the UI) |
| `npm run sync:texts` | Backfills/refreshes local bill PDFs and extracted full text |
| `npm run recategorize` | Re-runs rules after editing `config/categories.json` (or click **Re-run Rules** in the UI) |
| `npm test` | Runs the Vitest test suite |

## Customizing Categories & Regional Rules

All collection rules, keywords, Western Montana legislative districts, and MUS/UM matching rules live transparently in [`config/categories.json`](config/categories.json). Edit it on disk and click **Re-run Rules** in the dashboard header (or run `npm run recategorize`) to re-evaluate all local bills immediately without re-downloading from the API.
