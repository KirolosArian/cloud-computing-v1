# Stage 4 — Hybrid Deployment (Kubernetes App Pods + Ubuntu VM PostgreSQL)

Combines all three technologies without modifying a single line of application code:
- **Docker (Stage 2):** Same `learnlens-app:v1` container image.
- **Kubernetes (Stage 3):** Runs 2 scalable, self-healing `learnlens-app` Pods inside Minikube.
- **VM (Stage 1):** Hosts the persistent **PostgreSQL** database directly on the Ubuntu VM.

```
Student / Instructor Browser
           │
           ▼
   Kubernetes Service (learnlens-service)
           │
     ┌─────┴─────┐
     ▼           ▼
 App Pod 1   App Pod 2   (Minikube / Docker image learnlens-app:v1)
     └─────┬─────┘
           │  DB_HOST=<VM_PRIVATE_IP>:5432
           ▼
  PostgreSQL on Ubuntu VM
```

---

## 1. Configure PostgreSQL on the Ubuntu VM (Allow Minikube Subnet Only)
1. Check PostgreSQL is running and seeded on the Ubuntu VM (from Stage 1):
   ```bash
   sudo systemctl status postgresql
   hostname -I
   ```
2. Edit `/etc/postgresql/16/main/postgresql.conf` so PostgreSQL listens on the VM interface:
   ```conf
   listen_addresses = '*'
   ```
3. Edit `/etc/postgresql/16/main/pg_hba.conf` to allow **only** the private VM & Minikube subnets (never `0.0.0.0/0`):
   ```conf
   # Allow VM & Minikube Docker-driver private subnets
   host    learnlens    learnlens_user    192.168.49.0/24     scram-sha-256
   host    learnlens    learnlens_user    192.168.222.0/24    scram-sha-256
   host    learnlens    learnlens_user    172.17.0.0/16       scram-sha-256
   ```
4. Restart PostgreSQL and allow Port `5432` from those private subnets only if `ufw` is active:
   ```bash
   sudo systemctl restart postgresql
   sudo ufw status
   # If ufw is active:
   sudo ufw allow from 192.168.49.0/24 to any port 5432 proto tcp
   sudo ufw allow from 192.168.222.0/24 to any port 5432 proto tcp
   ```

---

## 2. Remove Stage 3 In-Cluster Database (So Only VM DB is Used)
If you ran Stage 3 earlier, remove `learnlens-db` and `postgres-service` so Kubernetes only runs the App Pods:
```bash
kubectl delete deployment learnlens-db --ignore-not-found
kubectl delete service postgres-service --ignore-not-found
```

---

## 3. Deploy Hybrid Manifests to Minikube
1. Verify `DB_HOST` in `hybrid-config.yaml` matches your VM private IP (`hostname -I`, e.g., `192.168.222.131`).
2. Ensure `learnlens-db-secret` exists and `learnlens-app:v1` is loaded in Minikube:
   ```bash
   minikube image load learnlens-app:v1
   kubectl create secret generic learnlens-db-secret --from-literal=DB_PASSWORD=123456789 --dry-run=client -o yaml | kubectl apply -f -
   ```
3. Apply the Hybrid configuration:
   ```bash
   cd ~/LearnLens/deployment/hybrid
   kubectl apply -f hybrid-config.yaml
   kubectl apply -f app-deployment-hybrid.yaml
   kubectl apply -f app-service-hybrid.yaml
   kubectl get pods
   ```

---

## 4. Verify Connectivity & Data Persistence After Pod Deletion
1. Open the app (`minikube service learnlens-service --url` or `kubectl port-forward --address 0.0.0.0 svc/learnlens-service 3000:3000`).
2. Check `/api/health` returns `{"status":"healthy","application":"LearnLens","database":"connected"}`.
3. Create a quiz or submit an attempt, then delete **all** app pods simultaneously:
   ```bash
   kubectl delete pods -l app=learnlens
   kubectl get pods -w
   ```
4. Once Kubernetes recreates both Pods, refresh the browser and confirm all data is still intact because it lives on the Ubuntu VM's PostgreSQL server.
