# Connecting the pack to Google AI Studio

Recommended architecture for the existing project:
Google AI Studio React UI -> FastAPI backend -> PostgreSQL + pgvector.

Example frontend call:
```ts
const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/v1/dashboard/summary`, {
  headers: { Authorization: `Bearer ${accessToken}` }
});
if (!response.ok) throw new Error(`API error: ${response.status}`);
const dashboard = await response.json();
```

Example backend endpoints to implement:
- POST /api/v1/dev/seed-synthetic-data (development only; admin-only)
- GET /api/v1/dashboard/summary
- GET /api/v1/usage?tenant_id=TEN-001
- GET /api/v1/customers
- GET /api/v1/fraud/cases
- POST /api/v1/rag/ingest (development/admin only)
- POST /api/v1/agents/{agent_name}/evaluate

Never expose database credentials or privileged API keys in browser code.
Use server-side environment variables and backend authorization.
