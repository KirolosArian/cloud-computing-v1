# LearnLens — Learning Gap Detection & Targeted Revision Platform

**Course:** CET 322 — Introduction to Cloud Computing (Track B: Education)  
**Academic Year:** 2026 / 2027

LearnLens is a full-stack web application (**Node.js + Express + PostgreSQL**) designed to detect student learning gaps at the **topic level** rather than showing only a total quiz score, and to deploy the exact same containerized application across **4 Cloud Deployment Models**: Virtual Machine, Docker Containers, Kubernetes (Minikube), and Hybrid Architecture.

---

## Key Application Features
- **Role-Based Authentication:** Single sign-in page automatically routes **Instructors (Admins)** and **Students** to their dedicated workspaces using stateless HMAC tokens (`crypto`).
- **Student Workspace:**
  - Browse assigned **Subjects / Topics** (`Virtualization`, `Docker`, `Kubernetes`, and custom subjects).
  - View quizzes with **live countdown timers** for upcoming exams, **enforced deadlines**, and **retake rules**.
  - Answer **4 question types**: Multiple Choice (MCQ), True / False, Essay, and Matching.
  - Inspect **Learning Gap Map** per topic with **verified, level-targeted revision links** (`poor`, `review`, `good`).
  - Read **Instructor Messages** in an interactive inbox.
- **Instructor Control Panel:**
  - Topic-level performance analytics across all students.
  - **2-Step Quiz Builder** with numbered clickable question list, 4 question types, start countdown, deadline, and retake control.
  - Customizable **Grading Thresholds & Evaluation Labels** and **Revision Resources Manager**.
  - View all student attempts, override Essay grades, and send direct feedback messages to students.

---

## Repository Structure
```text
LearnLens/
├── app/
│   ├── backend/
│   │   ├── package.json
│   │   ├── server.js          # Express API, Auth, DB auto-migration & gap analytics
│   │   └── .env.example
│   ├── frontend/
│   │   ├── index.html
│   │   ├── style.css
│   │   └── script.js
│   └── Dockerfile
├── database/
│   ├── schema.sql             # 10 PostgreSQL tables & constraints
│   └── seed.sql               # Demo users, subjects, quizzes & real revision links
├── deployment/
│   ├── vm/                    # Stage 1: Nginx reverse proxy, systemd unit & guide
│   ├── docker/                # Stage 2: Docker Compose, Named Volume & guide
│   ├── kubernetes/            # Stage 3: Minikube Deployments, Services, PVC & guide
│   └── hybrid/                # Stage 4: K8s App Pods + Ubuntu VM PostgreSQL guide
├── docs/
│   ├── architecture.md        # System architecture, APIs & formulas
│   ├── measurements.md        # Experimental measurement procedures & comparison table
│   ├── DEFENSE_CHEATSHEET_AR.md
│   └── screenshots/
├── scripts/
│   └── measure_startup.sh     # Startup time measurement script
└── README.md
```

---

## Quick Start Across All 4 Deployment Models

> **Important:** The application reads database settings strictly from Environment Variables (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`), requiring **zero code changes** across stages.

1. **Local Development (Direct Node.js + PostgreSQL):**
   ```bash
   cd app/backend
   cp .env.example .env   # Configure local PostgreSQL credentials
   npm install
   node server.js
   ```
   Open `http://localhost:3000` (check health at `http://localhost:3000/api/health`).

2. **Stage 1 — Virtual Machine (Ubuntu + PostgreSQL + Nginx):**  
   Follow [deployment/vm/README.md](deployment/vm/README.md).

3. **Stage 2 — Docker Containers (Docker Compose):**  
   ```bash
   cd deployment/docker
   cp .env.example .env   # Set DB_PASSWORD
   docker compose up -d --build
   ```
   See [deployment/docker/README.md](deployment/docker/README.md) for persistence & `docker stats` checks.

4. **Stage 3 — Kubernetes (Minikube):**  
   Follow [deployment/kubernetes/README.md](deployment/kubernetes/README.md).

5. **Stage 4 — Hybrid (Kubernetes App Pods + Ubuntu VM PostgreSQL):**  
   Follow [deployment/hybrid/README.md](deployment/hybrid/README.md).

---

## Default Demo Accounts (Seeded)
| Role | Email | Password |
|---|---|---|
| **Instructor (Admin)** | `instructor@learnlens.edu` | `admin123` |
| **Student (Kirolos)** | `student@learnlens.edu` | `123456` |
| **Student (Mazen - Sample Low Score)** | `mazen@learnlens.edu` | `123456` |

---

## Team & Roles (CET 322)
- **Marco Sameh Samir:** Team Lead — Project planning, GitHub workflow, integration & final delivery
- **Kirolos Erian Waness:** Application Developer — Full-stack application, REST APIs & PostgreSQL schema
- **Mahmoud Esmat Ahmed:** VM Engineer — Ubuntu VM setup, local PostgreSQL & Nginx reverse proxy
- **Mohamed Mazen Ahmed:** Container Engineer — Dockerfile, image management, Docker Compose & persistent volumes
- **Mohamed Ayman Elsayed:** Kubernetes Engineer — Minikube cluster, YAML manifests, Self-Healing & Scaling
- **Hassan Abdelfatah:** Integration & Measurement Lead — Hybrid architecture, metrics collection & comparison
