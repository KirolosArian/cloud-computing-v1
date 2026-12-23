# دليل المناقشة السريع — Kirolos (Application Developer) & Team

> ملف سريع لمراجعة كل الأسئلة المتوقعة في مناقشة مشروع **LearnLens (CET 322)**.

---

## 1. فكرة التطبيق في 30 ثانية
- **LearnLens** منصة امتحانات ذكية (Learning Gap Detection).
- المشكلة في الامتحانات العادية إن الطالب بياخد درجة رقمية وخلاص (مثلاً 50%) من غير ما يعرف إيه الموضوع اللي وقع فيه.
- في LearnLens كل سؤال مربوط بـ **Topic** (زي Virtualization / Docker / Kubernetes). لما الطالب يحل الكويز، النظام بيحسب درجته في كل Topic بالمعادلة:
  `Topic Performance = (Correct Answers / Total Answered Questions) * 100`
- وبيصنفه حسب حدود الأدمن (الافتراضي `<50%` ضعيف، `50-79%` محتاج مراجعة، `>=80%` ممتاز)، ويطلعله **Learning Gap Map** ومعاها **روابط مذاكرة حقيقية** حسب مستواه.

---

## 2. الأسئلة الخاصة بجزئك (Application & Database)

### س1: التطبيق متكون من إيه وإزاي بيكلم الداتابيز؟
- **Frontend (`app/frontend/`):** HTML + CSS + JavaScript (صفحة دخول موحدة بتوجه الطالب أو المدرس حسب دوره، داشبورد الطالب بالمواد والكويزات والعد التنازلي والامتحان والـ Gap Map والرسائل، وداشبورد المدرس).
- **Backend (`app/backend/server.js`):** Node.js + Express بيسمع على Port `3000` وبيتصل بـ PostgreSQL على Port `5432` عن طريق مكتبة `pg`.

### س2: إزاي نفس كود التطبيق بيشتغل في الـ 4 مراحل (VM / Docker / K8s / Hybrid) من غير ما نغير الكود؟
- عن طريق **Environment Variables** (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`):
  - في **VM**: `DB_HOST=localhost`
  - في **Docker**: `DB_HOST=db` (اسم خدمة الداتابيز في `docker-compose.yml`)
  - في **Kubernetes**: `DB_HOST=postgres-service` (اسم الـ Service جوه الكلاستر)
  - في **Hybrid**: `DB_HOST=<VM_PRIVATE_IP>` (زي `192.168.222.131`)

### س3: إزاي نظام تسجيل الدخول شغال مع Kubernetes لما يبقى فيه أكتر من Pod؟
- بنستخدم **Stateless Tokens (HMAC-SHA256)** باستخدام مكتبة `crypto` في Node.js مع تشفير الباسورد بـ `scryptSync` + Salt.
- عشان مفيش Session متخزنة في رامات سيرفر واحد، لو الطلب راح لـ Pod 1 أو Pod 2 الاتنين بيعرفوا يتحققوا من الـ Token عادي.

### س4: إيه الجداول الرئيسية في PostgreSQL؟
1. `users`: حسابات المدرسين (`instructor`) والطلبة (`student`).
2. `topics`: المواد والموضوعات الدراسية.
3. `quizzes`: الكويزات + معاد البداية (`scheduled_at`) + الديدلاين (`deadline_at`) + السماح بالإعادة (`allow_retake`).
4. `questions` & `options`: الأسئلة (اختر `mcq`، صح وغلط `true_false`، مقالي `essay`، توصيل `matching`) واختياراتها.
5. `attempts` & `responses`: محاولات الطلبة وإجاباتهم ودرجاتهم.
6. `revision_links`: مصادر المذاكرة المصنفة حسب الـ Topic ومستوى الطالب (`poor`, `review`, `good`).
7. `grading_settings`: حدود الدرجات والتقييمات القابلة للتعديل من الأدمن.
8. `messages`: رسائل المدرس المباشرة للطلبة.

---

## 3. أهم أوامر الـ Cloud اللي ممكن تتسأل فيها

### Docker & Docker Compose
- `docker build -t learnlens-app:v1 .` ← بناء الـ Image من `Dockerfile`.
- `docker load -i learnlens-app-v1.tar` ← تحميل Image جاهزة من ملف `.tar`.
- `docker compose up -d` ← تشغيل الكونتينرز في الخلفية (`-d` = detached).
- `docker compose ps` ← عرض حالة الكونتينرز الشغالة.
- `docker compose down` ← وقف ومسح الكونتينرز مع **الحفاظ على البيانات في الـ Volume** (عكس `down -v` اللي بيمسح الـ Volume والبيانات!).
- `docker stats` ← قياس استهلاك الـ CPU والـ RAM للكونتينرز.

### VM & Nginx
- `sudo nginx -t` ← اختبار ملف إعدادات Nginx قبل التشغيل.
- `sudo systemctl restart nginx` ← إعادة تشغيل Nginx عشان يشتغل كـ Reverse Proxy من Port `80` إلى `3000`.
- `free -h` و `top` ← قياس استهلاك الرامات والبروسيسور.

### Kubernetes (Minikube)
- `minikube image load learnlens-app:v1` ← نقل الصورة لجوه Minikube.
- `kubectl apply -f <file.yaml>` ← تطبيق ملفات الـ Deployment / Service / PVC.
- `kubectl get pods` و `kubectl get services` ← عرض حالة الـ Pods والـ Services.
- `kubectl delete pod <NAME>` ← إثبات **Self-Healing** (Kubernetes بيعمل Pod بديلة لوحده فوراً).
- `kubectl scale deployment learnlens-app --replicas=4` ← إثبات **Scaling** من 2 لـ 4 نسخ بأمر واحد.

---

## 4. الفرق بين الـ 4 نماذج باختصار
- **VM:** نظام تشغيل كامل على Hypervisor ← أبطأ في التشغيل وأكتر استهلاكاً للرامات، بس معزول بالكامل.
- **Containers (Docker):** بيعزل التطبيق ومكتباته فقط ويشارك الـ Kernel بتاع اللينكس ← أخف وأسرع بكتير في التشغيل.
- **Kubernetes:** بيدير الكونتينرز ويوفر **High Availability + Self-Healing + Auto/Manual Scaling**.
- **Hybrid:** بيدمج مرونة Kubernetes للـ Application Pods (نسختين متوزع عليهم الحمل) مع ثبات وأمان PostgreSQL على الـ VM بحيث لو كل الـ Pods اتمسحت، البيانات تفضل موجودة.
