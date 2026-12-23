# LearnLens — Measurements & Comparison Log

> **Measurement Policy (CET 322 Section 10.6):** Every metric in the comparison table below must be recorded from **actual experiments** run by the team on the same host machine and test dataset — never estimated values.

---

## 1. Test Environment Specifications
Record your VM / Host hardware specifications before collecting numbers:
- **Host / Hypervisor:** VMware Workstation on Windows (`cloud-server-02` Ubuntu VM)
- **Allocated VM Resources:** `[Run: nproc && free -h]`
- **Application Image:** `learnlens-app:v1` (Node.js 22 Alpine)
- **Database Engine:** PostgreSQL 16

---

## 2. How to Measure Each Metric

### A. Startup Time (Repeat 3 times and average)
Time from starting the service until `/api/health` returns `{"status":"healthy"}`. Run `scripts/measure_startup.sh` in a second terminal right as you execute the start command:
- **VM:** `sudo systemctl restart learnlens` → `./scripts/measure_startup.sh http://localhost/api/health`
- **Containers:** `docker compose down && docker compose up -d` → `./scripts/measure_startup.sh http://localhost:3000/api/health`
- **Kubernetes:** `kubectl rollout restart deployment/learnlens-app` → `./scripts/measure_startup.sh <MINIKUBE_URL>/api/health`
- **Hybrid:** `kubectl rollout restart deployment/learnlens-app` → `./scripts/measure_startup.sh <MINIKUBE_URL>/api/health`

### B. CPU & RAM Usage
- **VM:** `free -h` and `top -b -n 1 | grep -E "node|postgres|nginx"`
- **Containers:** `docker stats --no-stream`
- **Kubernetes / Hybrid:** `kubectl top pods` (requires `minikube addons enable metrics-server`)

### C. Update Effort
Make a minor UI text change, start timer, redeploy, and count commands/steps:
- **VM:** Pull code → `sudo systemctl restart learnlens`
- **Containers:** `docker compose up -d --build`
- **Kubernetes / Hybrid:** `docker build -t learnlens-app:v2 ./app` → `minikube image load learnlens-app:v2` → `kubectl set image deployment/learnlens-app learnlens-app=learnlens-app:v2`

### D. Failure Recovery & Data Persistence
- **VM:** `sudo systemctl stop learnlens` (service stops until manually restarted or systemd restarts on crash).
- **Containers:** `docker stop learnlens-app` (service stops) / `docker compose down && docker compose up -d` (data persists via `learnlens_data`).
- **Kubernetes:** `kubectl delete pod <APP_POD>` (Self-Healing recreates Pod automatically; second replica keeps serving traffic with zero downtime).
- **Hybrid:** `kubectl delete pods -l app=learnlens` (Pods recreate automatically and reconnect to Ubuntu VM PostgreSQL; all data remains intact).

---

## 3. Comparison Table (Fill with Observed Experimental Averages)

| Metric | Stage 1: VM | Stage 2: Containers | Stage 3: Kubernetes | Stage 4: Hybrid |
|---|---|---|---|---|
| **Startup Time (Avg of 3 runs)** | `_ s` | `_ s` | `_ s` | `_ s` |
| **CPU Usage** | `_ %` | `_ %` | `_ m` | `_ m` |
| **RAM Usage** | `_ MB` | `_ MB` | `_ Mi` | `_ Mi` |
| **Update Time / Steps** | `_ s (_ steps)` | `_ s (_ steps)` | `_ s (_ steps)` | `_ s (_ steps)` |
| **Failure Recovery** | Manual / systemd | Manual / restart policy | Automatic (Self-Healing, 2 replicas) | Automatic (Self-Healing, 2 replicas) |
| **Data Persistence** | Local VM Disk | Named Volume (`learnlens_data`) | PVC (`learnlens-db-pvc`) | Persistent VM PostgreSQL |
