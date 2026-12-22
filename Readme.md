# nexChat — MEAN Stack Real-Time Chat Application

A real-time chat application built with **MongoDB Atlas**, **Express**, **Angular 21**, **Node.js (TypeScript)**, and **Socket.IO**.

---

## Project Structure

```text
nexChat/
├── backend/                  # Express + TypeScript + Mongoose + Socket.IO API
├── frontend/                 # Angular 21 + Signals + Reactive Forms + Bootstrap UI
├── docker/
│   ├── entrypoint.sh         # Renders Nginx $PORT config and starts Supervisor
│   ├── nginx.conf.template   # Reverse proxy (/ -> Angular, /api/ & /socket.io/ -> Node)
│   └── supervisord.conf      # Supervises Node.js backend + Nginx in one container
├── Dockerfile                # Multi-stage single-container production build
├── docker-compose.yml        # Local testing of combined image (+ optional local-db)
├── .env.example              # Example environment variables for Docker Compose
└── Readme.md
```

---

## Deploy to Render (Single Web Service via Docker)

The entire app (Angular frontend + Nginx reverse proxy + Node.js/Socket.IO backend) runs inside **one Docker container** on **one Render Web Service**.

### 1. Push to GitHub

Ensure `.env` files are **not** committed (covered by `.gitignore`), then push your code:

```powershell
git add .
git commit -m "feat: configure single-container Docker deployment for Render"
git push
```

### 2. Create the Render Web Service

1. Open [Render Dashboard](https://dashboard.render.com/) → **New + → Web Service**.
2. Connect your GitHub repository.
3. Configure the service:
   - **Name:** `nexchat` (or your choice)
   - **Root Directory:** *(leave blank / project root `.`)*
   - **Runtime:** `Docker` *(Render uses the root `Dockerfile` automatically)*
4. Add **Environment Variables**:
   - `NODE_ENV` = `production`
   - `MONGO_URI` = `<your MongoDB Atlas connection string>`
   - `JWT_SECRET` = `<strong random secret>`
   - `JWT_EXPIRES_IN` = `7d`
   - `CLOUDINARY_CLOUD_NAME` = `<your Cloudinary cloud name>` *(for profile photo & chat media uploads)*
   - `CLOUDINARY_API_KEY` = `<your Cloudinary API key>`
   - `CLOUDINARY_API_SECRET` = `<your Cloudinary API secret>`
   - *(Render automatically injects `PORT`; Nginx binds to `$PORT` while Node.js runs internally on `127.0.0.1:5001`.)*
5. Click **Create Web Service**.

### 3. Verify Live Deployment

- Health check: `https://<your-service>.onrender.com/api/health` → `{ "status": "ok", "service": "nexchat-backend" }`
- Open `https://<your-service>.onrender.com`, register two accounts in separate browser/Incognito windows, and verify real-time chat, typing indicators, online status, edit/delete message, and read receipts.

---

## Test the Combined Docker Container Locally

1. Copy `.env.example` to `.env` in the project root and set `MONGO_URI` (MongoDB Atlas URI) and `JWT_SECRET`:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Build and start the combined container:

   ```powershell
   docker compose up --build -d
   ```

3. Open [http://localhost:8080](http://localhost:8080).

4. Stop the container:

   ```powershell
   docker compose down
   ```

> **Optional Local MongoDB 7:** If you want to test with a local MongoDB container instead of Atlas, start the `local-db` profile:
> ```powershell
> docker compose --profile local-db up -d mongodb
> ```

---

## Local Development Without Docker (Hot Reload)

### 1. Backend (`http://localhost:5001`)

```powershell
cd backend
npm install
npm run dev
```

*(Ensure `backend/.env` has `PORT=5001`, `MONGO_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN=7d`, and `CLIENT_URL=http://localhost:4200`.)*

### 2. Frontend (`http://localhost:4200`)

```powershell
cd frontend
npm install --legacy-peer-deps
npm start
```

---

## Useful Commands

### Backend (`backend/`)
- `npm run dev` — Start development server with live reload (`tsx watch`)
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run build` — Compile TypeScript to `backend/dist/`
- `npm start` — Run the compiled production build (`node dist/server.js`)

### Frontend (`frontend/`)
- `npm start` — Start Angular dev server on port `4200`
- `npm run build` — Build production bundle into `frontend/dist/nexchat-frontend/`
- `npx ng test --watch=false` — Run Vitest unit tests once
