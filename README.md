# Wedding Registry

Wedding Registry is a Next.js web app backed by a FastAPI API and PostgreSQL. The repository includes a Docker based local development setup and a separate production Compose file.

## Run locally with Docker

Requirements: Docker Engine and the Docker Compose plugin.

Create the backend environment file once (preserve an existing file), then start the stack from the repository root:

```sh
cp -n backend/.env.example backend/.env
docker compose up --build
```

In development, profile and gift photos are stored under the ignored `backend/uploads/` folder when R2 credentials are absent. Add valid R2 credentials and a public bucket URL to `backend/.env` to use cloud storage instead. Production requires R2. The first start builds both apps, waits for PostgreSQL, applies database migrations, seeds demo data, and starts the API and frontend in development mode. Source changes are mounted into the containers for hot reload.

- Web app: http://localhost:3001
- API docs: http://localhost:8000/docs
- PostgreSQL: localhost:5433

Demo accounts (created by the seed script):

| Role | Email | Password |
| --- | --- | --- |
| Couple | `couple@example.com` | `Wedding2026!` |
| Guest | `guest@example.com` | `Guest2026!` |

The demo accounts and credentials are for local development only. The Compose file uses the example environment files and local database credentials; configure private values before exposing any service outside your machine.

Stop the stack with `Ctrl+C`, or run `docker compose down`. To also delete the local database volume and its data, run `docker compose down -v`.

## Run apps outside Docker

Start PostgreSQL separately and create the `wedding_registry` database/user configured in `backend/.env.example`. Then use two terminals:

```sh
cp backend/.env.example backend/.env
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

```sh
cd frontend
cp .env.example .env.local
npm ci
npm run dev
```

For this split setup, set `DATABASE_URL` in `backend/.env` to your local PostgreSQL URL and set `FRONTEND_ORIGIN=http://localhost:3000`. The frontend defaults to the API at `http://localhost:8000/api/v1`.

Optional integrations such as object storage, OpenAI, Stripe, push notifications, and TURN are disabled or unconfigured by default. Add credentials to the relevant local environment file only when working on those features. Never commit `.env` or `.env.local` files.

## Project layout

- `frontend/` — Next.js 15, React 19, TypeScript app
- `backend/` — FastAPI API, SQLAlchemy models, Alembic migrations, seed data, and tests
- `docker-compose.yml` — local development stack
- `docker-compose.prod.yml` — production container configuration
