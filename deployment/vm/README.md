# Stage 1 — Virtual Machine Deployment (Ubuntu + PostgreSQL + Node.js + Nginx)

This guide runs LearnLens directly on an Ubuntu VM without Docker, exposing the application on **Port 80** via **Nginx Reverse Proxy**.

> **Note:** If Stage 2 (Docker) is currently running on port `3000`, stop it first before testing Stage 1 (`cd ~/LearnLens/deployment/docker && docker compose down`) so ports `3000` and `5432` do not conflict.

---

## 1. Install Required Packages on Ubuntu
```bash
sudo apt update
sudo apt install -y nginx postgresql postgresql-contrib curl git
# Install Node.js 22 (if not installed yet)
node -v || (curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs)
```

---

## 2. Configure PostgreSQL Locally
```bash
sudo systemctl enable --now postgresql

# Create database user and database (use a strong local password)
sudo -u postgres psql -c "CREATE USER learnlens_user WITH PASSWORD '123456789';"
sudo -u postgres psql -c "CREATE DATABASE learnlens OWNER learnlens_user;"

# Load schema and seed data
PGPASSWORD=123456789 psql -h localhost -U learnlens_user -d learnlens -f ~/LearnLens/database/schema.sql
PGPASSWORD=123456789 psql -h localhost -U learnlens_user -d learnlens -f ~/LearnLens/database/seed.sql
```

---

## 3. Configure Environment & Run Node.js Backend
Create `~/LearnLens/app/backend/.env` from `.env.example`:
```bash
cd ~/LearnLens/app/backend
cp .env.example .env
# Edit .env and set DB_HOST=localhost and DB_PASSWORD=123456789
npm ci --omit=dev
```

Run via **systemd** (recommended so startup/failure recovery is easy to measure):
```bash
sudo cp ~/LearnLens/deployment/vm/learnlens.service /etc/systemd/system/learnlens.service
sudo systemctl daemon-reload
sudo systemctl enable --now learnlens
sudo systemctl status learnlens
```
Verify locally on port `3000`:
```bash
curl http://localhost:3000/api/health
```

---

## 4. Configure Nginx Reverse Proxy (Port 80 -> Port 3000)
```bash
sudo cp ~/LearnLens/deployment/vm/nginx-learnlens.conf /etc/nginx/sites-available/learnlens
sudo ln -sf /etc/nginx/sites-available/learnlens /etc/nginx/sites-enabled/learnlens
sudo rm -f /etc/nginx/sites-enabled/default

sudo nginx -t
sudo systemctl restart nginx
```

---

## 5. Verify from Host Browser & Measure Stage 1
1. Find the VM IP address:
   ```bash
   hostname -I
   ```
2. Open `http://<VM_IP>` (Port 80 via Nginx) in your host browser.
3. Check health through Nginx:
   ```bash
   curl http://localhost/api/health
   ```
4. Resource & Failure Testing:
   ```bash
   free -h
   top -b -n 1 | head -n 20
   sudo systemctl stop learnlens   # Observe site stops responding (502 Bad Gateway from Nginx)
   sudo systemctl start learnlens  # Recover service
   ```
