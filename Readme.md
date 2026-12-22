# nexChat — MEAN Stack Real-Time Chat Application

A real-time chat application built with **MongoDB**, **Express**, **Angular 21**, **Node.js (TypeScript)**, and **Socket.IO**.

---

## Project Structure

```text
nexChat/
├── docker-compose.yml   # MongoDB 7 container configuration
├── backend/             # Express + TypeScript + Mongoose + Socket.IO API (port 5001)
└── frontend/            # Angular 21 + Signals + Reactive Forms + Bootstrap UI (port 4200)
```

---

## Prerequisites

Make sure the following are installed on your machine:

- **Node.js** `v22+` and **npm**
- **Docker Desktop** (for running MongoDB)

---

## Quick Start (Run Everything Locally)

Open terminals in the project root (`nexChat/`).

### 1. Start MongoDB (Docker)

Make sure Docker Desktop is running, then start the MongoDB container:

```powershell
docker compose up -d
```

To verify MongoDB is running:

```powershell
docker ps
```

To stop MongoDB later:

```powershell
docker compose down
```

---

### 2. Configure & Start the Backend (`http://localhost:5001`)

1. Navigate to `backend/` and install dependencies (if not already installed):

   ```powershell
   cd backend
   npm install
   ```

2. Verify `backend/.env` exists (copy from `backend/.env.example` if needed):

   ```env
   PORT=5001
   NODE_ENV=development
   MONGO_URI=mongodb://127.0.0.1:27017/nexchat
   JWT_SECRET=nexchat-dev-secret-change-in-production
   JWT_EXPIRES_IN=7d
   CLIENT_URL=http://localhost:4200
   ```

3. Start the backend development server:

   ```powershell
   npm run dev
   ```

4. Confirm the API is healthy by opening [http://localhost:5001/api/health](http://localhost:5001/api/health) — you should see:

   ```json
   { "status": "ok", "service": "nexchat-backend" }
   ```

---

### 3. Start the Frontend (`http://localhost:4200`)

Open a **second terminal** in the project root:

1. Navigate to `frontend/` and install dependencies (if not already installed):

   ```powershell
   cd frontend
   npm install --legacy-peer-deps
   ```

2. Start the Angular 21 dev server:

   ```powershell
   npm start
   ```

3. Open your browser at [http://localhost:4200](http://localhost:4200).

---

## Testing Real-Time Chat

1. Open [http://localhost:4200](http://localhost:4200) and register your first account (e.g., Alice).
2. Open an **Incognito / Private** browser window at [http://localhost:4200](http://localhost:4200) and register a second account (e.g., Bob).
3. Go to **People**, click **Message** on the other user, and send messages to see live delivery, typing indicators, online status, and read receipts.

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
- `npm test` — Run Vitest unit tests in watch mode
- `npx ng test --watch=false` — Run Vitest unit tests once
