# Stage 2 — Docker Containers Deployment

Runs `learnlens-app:v1` (Node.js + Express) and `postgres:16` in two isolated containers connected on a shared Docker bridge network (`learnlens_network`) with a named persistent volume (`learnlens_data`).

---

## 1. Load or Build the Application Image
```bash
cd ~/LearnLens
# Option A: Load pre-built image archive
docker load -i learnlens-app-v1.tar

# Option B: Or build directly from app/Dockerfile
cd ~/LearnLens/deployment/docker
docker compose up -d --build
```

---

## 2. Configure Local Secrets
Copy `.env.example` to `.env` inside `deployment/docker/` (never commit `.env` to Git):
```bash
cp .env.example .env
```

---

## 3. Start & Verify Containers
```bash
cd ~/LearnLens/deployment/docker
docker compose up -d
docker compose ps
docker compose logs -f app
curl http://localhost:3000/api/health
```

---

## 4. Test Persistent Volume (Proof of Data Persistence)
1. Open the app at `http://<VM_IP>:3000` and create/submit a quiz.
2. Stop and remove the containers **without `-v`** (so the named volume is preserved):
   ```bash
   docker compose down
   docker compose up -d
   ```
3. Re-open the app and verify your submitted quiz/attempt is still stored.

> **Warning:** Never use `docker compose down -v` during persistence testing because `-v` deletes the `learnlens_data` volume.

---

## 5. Measure Container Resources
```bash
docker stats --no-stream
```
