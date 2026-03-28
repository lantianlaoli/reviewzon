# Reviewzon

Reviewzon MVP is a single-page tool that turns product reviews into structured user-feedback tags.

## Stack

- Next.js 16 App Router
- React 19
- TypeScript
- Tailwind CSS v4
- `@openrouter/sdk` for AI analysis
- `xlsx` for CSV/XLSX parsing and Excel export

## Setup

1. Copy the environment file.

```bash
cp .env.example .env.local
```

2. Set your OpenRouter credentials in `.env.local`.

```bash
OPENROUTER_API_KEY=your_openrouter_api_key
OPENROUTER_MODEL=google/gemini-2.5-flash
```

3. Install dependencies and start the dev server.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) and use the MVP workbench to:

- upload a CSV/XLSX with `asin` and `content`
- analyze the reviews via `/api/analyze-reviews`
- review and edit the structured results
- export a final XLSX file

## Scripts

- `pnpm dev`
- `pnpm build`
- `pnpm start`
- `pnpm lint`
- `pnpm type-check`

## API

### `POST /api/analyze-reviews`

Request body:

```json
{
  "rows": [
    {
      "id": "row-1",
      "asin": "B000000001",
      "content": "红肿减轻了，狗狗不再频繁抓耳。",
      "sellingPoints": ["抗炎", "易喂食"]
    }
  ]
}
```

Success response:

```json
{
  "results": []
}
```

Error response:

```json
{
  "error": "..."
}
```
