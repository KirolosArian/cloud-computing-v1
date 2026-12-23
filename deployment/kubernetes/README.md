# Stage 3 — Kubernetes Deployment (Minikube)

Runs **2 replicas** of `learnlens-app:v1` behind `learnlens-service` (`NodePort`), connected to a single `postgres:16` Pod backed by a `PersistentVolumeClaim` (`learnlens-db-pvc`).

---

## 1. Start Minikube & Load Local Docker Image
```bash
minikube start
kubectl get nodes
minikube status

# Load the image built in Stage 2 directly into Minikube
minikube image load learnlens-app:v1
```

---

## 2. Create Local Database Secret
Create the secret locally (never commit real passwords to GitHub):
```bash
kubectl create secret generic learnlens-db-secret --from-literal=DB_PASSWORD=123456789
```

---

## 3. Apply Kubernetes Manifests
```bash
cd ~/LearnLens/deployment/kubernetes
kubectl apply -f db-pvc.yaml
kubectl apply -f db-deployment.yaml
kubectl apply -f db-service.yaml
kubectl apply -f app-deployment.yaml
kubectl apply -f app-service.yaml

kubectl get pods
kubectl get services
```
Wait until all 3 pods (`1` DB pod + `2` App pods) show `1/1 Running` (`READY`).

---

## 4. Access LearnLens
```bash
minikube service learnlens-service --url
```
- Or forward port `3000` so you can also open it from your Windows host browser at `http://<VM_IP>:3000`:
  ```bash
  kubectl port-forward --address 0.0.0.0 svc/learnlens-service 3000:3000
  ```

---

## 5. Demonstrate Self-Healing & Scaling
### Self-Healing
```bash
kubectl get pods
kubectl delete pod <APP_POD_NAME>
kubectl get pods -w
```
Kubernetes immediately recreates a replacement Pod to maintain `replicas: 2`.

### Scaling (2 -> 4 -> 2)
```bash
kubectl scale deployment learnlens-app --replicas=4
kubectl get pods
# Return to 2 replicas after capturing screenshots
kubectl scale deployment learnlens-app --replicas=2
```

---

## 6. Resource Usage Measurement
```bash
minikube addons enable metrics-server
kubectl top pods
```
