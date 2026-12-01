# Development Setup

1. Install Node.js LTS, pnpm, and Docker.
2. Copy `.env.example` to `.env`.
3. Run `pnpm install`.
4. Run `docker compose up -d postgres`.
5. Run `pnpm dev`.

The API health endpoint is available at `http://localhost:4000/health`; the web app runs at `http://localhost:3000`.