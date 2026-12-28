# MT Leg Tracker (`mtlegtracker`)

Local dashboard and dataset tool for pulling, categorizing, analyzing, and exporting pending legislation from the official Montana Legislature public API (`https://api-public.legmt.gov`).

Built for the **70th Montana Legislature (2027 Regular Session)** with a focus on **Western Montana Water Resources**, 7 adjacent natural-resource/land-use collections, and full local browsing across all **156 official Legislature topics**.

## Quick Start

```bash
npm install
npm run sync      # Initial pull of all 2027 bills/drafts, legislators, committees & 156 topics into data/mtleg.db
npm run dev       # Launches API (http://127.0.0.1:3001) + Vite dashboard (http://localhost:5173)
```

Or run the built production bundle on a single port (`http://127.0.0.1:3001`):

```bash
npm run build
npm start
```

## Morning Refresh Workflow

- Click **Refresh Data** in the dashboard header, or run `npm run sync` in the terminal.
- Each refresh pulls the latest session catalog politely (~32 paginated requests), checks all published LC & introduced bill PDFs, downloads and extracts text locally into `data/pdfs/` and SQLite `bill_texts` (skipping unchanged PDFs), diffs against your local database (`data/mtleg.db`), logs new drafts / `LC → HB/SB` introductions / status advances / newly published bill texts (`TEXT_ADDED`) in **Morning Changes**, and preserves all your local stars, notes, and category overrides.
- To backfill or refresh local bill PDFs/texts on their own, run `npm run sync:texts`.

## Customizing Categories & Western MT Districts

Edit [config/categories.json](config/categories.json) to tweak keywords, subject-code rules, Western Montana legislative districts, or add new collections. Then click **Re-run Rules** in the dashboard or run:

```bash
npm run recategorize
```

## Exports

- **Full 6-sheet Excel Workbook (`.xlsx`)**: Click **Export Workbook** in the header (includes `Summary`, `Western MT Water`, `All Categorized`, `Official Topics Summary`, `Recent Changes (24h)`, and `All Legislation` with clickable `bills.legmt.gov` links).
- **Filtered View Exports (`.xlsx`, `.csv`, `.json`)**: Available on every Collection, Official Topic selection, and All Legislation table, preserving your exact active filters.
