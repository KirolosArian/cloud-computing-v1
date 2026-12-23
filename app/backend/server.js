// ============================================================================
// LearnLens Backend Server (Node.js + Express + PostgreSQL)
// Purpose:
//   1. Serves the static Frontend files from ../frontend.
//   2. Handles Authentication (Login / Register) and detects user role
//      (Instructor/Admin vs Student) using stateless HMAC tokens.
//   3. Provides REST APIs for Subjects (Topics), Quizzes, Questions,
//      Countdown Scheduling, Student Submissions, Learning Gap Map analytics,
//      Targeted Revision Links, Configurable Grading Rules, and Direct Messaging.
// ============================================================================

require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Secret key used to sign login tokens (reads from env var in Docker/K8s, falls back for local dev)
const AUTH_SECRET = process.env.AUTH_SECRET || 'learnlens_dev_secret_key_change_in_prod';

// Parse JSON request bodies and enable CORS
app.use(cors());
app.use(express.json());

// ============================================================================
// PostgreSQL Connection Pool
// Reads connection details from Environment Variables so the exact same code
// runs in VM (localhost), Docker (db), Kubernetes (postgres-service), and Hybrid (VM IP).
// ============================================================================
const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || 'learnlens',
    user: process.env.DB_USER || 'learnlens_user',
    password: process.env.DB_PASSWORD || '123456789'
});

// ============================================================================
// Password Hashing & Stateless Token Helpers (Built-in Node.js 'crypto')
// Stateless tokens allow multiple Kubernetes replicas to verify users without shared memory.
// ============================================================================
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuffer = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(derived, keyBuffer);
}

function createToken(user) {
    const payload = {
        user_id: user.user_id,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        exp: Date.now() + 24 * 60 * 60 * 1000 // Valid for 24 hours
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
    return `${encoded}.${signature}`;
}

function verifyToken(token) {
    if (!token || !token.includes('.')) return null;
    const [encoded, signature] = token.split('.');
    const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
    if (signature.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) return null;

    try {
        const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
        if (!payload.exp || Date.now() > payload.exp) return null;
        return payload;
    } catch {
        return null;
    }
}

// ============================================================================
// Authentication Middlewares
// ============================================================================
function extractUser(req) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    return verifyToken(authHeader.slice(7));
}

// Optional auth: attaches req.user if a valid token is present
function optionalAuth(req, res, next) {
    req.user = extractUser(req);
    next();
}

// Required auth: blocks unauthenticated requests with 401
function requireAuth(req, res, next) {
    const user = extractUser(req);
    if (!user) {
        return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    req.user = user;
    next();
}

// Role guard: ensures only an Instructor (Admin) can perform admin actions
function requireInstructor(req, res, next) {
    const user = extractUser(req);
    if (!user) {
        return res.status(401).json({ error: 'Authentication required.' });
    }
    if (user.role !== 'instructor') {
        return res.status(403).json({ error: 'Instructor privileges required.' });
    }
    req.user = user;
    next();
}

// ============================================================================
// Database Migration & Idempotent Seeding on Startup
// Ensures both fresh databases and already-running Docker/VM volumes get all
// required tables, columns, and default demo accounts automatically.
// ============================================================================
async function initDatabase() {
    const client = await pool.connect();
    try {
        // Prevent race conditions when multiple Kubernetes replicas start simultaneously
        await client.query('SELECT pg_advisory_lock(987654321)');

        await client.query(`
            CREATE TABLE IF NOT EXISTS public.users (
                user_id SERIAL PRIMARY KEY,
                full_name VARCHAR(120) NOT NULL,
                email VARCHAR(150) NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role VARCHAR(20) NOT NULL CHECK (role IN ('instructor', 'student')),
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS public.topics (
                topic_id SERIAL PRIMARY KEY,
                topic_name VARCHAR(100) NOT NULL UNIQUE,
                description TEXT DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS public.grading_settings (
                setting_id SERIAL PRIMARY KEY,
                poor_max INTEGER NOT NULL DEFAULT 50,
                review_max INTEGER NOT NULL DEFAULT 79,
                poor_label VARCHAR(120) NOT NULL DEFAULT 'سيء جداً - محتاج تذاكر من البداية',
                review_label VARCHAR(120) NOT NULL DEFAULT 'مقبول - محتاج مراجعة',
                good_label VARCHAR(120) NOT NULL DEFAULT 'ممتاز - مستوى قوي',
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS public.quizzes (
                quiz_id SERIAL PRIMARY KEY,
                topic_id INTEGER REFERENCES public.topics(topic_id) ON DELETE SET NULL,
                title VARCHAR(200) NOT NULL,
                description TEXT,
                scheduled_at TIMESTAMP WITH TIME ZONE,
                deadline_at TIMESTAMP WITH TIME ZONE,
                allow_retake BOOLEAN NOT NULL DEFAULT true,
                duration_minutes INTEGER DEFAULT 15,
                poor_max INTEGER,
                review_max INTEGER,
                poor_label VARCHAR(120),
                review_label VARCHAR(120),
                good_label VARCHAR(120),
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS public.questions (
                question_id SERIAL PRIMARY KEY,
                quiz_id INTEGER NOT NULL REFERENCES public.quizzes(quiz_id) ON DELETE CASCADE,
                topic_id INTEGER NOT NULL REFERENCES public.topics(topic_id) ON DELETE CASCADE,
                question_text TEXT NOT NULL,
                question_type VARCHAR(20) NOT NULL DEFAULT 'mcq',
                metadata JSONB DEFAULT '{}'::jsonb
            );

            CREATE TABLE IF NOT EXISTS public.options (
                option_id SERIAL PRIMARY KEY,
                question_id INTEGER NOT NULL REFERENCES public.questions(question_id) ON DELETE CASCADE,
                option_text TEXT NOT NULL,
                is_correct BOOLEAN DEFAULT false,
                UNIQUE (question_id, option_id)
            );

            CREATE TABLE IF NOT EXISTS public.attempts (
                attempt_id SERIAL PRIMARY KEY,
                quiz_id INTEGER NOT NULL REFERENCES public.quizzes(quiz_id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL,
                student_name VARCHAR(100) NOT NULL,
                score_percent NUMERIC(5, 2) DEFAULT 0,
                correct_count INTEGER DEFAULT 0,
                total_questions INTEGER DEFAULT 0,
                grade_label VARCHAR(120) DEFAULT '',
                submitted_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS public.responses (
                response_id SERIAL PRIMARY KEY,
                attempt_id INTEGER NOT NULL REFERENCES public.attempts(attempt_id) ON DELETE CASCADE,
                question_id INTEGER NOT NULL REFERENCES public.questions(question_id) ON DELETE CASCADE,
                option_id INTEGER,
                text_answer TEXT,
                matching_answer JSONB,
                is_correct BOOLEAN,
                UNIQUE (attempt_id, question_id),
                FOREIGN KEY (question_id, option_id) REFERENCES public.options(question_id, option_id)
            );

            CREATE TABLE IF NOT EXISTS public.revision_links (
                link_id SERIAL PRIMARY KEY,
                topic_id INTEGER NOT NULL REFERENCES public.topics(topic_id) ON DELETE CASCADE,
                title VARCHAR(200) NOT NULL,
                url TEXT NOT NULL,
                target_level VARCHAR(20) NOT NULL DEFAULT 'poor'
            );

            CREATE TABLE IF NOT EXISTS public.messages (
                message_id SERIAL PRIMARY KEY,
                sender_id INTEGER NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
                recipient_id INTEGER NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
                attempt_id INTEGER REFERENCES public.attempts(attempt_id) ON DELETE SET NULL,
                subject VARCHAR(200) NOT NULL,
                body TEXT NOT NULL,
                is_read BOOLEAN DEFAULT false,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Upgrade existing tables safely if this DB already existed from v1
        await client.query(`
            ALTER TABLE public.topics ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS topic_id INTEGER REFERENCES public.topics(topic_id) ON DELETE SET NULL;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMP WITH TIME ZONE;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMP WITH TIME ZONE;
            ALTER TABLE public.quizzes ALTER COLUMN scheduled_at TYPE TIMESTAMP WITH TIME ZONE;
            ALTER TABLE public.quizzes ALTER COLUMN deadline_at TYPE TIMESTAMP WITH TIME ZONE;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS allow_retake BOOLEAN NOT NULL DEFAULT true;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS duration_minutes INTEGER DEFAULT 15;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS poor_max INTEGER;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS review_max INTEGER;
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS poor_label VARCHAR(120);
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS review_label VARCHAR(120);
            ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS good_label VARCHAR(120);
            ALTER TABLE public.attempts ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL;
            ALTER TABLE public.attempts ADD COLUMN IF NOT EXISTS score_percent NUMERIC(5, 2) DEFAULT 0;
            ALTER TABLE public.attempts ADD COLUMN IF NOT EXISTS correct_count INTEGER DEFAULT 0;
            ALTER TABLE public.attempts ADD COLUMN IF NOT EXISTS total_questions INTEGER DEFAULT 0;
            ALTER TABLE public.attempts ADD COLUMN IF NOT EXISTS grade_label VARCHAR(120) DEFAULT '';
            ALTER TABLE public.revision_links ADD COLUMN IF NOT EXISTS target_level VARCHAR(20) NOT NULL DEFAULT 'poor';
            ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS question_type VARCHAR(20) NOT NULL DEFAULT 'mcq';
            ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
            ALTER TABLE public.responses ALTER COLUMN option_id DROP NOT NULL;
            ALTER TABLE public.responses ADD COLUMN IF NOT EXISTS text_answer TEXT;
            ALTER TABLE public.responses ADD COLUMN IF NOT EXISTS matching_answer JSONB;
            ALTER TABLE public.responses ADD COLUMN IF NOT EXISTS is_correct BOOLEAN;
        `);

        // Ensure default grading settings row exists
        const settingsRes = await client.query('SELECT COUNT(*)::int AS cnt FROM public.grading_settings');
        if (settingsRes.rows[0].cnt === 0) {
            await client.query(`
                INSERT INTO public.grading_settings (poor_max, review_max, poor_label, review_label, good_label)
                VALUES (50, 79, 'سيء جداً - محتاج تذاكر من البداية', 'مقبول - محتاج مراجعة', 'ممتاز - مستوى قوي')
            `);
        }

        // Ensure demo Instructor & Student accounts exist
        const usersCount = await client.query('SELECT COUNT(*)::int AS cnt FROM public.users');
        if (usersCount.rows[0].cnt === 0) {
            await client.query(
                `INSERT INTO public.users (full_name, email, password_hash, role) VALUES
                 ($1, $2, $3, 'instructor'),
                 ($4, $5, $6, 'student'),
                 ($7, $8, $9, 'student')
                 ON CONFLICT (email) DO NOTHING`,
                [
                    'Dr. Marco Sameh (Instructor)', 'instructor@learnlens.edu', hashPassword('admin123'),
                    'Kirolos Erian', 'student@learnlens.edu', hashPassword('123456'),
                    'Mazen Ahmed', 'mazen@learnlens.edu', hashPassword('123456')
                ]
            );
        }

        // Ensure topics exist on a completely fresh DB (e.g., new K8s PVC or VM setup)
        const topicsCount = await client.query('SELECT COUNT(*)::int AS cnt FROM public.topics');
        if (topicsCount.rows[0].cnt === 0) {
            await client.query(`
                INSERT INTO public.topics (topic_id, topic_name, description) VALUES
                (1, 'Virtualization', 'Hypervisors, Virtual Machines (VMware / VirtualBox), Guest OS, and Networking.'),
                (2, 'Docker', 'Containers, Dockerfiles, Images, Docker Compose, and Persistent Volumes.'),
                (3, 'Kubernetes', 'Pods, Deployments, Services, Self-Healing, and Horizontal Scaling.')
                ON CONFLICT (topic_id) DO NOTHING;

                INSERT INTO public.quizzes (quiz_id, topic_id, title, description, scheduled_at, duration_minutes) VALUES
                (1, 1, 'Cloud Computing Core Quiz', 'Covers Virtualization, Docker, and Kubernetes fundamentals.', NOW() - INTERVAL '1 hour', 15),
                (2, 2, 'Docker Containers & Volumes Exam', 'Scheduled practical assessment on Dockerfiles, Compose, and Volumes.', NOW() + INTERVAL '2 days', 20),
                (3, 3, 'Kubernetes & Hybrid Cloud Assessment', 'Evaluate Pods, Services, Self-Healing, and Hybrid DB connectivity.', NOW() - INTERVAL '1 day', 15)
                ON CONFLICT (quiz_id) DO NOTHING;

                INSERT INTO public.questions (question_id, quiz_id, topic_id, question_text, question_type) VALUES
                (1, 1, 1, 'What is virtualization?', 'mcq'),
                (2, 1, 1, 'Which tool is used to create virtual machines?', 'mcq'),
                (3, 1, 2, 'What is Docker used for?', 'mcq'),
                (4, 1, 2, 'What is a Docker image?', 'mcq'),
                (5, 1, 3, 'What is Kubernetes used for?', 'mcq'),
                (6, 1, 3, 'What is a Pod in Kubernetes?', 'mcq'),
                (7, 3, 3, 'Which Kubernetes feature automatically replaces a deleted or crashed Pod?', 'mcq'),
                (8, 3, 3, 'Which command scales a deployment named learnlens-app to 4 replicas?', 'mcq'),
                (9, 3, 2, 'Why do we use a Named Volume with PostgreSQL in Docker?', 'mcq')
                ON CONFLICT (question_id) DO NOTHING;

                INSERT INTO public.options (option_id, question_id, option_text, is_correct) VALUES
                (1, 1, 'Creating virtual environments and running multiple OS on one host', true),
                (2, 1, 'Deleting databases automatically', false),
                (3, 1, 'Designing static websites only', false),
                (4, 1, 'Sending bulk emails', false),
                (5, 2, 'VMware / VirtualBox', true),
                (6, 2, 'PostgreSQL', false),
                (7, 2, 'HTML', false),
                (8, 2, 'CSS', false),
                (9, 3, 'Packaging and running applications in isolated containers', true),
                (10, 3, 'Editing images', false),
                (11, 3, 'Writing Word documents', false),
                (12, 3, 'Managing printer drivers', false),
                (13, 4, 'A read-only template used for creating containers', true),
                (14, 4, 'A database table', false),
                (15, 4, 'A physical network cable', false),
                (16, 4, 'A web browser plugin', false),
                (17, 5, 'Orchestrating, scaling, and managing containers', true),
                (18, 5, 'Creating text documents', false),
                (19, 5, 'Editing videos', false),
                (20, 5, 'Designing logos', false),
                (21, 6, 'The smallest deployable unit in Kubernetes', true),
                (22, 6, 'A physical hard drive', false),
                (23, 6, 'A database column', false),
                (24, 6, 'A CSS selector', false),
                (25, 7, 'Self-Healing', true),
                (26, 7, 'Static Typing', false),
                (27, 7, 'Port Mirroring', false),
                (28, 7, 'CSS Flexbox', false),
                (29, 8, 'kubectl scale deployment learnlens-app --replicas=4', true),
                (30, 8, 'docker build --replicas=4', false),
                (31, 8, 'nginx -t --scale 4', false),
                (32, 8, 'psql --replicas 4', false),
                (33, 9, 'To persist database data even when the container restarts or is removed', true),
                (34, 9, 'To increase monitor refresh rate', false),
                (35, 9, 'To compile JavaScript faster', false),
                (36, 9, 'To delete logs every second', false)
                ON CONFLICT (option_id) DO NOTHING;

                INSERT INTO public.attempts (attempt_id, quiz_id, user_id, student_name, score_percent, correct_count, total_questions, grade_label) VALUES
                (1, 1, 3, 'Mazen Ahmed', 33.33, 2, 6, 'سيء جداً - محتاج تذاكر من البداية')
                ON CONFLICT (attempt_id) DO NOTHING;

                INSERT INTO public.responses (response_id, attempt_id, question_id, option_id, is_correct) VALUES
                (1, 1, 1, 1, true),
                (2, 1, 2, 5, true),
                (3, 1, 3, 10, false),
                (4, 1, 4, 14, false),
                (5, 1, 5, 18, false),
                (6, 1, 6, 22, false)
                ON CONFLICT (attempt_id, question_id) DO NOTHING;

                INSERT INTO public.messages (message_id, sender_id, recipient_id, attempt_id, subject, body) VALUES
                (1, 1, 2, NULL, 'مرحباً بك في LearnLens', 'ابدأ بحل كويز Cloud Computing Core Quiz عشان نحدد نقاط القوة والضعف عندك ونبعتلك مصادر المراجعة المناسبة.')
                ON CONFLICT (message_id) DO NOTHING;

                SELECT setval('public.users_user_id_seq', COALESCE((SELECT MAX(user_id) FROM public.users), 1), true);
                SELECT setval('public.topics_topic_id_seq', COALESCE((SELECT MAX(topic_id) FROM public.topics), 1), true);
                SELECT setval('public.quizzes_quiz_id_seq', COALESCE((SELECT MAX(quiz_id) FROM public.quizzes), 1), true);
                SELECT setval('public.questions_question_id_seq', COALESCE((SELECT MAX(question_id) FROM public.questions), 1), true);
                SELECT setval('public.options_option_id_seq', COALESCE((SELECT MAX(option_id) FROM public.options), 1), true);
                SELECT setval('public.attempts_attempt_id_seq', COALESCE((SELECT MAX(attempt_id) FROM public.attempts), 1), true);
                SELECT setval('public.responses_response_id_seq', COALESCE((SELECT MAX(response_id) FROM public.responses), 1), true);
                SELECT setval('public.messages_message_id_seq', COALESCE((SELECT MAX(message_id) FROM public.messages), 1), true);
            `);
        }

        // Ensure topics have descriptions & quiz 1 is linked to topic 1 if migrating from old seed
        await client.query(`
            UPDATE public.topics SET description = 'Hypervisors, Virtual Machines (VMware / VirtualBox), Guest OS, and Networking.'
            WHERE topic_id = 1 AND (description IS NULL OR description = '');
            UPDATE public.topics SET description = 'Containers, Dockerfiles, Images, Docker Compose, and Persistent Volumes.'
            WHERE topic_id = 2 AND (description IS NULL OR description = '');
            UPDATE public.topics SET description = 'Pods, Deployments, Services, Self-Healing, and Horizontal Scaling.'
            WHERE topic_id = 3 AND (description IS NULL OR description = '');
            UPDATE public.quizzes SET topic_id = 1 WHERE quiz_id = 1 AND topic_id IS NULL;
        `);

        // Add a future scheduled quiz if only 1 quiz exists (so countdown timer works out of the box)
        const quizCount = await client.query('SELECT COUNT(*)::int AS cnt FROM public.quizzes');
        if (quizCount.rows[0].cnt === 1) {
            const topicRes = await client.query('SELECT topic_id FROM public.topics ORDER BY topic_id LIMIT 2');
            const topicId = topicRes.rows[1]?.topic_id || topicRes.rows[0]?.topic_id || null;
            if (topicId) {
                await client.query(
                    `INSERT INTO public.quizzes (topic_id, title, description, scheduled_at, duration_minutes)
                     VALUES ($1, 'Docker Containers & Volumes Exam', 'Scheduled practical assessment on Dockerfiles, Compose, and Volumes.', NOW() + INTERVAL '2 days', 20)`,
                    [topicId]
                );
            }
        }

        // Ensure real verified revision resources exist for every topic & student level
        const realLinks = [
            [1, 'Virtualization Fundamentals (IBM Guide)', 'https://www.ibm.com/think/topics/virtualization', 'poor'],
            [1, 'Oracle VM VirtualBox Official Manual', 'https://www.virtualbox.org/manual/UserManual.html', 'poor'],
            [1, 'Ubuntu Server Official Documentation', 'https://ubuntu.com/server/docs', 'review'],
            [1, "NGINX Beginner's Guide (Reverse Proxy)", 'https://nginx.org/en/docs/beginners_guide.html', 'review'],
            [1, 'NGINX HTTP Proxy Module Reference', 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html', 'good'],
            [2, 'Docker 101 Interactive Tutorial', 'https://docs.docker.com/get-started/get-docker-tutorial/', 'poor'],
            [2, 'Docker Official Get Started Guide', 'https://docs.docker.com/get-started/', 'poor'],
            [2, 'Docker Compose Overview & Guide', 'https://docs.docker.com/compose/', 'review'],
            [2, 'Docker Volumes & Persistent Storage', 'https://docs.docker.com/engine/storage/volumes/', 'good'],
            [3, 'Kubernetes Basics Interactive Tutorial', 'https://kubernetes.io/docs/tutorials/kubernetes-basics/', 'poor'],
            [3, 'Kubernetes Official Tutorials Hub', 'https://kubernetes.io/docs/tutorials/', 'poor'],
            [3, 'Kubernetes Deployments Official Docs', 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/', 'review'],
            [3, 'Kubernetes Tutorials & Scaling Practice', 'https://kubernetes.io/docs/tutorials/', 'good']
        ];
        for (const [topicId, title, url, targetLevel] of realLinks) {
            const exists = await client.query(
                'SELECT 1 FROM public.revision_links WHERE topic_id = $1 AND url = $2 AND target_level = $3',
                [topicId, url, targetLevel]
            );
            if (exists.rows.length === 0) {
                await client.query(
                    'INSERT INTO public.revision_links (topic_id, title, url, target_level) VALUES ($1, $2, $3, $4)',
                    [topicId, title, url, targetLevel]
                );
            }
        }

        console.log('Database initialized and verified successfully.');
    } finally {
        await client.query('SELECT pg_advisory_unlock(987654321)').catch(() => {});
        client.release();
    }
}

// ============================================================================
// Helper: Grading Classification Logic
// Evaluates a numeric percentage against quiz-specific or global thresholds.
// ============================================================================
async function getEffectiveGradingRules(quizRow = null) {
    const res = await pool.query('SELECT * FROM public.grading_settings ORDER BY setting_id LIMIT 1');
    const globalRule = res.rows[0] || {
        poor_max: 50,
        review_max: 79,
        poor_label: 'سيء جداً - محتاج تذاكر من البداية',
        review_label: 'مقبول - محتاج مراجعة',
        good_label: 'ممتاز - مستوى قوي'
    };

    if (!quizRow) return globalRule;
    return {
        poor_max: quizRow.poor_max !== null && quizRow.poor_max !== undefined ? Number(quizRow.poor_max) : Number(globalRule.poor_max),
        review_max: quizRow.review_max !== null && quizRow.review_max !== undefined ? Number(quizRow.review_max) : Number(globalRule.review_max),
        poor_label: quizRow.poor_label || globalRule.poor_label,
        review_label: quizRow.review_label || globalRule.review_label,
        good_label: quizRow.good_label || globalRule.good_label
    };
}

function classifyPercentage(percent, rules) {
    const p = Number(percent);
    if (p < Number(rules.poor_max)) {
        return { level: 'poor', label: rules.poor_label };
    }
    if (p <= Number(rules.review_max)) {
        return { level: 'review', label: rules.review_label };
    }
    return { level: 'good', label: rules.good_label };
}

// Serve Frontend static files (HTML, CSS, JS) with no-store so updates appear immediately without browser cache issues
app.use(express.static(path.join(__dirname, '../frontend'), {
    etag: false,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store');
    }
}));

// ============================================================================
// 1. HEALTH CHECK API (Used by Docker, Kubernetes Readiness Probes, and Measurements)
// ============================================================================
app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({
            status: 'healthy',
            application: 'LearnLens',
            database: 'connected'
        });
    } catch (error) {
        console.error('Health check failed:', error.message);
        res.status(503).json({
            status: 'unhealthy',
            database: 'disconnected'
        });
    }
});

// ============================================================================
// 2. AUTHENTICATION APIs (Login with Role Detection & Student Registration)
// ============================================================================
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required.' });
        }

        const result = await pool.query(
            'SELECT user_id, full_name, email, password_hash, role FROM public.users WHERE LOWER(email) = LOWER($1)',
            [email.trim()]
        );

        const user = result.rows[0];
        if (!user || !verifyPassword(password, user.password_hash)) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const token = createToken(user);
        res.json({
            token,
            user: {
                user_id: user.user_id,
                full_name: user.full_name,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Login error:', error.message);
        res.status(500).json({ error: 'Login failed.' });
    }
});

app.post('/api/auth/register', async (req, res) => {
    try {
        const { full_name, email, password } = req.body;
        if (!full_name || !email || !password || password.length < 4) {
            return res.status(400).json({ error: 'Full name, valid email, and password (min 4 chars) are required.' });
        }

        const existing = await pool.query('SELECT user_id FROM public.users WHERE LOWER(email) = LOWER($1)', [email.trim()]);
        if (existing.rows.length > 0) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }

        const passwordHash = hashPassword(password);
        const inserted = await pool.query(
            `INSERT INTO public.users (full_name, email, password_hash, role)
             VALUES ($1, $2, $3, 'student')
             RETURNING user_id, full_name, email, role`,
            [full_name.trim(), email.trim().toLowerCase(), passwordHash]
        );

        const user = inserted.rows[0];
        const token = createToken(user);
        res.status(201).json({ token, user });
    } catch (error) {
        console.error('Register error:', error.message);
        res.status(500).json({ error: 'Registration failed.' });
    }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
});

// ============================================================================
// 3. SUBJECTS / TOPICS APIs
// ============================================================================
app.get('/api/topics', optionalAuth, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                t.topic_id,
                t.topic_name,
                t.description,
                COUNT(DISTINCT qz.quiz_id)::int AS quiz_count
            FROM public.topics t
            LEFT JOIN public.quizzes qz ON qz.topic_id = t.topic_id
                OR EXISTS (SELECT 1 FROM public.questions qs WHERE qs.quiz_id = qz.quiz_id AND qs.topic_id = t.topic_id)
            GROUP BY t.topic_id
            ORDER BY t.topic_id
        `);
        res.json(result.rows);
    } catch (error) {
        console.error('Load topics error:', error.message);
        res.status(500).json({ error: 'Failed to load topics.' });
    }
});

app.post('/api/topics', requireInstructor, async (req, res) => {
    try {
        const { topic_name, description } = req.body;
        if (!topic_name || !topic_name.trim()) {
            return res.status(400).json({ error: 'Topic name is required.' });
        }
        const inserted = await pool.query(
            'INSERT INTO public.topics (topic_name, description) VALUES ($1, $2) RETURNING *',
            [topic_name.trim(), (description || '').trim()]
        );
        res.status(201).json(inserted.rows[0]);
    } catch (error) {
        if (error.code === '23505') {
            return res.status(409).json({ error: 'Topic name already exists.' });
        }
        console.error('Create topic error:', error.message);
        res.status(500).json({ error: 'Failed to create topic.' });
    }
});

// ============================================================================
// 4. QUIZZES APIs (List, Get Single Quiz, Create Quiz with Questions & Thresholds)
// ============================================================================
app.get('/api/quizzes', optionalAuth, async (req, res) => {
    try {
        const { topicId } = req.query;
        const params = [];
        let whereClause = '';

        if (topicId) {
            params.push(Number(topicId));
            whereClause = `
                WHERE qz.topic_id = $1
                   OR EXISTS (SELECT 1 FROM public.questions qs WHERE qs.quiz_id = qz.quiz_id AND qs.topic_id = $1)
            `;
        }

        const quizzesRes = await pool.query(
            `SELECT
                qz.*,
                t.topic_name,
                COUNT(DISTINCT qs.question_id)::int AS question_count
             FROM public.quizzes qz
             LEFT JOIN public.topics t ON t.topic_id = qz.topic_id
             LEFT JOIN public.questions qs ON qs.quiz_id = qz.quiz_id
             ${whereClause}
             GROUP BY qz.quiz_id, t.topic_name
             ORDER BY qz.quiz_id DESC`,
            params
        );

        const quizzes = quizzesRes.rows;

        // If a student is logged in, attach their latest attempt for each quiz
        if (req.user && req.user.role === 'student' && quizzes.length > 0) {
            const attemptsRes = await pool.query(
                `SELECT DISTINCT ON (quiz_id)
                    attempt_id, quiz_id, score_percent, correct_count, total_questions, grade_label, submitted_at
                 FROM public.attempts
                 WHERE user_id = $1
                 ORDER BY quiz_id, submitted_at DESC`,
                [req.user.user_id]
            );
            const attemptMap = new Map(attemptsRes.rows.map(a => [a.quiz_id, a]));
            quizzes.forEach(qz => {
                qz.my_attempt = attemptMap.get(qz.quiz_id) || null;
            });
        }

        res.json(quizzes);
    } catch (error) {
        console.error('Load quizzes error:', error.message);
        res.status(500).json({ error: 'Failed to load quizzes.' });
    }
});

app.get('/api/quizzes/:id', optionalAuth, async (req, res) => {
    try {
        const quizId = Number(req.params.id);
        const quizRes = await pool.query(
            `SELECT qz.*, t.topic_name
             FROM public.quizzes qz
             LEFT JOIN public.topics t ON t.topic_id = qz.topic_id
             WHERE qz.quiz_id = $1`,
            [quizId]
        );

        if (quizRes.rows.length === 0) {
            return res.status(404).json({ error: 'Quiz not found.' });
        }

        const quiz = quizRes.rows[0];
        const isInstructor = req.user && req.user.role === 'instructor';

        // Enforce schedule, deadline, and allow_retake rules for students
        const now = new Date();
        const isUpcoming = quiz.scheduled_at && new Date(quiz.scheduled_at) > now;
        const isExpired = quiz.deadline_at && new Date(quiz.deadline_at) < now;

        if (!isInstructor && isUpcoming) {
            return res.status(403).json({
                error: 'Quiz is not open yet.',
                scheduled_at: quiz.scheduled_at,
                quiz
            });
        }

        if (!isInstructor && isExpired) {
            return res.status(403).json({
                error: 'The deadline for this quiz has passed.',
                deadline_at: quiz.deadline_at
            });
        }

        if (!isInstructor && !quiz.allow_retake && req.user) {
            const prevAttempt = await pool.query(
                'SELECT 1 FROM public.attempts WHERE quiz_id = $1 AND user_id = $2 LIMIT 1',
                [quizId, req.user.user_id]
            );
            if (prevAttempt.rows.length > 0) {
                return res.status(403).json({
                    error: 'Retakes are not allowed for this quiz.'
                });
            }
        }

        const questionsRes = await pool.query(
            `SELECT qs.question_id, qs.topic_id, t.topic_name, qs.question_text, qs.question_type, qs.metadata
             FROM public.questions qs
             JOIN public.topics t ON t.topic_id = qs.topic_id
             WHERE qs.quiz_id = $1
             ORDER BY qs.question_id`,
            [quizId]
        );

        const optionsRes = await pool.query(
            `SELECT o.option_id, o.question_id, o.option_text ${isInstructor ? ', o.is_correct' : ''}
             FROM public.options o
             JOIN public.questions qs ON qs.question_id = o.question_id
             WHERE qs.quiz_id = $1
             ORDER BY o.option_id`,
            [quizId]
        );

        const optionsByQ = new Map();
        optionsRes.rows.forEach(opt => {
            if (!optionsByQ.has(opt.question_id)) optionsByQ.set(opt.question_id, []);
            optionsByQ.get(opt.question_id).push(opt);
        });

        // Build safe question objects (shuffle matching right items & hide essay model answer for students)
        const questions = questionsRes.rows.map(q => {
            const meta = q.metadata || {};
            let safeMetadata = {};
            if (q.question_type === 'matching' && Array.isArray(meta.pairs)) {
                const leftItems = meta.pairs.map(p => p.left);
                const rightItems = meta.pairs.map(p => p.right).sort(() => Math.random() - 0.5);
                safeMetadata = isInstructor ? meta : { left_items: leftItems, right_items: rightItems };
            } else if (q.question_type === 'essay') {
                safeMetadata = isInstructor ? meta : {};
            }

            return {
                question_id: q.question_id,
                topic_id: q.topic_id,
                topic_name: q.topic_name,
                question_text: q.question_text,
                question_type: q.question_type || 'mcq',
                metadata: safeMetadata,
                options: optionsByQ.get(q.question_id) || []
            };
        });

        const rules = await getEffectiveGradingRules(quiz);

        res.json({ ...quiz, grading_rules: rules, questions });
    } catch (error) {
        console.error('Get quiz error:', error.message);
        res.status(500).json({ error: 'Failed to load quiz details.' });
    }
});

// Instructor creates a new quiz with questions (mcq, true_false, essay, matching)
app.post('/api/quizzes', requireInstructor, async (req, res) => {
    const client = await pool.connect();
    try {
        const {
            title,
            description,
            topic_id,
            scheduled_at,
            deadline_at,
            allow_retake,
            duration_minutes,
            poor_max,
            review_max,
            poor_label,
            review_label,
            good_label,
            questions
        } = req.body;

        if (!title || !Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ error: 'Quiz title and at least one question are required.' });
        }

        if (scheduled_at && deadline_at && new Date(deadline_at) <= new Date(scheduled_at)) {
            return res.status(400).json({ error: 'Deadline must be after the scheduled start time.' });
        }

        await client.query('BEGIN');

        const quizInsert = await client.query(
            `INSERT INTO public.quizzes
             (topic_id, title, description, scheduled_at, deadline_at, allow_retake, duration_minutes, poor_max, review_max, poor_label, review_label, good_label)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             RETURNING *`,
            [
                topic_id ? Number(topic_id) : null,
                title.trim(),
                (description || '').trim(),
                scheduled_at || null,
                deadline_at || null,
                allow_retake === undefined ? true : Boolean(allow_retake),
                Number(duration_minutes) || 15,
                poor_max !== '' && poor_max !== undefined && poor_max !== null ? Number(poor_max) : null,
                review_max !== '' && review_max !== undefined && review_max !== null ? Number(review_max) : null,
                poor_label || null,
                review_label || null,
                good_label || null
            ]
        );

        const createdQuiz = quizInsert.rows[0];

        for (const q of questions) {
            const qType = ['mcq', 'true_false', 'essay', 'matching'].includes(q.question_type) ? q.question_type : 'mcq';
            if (!q.question_text || !q.question_text.trim()) {
                throw new Error('Every question must have question text.');
            }
            const qTopicId = Number(q.topic_id || topic_id);
            if (!qTopicId) {
                throw new Error('Each question must be assigned to a valid topic.');
            }

            let metadata = {};
            if (qType === 'essay') {
                metadata = { model_answer: (q.model_answer || '').trim() };
            } else if (qType === 'matching') {
                const pairs = Array.isArray(q.pairs) ? q.pairs.filter(p => p.left?.trim() && p.right?.trim()) : [];
                if (pairs.length < 2) {
                    throw new Error('Matching questions must have at least 2 valid pairs.');
                }
                metadata = { pairs: pairs.map(p => ({ left: p.left.trim(), right: p.right.trim() })) };
            } else {
                if (!Array.isArray(q.options) || q.options.length < 2) {
                    throw new Error('MCQ and True/False questions must have at least 2 options.');
                }
            }

            const qInsert = await client.query(
                `INSERT INTO public.questions (quiz_id, topic_id, question_text, question_type, metadata)
                 VALUES ($1, $2, $3, $4, $5) RETURNING question_id`,
                [createdQuiz.quiz_id, qTopicId, q.question_text.trim(), qType, JSON.stringify(metadata)]
            );
            const questionId = qInsert.rows[0].question_id;

            if (qType === 'mcq' || qType === 'true_false') {
                for (const opt of q.options) {
                    await client.query(
                        `INSERT INTO public.options (question_id, option_text, is_correct)
                         VALUES ($1, $2, $3)`,
                        [questionId, opt.option_text.trim(), Boolean(opt.is_correct)]
                    );
                }
            }
        }

        await client.query('COMMIT');
        res.status(201).json(createdQuiz);
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Create quiz error:', error.message);
        res.status(400).json({ error: error.message || 'Failed to create quiz.' });
    } finally {
        client.release();
    }
});

// ============================================================================
// 5. QUIZ SUBMISSION & LEARNING GAP MAP RESULT APIs
// ============================================================================
app.post('/api/quizzes/:id/submit', optionalAuth, async (req, res) => {
    const client = await pool.connect();
    try {
        const quizId = Number(req.params.id);
        const { answers, student_name } = req.body;

        if (!Array.isArray(answers) || answers.length === 0) {
            return res.status(400).json({ error: 'Answers array is required.' });
        }

        const quizRes = await client.query('SELECT * FROM public.quizzes WHERE quiz_id = $1', [quizId]);
        if (quizRes.rows.length === 0) {
            return res.status(404).json({ error: 'Quiz not found.' });
        }
        const quiz = quizRes.rows[0];

        if (quiz.scheduled_at && new Date(quiz.scheduled_at) > new Date()) {
            return res.status(403).json({ error: 'This quiz has not started yet.' });
        }

        if (quiz.deadline_at && new Date(quiz.deadline_at) < new Date()) {
            return res.status(403).json({ error: 'The deadline for this quiz has passed.' });
        }

        if (!quiz.allow_retake && req.user) {
            const prevAttempt = await client.query(
                'SELECT 1 FROM public.attempts WHERE quiz_id = $1 AND user_id = $2 LIMIT 1',
                [quizId, req.user.user_id]
            );
            if (prevAttempt.rows.length > 0) {
                return res.status(403).json({ error: 'Retakes are not allowed for this quiz.' });
            }
        }

        const questionsRes = await client.query(
            'SELECT question_id, question_type, metadata FROM public.questions WHERE quiz_id = $1',
            [quizId]
        );
        const questionMap = new Map(questionsRes.rows.map(q => [q.question_id, q]));

        const optionsRes = await client.query(
            `SELECT o.option_id, o.is_correct
             FROM public.options o
             JOIN public.questions qs ON qs.question_id = o.question_id
             WHERE qs.quiz_id = $1`,
            [quizId]
        );
        const optionCorrectMap = new Map(optionsRes.rows.map(o => [o.option_id, o.is_correct]));

        const effectiveName = (req.user && req.user.full_name) || student_name || 'Guest Student';
        const effectiveUserId = (req.user && req.user.user_id) || null;

        await client.query('BEGIN');

        const attemptInsert = await client.query(
            `INSERT INTO public.attempts (quiz_id, user_id, student_name)
             VALUES ($1, $2, $3) RETURNING attempt_id`,
            [quizId, effectiveUserId, effectiveName]
        );
        const attemptId = attemptInsert.rows[0].attempt_id;

        for (const ans of answers) {
            const qId = Number(ans.question_id);
            const qInfo = questionMap.get(qId);
            if (!qInfo) continue;

            const qType = qInfo.question_type || 'mcq';
            let optionId = null;
            let textAnswer = null;
            let matchingAnswer = null;
            let isCorrect = false;

            if (qType === 'mcq' || qType === 'true_false') {
                optionId = Number(ans.option_id);
                isCorrect = Boolean(optionCorrectMap.get(optionId));
            } else if (qType === 'essay') {
                textAnswer = String(ans.text_answer || '').trim();
                const expected = (qInfo.metadata?.model_answer || '').trim().toLowerCase();
                // Auto-check essay if instructor provided keywords/model answer; instructor can override anytime
                if (expected && textAnswer) {
                    const keywords = expected.split(',').map(k => k.trim()).filter(Boolean);
                    isCorrect = keywords.some(kw => textAnswer.toLowerCase().includes(kw));
                } else {
                    isCorrect = textAnswer.length > 0 && !expected;
                }
            } else if (qType === 'matching') {
                const expectedPairs = Array.isArray(qInfo.metadata?.pairs) ? qInfo.metadata.pairs : [];
                const submittedPairs = Array.isArray(ans.matching_answer) ? ans.matching_answer : [];
                matchingAnswer = JSON.stringify(submittedPairs);
                isCorrect = expectedPairs.length > 0 && expectedPairs.every(ep => {
                    const match = submittedPairs.find(sp => sp.left === ep.left);
                    return match && match.right === ep.right;
                });
            }

            await client.query(
                `INSERT INTO public.responses (attempt_id, question_id, option_id, text_answer, matching_answer, is_correct)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (attempt_id, question_id) DO UPDATE
                 SET option_id = EXCLUDED.option_id,
                     text_answer = EXCLUDED.text_answer,
                     matching_answer = EXCLUDED.matching_answer,
                     is_correct = EXCLUDED.is_correct`,
                [attemptId, qId, optionId, textAnswer, matchingAnswer, isCorrect]
            );
        }

        // Calculate score summary for this attempt
        const scoreRes = await client.query(
            `SELECT
                COUNT(qs.question_id)::int AS total_questions,
                COUNT(CASE WHEN COALESCE(r.is_correct, o.is_correct, false) THEN 1 END)::int AS correct_count
             FROM public.questions qs
             LEFT JOIN public.responses r ON r.question_id = qs.question_id AND r.attempt_id = $1
             LEFT JOIN public.options o ON o.option_id = r.option_id
             WHERE qs.quiz_id = $2`,
            [attemptId, quizId]
        );

        const totalQuestions = scoreRes.rows[0].total_questions || 0;
        const correctCount = scoreRes.rows[0].correct_count || 0;
        const scorePercent = totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 100).toFixed(2)) : 0;

        const rules = await getEffectiveGradingRules(quiz);
        const overallClass = classifyPercentage(scorePercent, rules);

        await client.query(
            `UPDATE public.attempts
             SET score_percent = $1, correct_count = $2, total_questions = $3, grade_label = $4
             WHERE attempt_id = $5`,
            [scorePercent, correctCount, totalQuestions, overallClass.label, attemptId]
        );

        await client.query('COMMIT');
        res.status(201).json({
            attempt_id: attemptId,
            score_percent: scorePercent,
            correct_count: correctCount,
            total_questions: totalQuestions,
            grade_label: overallClass.label,
            level: overallClass.level
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Submit quiz error:', error.message);
        res.status(500).json({ error: 'Failed to submit quiz answers.' });
    } finally {
        client.release();
    }
});

// Computes full Learning Gap Map & level-matched Revision Links for an attempt
app.get('/api/attempts/:id/result', optionalAuth, async (req, res) => {
    try {
        const attemptId = Number(req.params.id);

        const attemptRes = await pool.query(
            `SELECT a.*, qz.title AS quiz_title, qz.poor_max, qz.review_max, qz.poor_label, qz.review_label, qz.good_label
             FROM public.attempts a
             JOIN public.quizzes qz ON qz.quiz_id = a.quiz_id
             WHERE a.attempt_id = $1`,
            [attemptId]
        );

        if (attemptRes.rows.length === 0) {
            return res.status(404).json({ error: 'Attempt not found.' });
        }

        const attempt = attemptRes.rows[0];
        const rules = await getEffectiveGradingRules(attempt);

        // Per-topic performance calculation using: (Correct Answers / Total Answered Questions) * 100
        const topicBreakdownRes = await pool.query(
            `SELECT
                t.topic_id,
                t.topic_name,
                COUNT(r.response_id)::int AS total_answered,
                COUNT(CASE WHEN COALESCE(r.is_correct, o.is_correct, false) THEN 1 END)::int AS correct_answers
             FROM public.questions qs
             JOIN public.topics t ON t.topic_id = qs.topic_id
             LEFT JOIN public.responses r ON r.question_id = qs.question_id AND r.attempt_id = $1
             LEFT JOIN public.options o ON o.option_id = r.option_id
             WHERE qs.quiz_id = $2
             GROUP BY t.topic_id, t.topic_name
             ORDER BY t.topic_id`,
            [attemptId, attempt.quiz_id]
        );

        // Fetch all revision links so we can match each topic with links for the student's level
        const linksRes = await pool.query('SELECT * FROM public.revision_links ORDER BY link_id');
        const allLinks = linksRes.rows;

        let totalCorrect = 0;
        let totalQuestions = 0;

        const learningGapMap = topicBreakdownRes.rows.map(row => {
            totalCorrect += row.correct_answers;
            totalQuestions += row.total_answered;
            const pct = row.total_answered > 0
                ? Number(((row.correct_answers / row.total_answered) * 100).toFixed(2))
                : 0;
            const classification = classifyPercentage(pct, rules);

            // Match links for this topic & level (or 'all'); if none match the exact level, fallback to topic links when weak
            let topicLinks = allLinks.filter(
                l => l.topic_id === row.topic_id && (l.target_level === classification.level || l.target_level === 'all')
            );
            if (topicLinks.length === 0 && classification.level !== 'good') {
                topicLinks = allLinks.filter(l => l.topic_id === row.topic_id);
            }

            return {
                topic_id: row.topic_id,
                topic_name: row.topic_name,
                correct_answers: row.correct_answers,
                total_answered: row.total_answered,
                percentage: pct,
                level: classification.level,
                status_label: classification.label,
                revision_links: topicLinks
            };
        });

        const overallPercent = totalQuestions > 0
            ? Number(((totalCorrect / totalQuestions) * 100).toFixed(2))
            : Number(attempt.score_percent || 0);
        const overallClass = classifyPercentage(overallPercent, rules);

        // Provide per-question review across all 4 types (MCQ, True/False, Essay, Matching)
        const reviewRes = await pool.query(
            `SELECT
                r.response_id,
                qs.question_id,
                qs.question_text,
                qs.question_type,
                qs.metadata,
                t.topic_name,
                chosen.option_text AS chosen_option,
                r.text_answer,
                r.matching_answer,
                COALESCE(r.is_correct, chosen.is_correct, false) AS is_correct,
                correct_opt.option_text AS correct_option
             FROM public.questions qs
             JOIN public.topics t ON t.topic_id = qs.topic_id
             LEFT JOIN public.responses r ON r.question_id = qs.question_id AND r.attempt_id = $1
             LEFT JOIN public.options chosen ON chosen.option_id = r.option_id
             LEFT JOIN public.options correct_opt ON correct_opt.question_id = qs.question_id AND correct_opt.is_correct = true
             WHERE qs.quiz_id = $2
             ORDER BY qs.question_id`,
            [attemptId, attempt.quiz_id]
        );

        res.json({
            attempt_id: attempt.attempt_id,
            quiz_id: attempt.quiz_id,
            quiz_title: attempt.quiz_title,
            student_name: attempt.student_name,
            submitted_at: attempt.submitted_at,
            correct_count: totalCorrect,
            total_questions: totalQuestions,
            score_percent: overallPercent,
            level: overallClass.level,
            grade_label: overallClass.label,
            grading_rules: rules,
            learning_gap_map: learningGapMap,
            question_review: reviewRes.rows
        });
    } catch (error) {
        console.error('Get attempt result error:', error.message);
        res.status(500).json({ error: 'Failed to load attempt result.' });
    }
});

// Instructor manually grades/overrides an Essay (or any) response and recalculates attempt score
app.patch('/api/responses/:id/grade', requireInstructor, async (req, res) => {
    const client = await pool.connect();
    try {
        const responseId = Number(req.params.id);
        const isCorrect = Boolean(req.body.is_correct);

        await client.query('BEGIN');
        const upd = await client.query(
            'UPDATE public.responses SET is_correct = $1 WHERE response_id = $2 RETURNING attempt_id',
            [isCorrect, responseId]
        );
        if (upd.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Response not found.' });
        }

        const attemptId = upd.rows[0].attempt_id;
        const attemptRes = await client.query(
            `SELECT a.quiz_id, qz.poor_max, qz.review_max, qz.poor_label, qz.review_label, qz.good_label
             FROM public.attempts a JOIN public.quizzes qz ON qz.quiz_id = a.quiz_id
             WHERE a.attempt_id = $1`,
            [attemptId]
        );
        const quizRow = attemptRes.rows[0];

        const scoreRes = await client.query(
            `SELECT
                COUNT(qs.question_id)::int AS total_questions,
                COUNT(CASE WHEN COALESCE(r.is_correct, o.is_correct, false) THEN 1 END)::int AS correct_count
             FROM public.questions qs
             LEFT JOIN public.responses r ON r.question_id = qs.question_id AND r.attempt_id = $1
             LEFT JOIN public.options o ON o.option_id = r.option_id
             WHERE qs.quiz_id = $2`,
            [attemptId, quizRow.quiz_id]
        );

        const totalQuestions = scoreRes.rows[0].total_questions || 0;
        const correctCount = scoreRes.rows[0].correct_count || 0;
        const scorePercent = totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 100).toFixed(2)) : 0;
        const rules = await getEffectiveGradingRules(quizRow);
        const overallClass = classifyPercentage(scorePercent, rules);

        await client.query(
            `UPDATE public.attempts
             SET score_percent = $1, correct_count = $2, total_questions = $3, grade_label = $4
             WHERE attempt_id = $5`,
            [scorePercent, correctCount, totalQuestions, overallClass.label, attemptId]
        );

        await client.query('COMMIT');
        res.json({ updated: true, attempt_id: attemptId, score_percent: scorePercent });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Manual grade error:', error.message);
        res.status(500).json({ error: 'Failed to update response grade.' });
    } finally {
        client.release();
    }
});

// ============================================================================
// 6. ANALYTICS, GRADING SETTINGS, REVISION LINKS, STUDENTS & MESSAGING APIs
// ============================================================================
app.get('/api/analytics/:quizId/topics', optionalAuth, async (req, res) => {
    try {
        const { quizId } = req.params;
        const isAll = quizId === 'all';
        const rules = await getEffectiveGradingRules();

        const query = isAll
            ? `SELECT
                t.topic_id,
                t.topic_name,
                COUNT(r.response_id)::int AS total_answers,
                COUNT(CASE WHEN COALESCE(r.is_correct, o.is_correct, false) THEN 1 END)::int AS correct_answers
               FROM public.topics t
               LEFT JOIN public.questions qs ON qs.topic_id = t.topic_id
               LEFT JOIN public.responses r ON r.question_id = qs.question_id
               LEFT JOIN public.options o ON o.option_id = r.option_id
               GROUP BY t.topic_id, t.topic_name
               ORDER BY t.topic_id`
            : `SELECT
                t.topic_id,
                t.topic_name,
                COUNT(r.response_id)::int AS total_answers,
                COUNT(CASE WHEN COALESCE(r.is_correct, o.is_correct, false) THEN 1 END)::int AS correct_answers
               FROM public.questions qs
               JOIN public.topics t ON t.topic_id = qs.topic_id
               LEFT JOIN public.responses r ON r.question_id = qs.question_id
               LEFT JOIN public.options o ON o.option_id = r.option_id
               WHERE qs.quiz_id = $1
               GROUP BY t.topic_id, t.topic_name
               ORDER BY t.topic_id`;

        const result = await pool.query(query, isAll ? [] : [Number(quizId)]);
        const analytics = result.rows.map(row => {
            const pct = row.total_answers > 0
                ? Number(((row.correct_answers / row.total_answers) * 100).toFixed(2))
                : 0;
            const classification = classifyPercentage(pct, rules);
            return {
                ...row,
                percentage: pct,
                level: row.total_answers > 0 ? classification.level : 'none',
                status_label: row.total_answers > 0 ? classification.label : 'No attempts yet'
            };
        });

        res.json(analytics);
    } catch (error) {
        console.error('Analytics error:', error.message);
        res.status(500).json({ error: 'Failed to load analytics.' });
    }
});

// Grading Settings (Global thresholds configurable by Instructor)
app.get('/api/grading-settings', async (req, res) => {
    try {
        const rules = await getEffectiveGradingRules();
        res.json(rules);
    } catch (error) {
        res.status(500).json({ error: 'Failed to load grading settings.' });
    }
});

app.put('/api/grading-settings', requireInstructor, async (req, res) => {
    try {
        const { poor_max, review_max, poor_label, review_label, good_label } = req.body;
        const pMax = Number(poor_max);
        const rMax = Number(review_max);

        if (Number.isNaN(pMax) || Number.isNaN(rMax) || pMax <= 0 || rMax <= pMax || rMax >= 100) {
            return res.status(400).json({ error: 'Thresholds must satisfy: 0 < poor_max < review_max < 100.' });
        }

        const updated = await pool.query(
            `UPDATE public.grading_settings
             SET poor_max = $1, review_max = $2, poor_label = $3, review_label = $4, good_label = $5, updated_at = CURRENT_TIMESTAMP
             WHERE setting_id = (SELECT setting_id FROM public.grading_settings ORDER BY setting_id LIMIT 1)
             RETURNING *`,
            [pMax, rMax, poor_label.trim(), review_label.trim(), good_label.trim()]
        );

        res.json(updated.rows[0]);
    } catch (error) {
        console.error('Update grading settings error:', error.message);
        res.status(500).json({ error: 'Failed to update grading settings.' });
    }
});

// Revision Links CRUD
app.get('/api/revision-links', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT rl.*, t.topic_name
            FROM public.revision_links rl
            JOIN public.topics t ON t.topic_id = rl.topic_id
            ORDER BY rl.topic_id, rl.link_id
        `);
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: 'Failed to load revision links.' });
    }
});

app.post('/api/revision-links', requireInstructor, async (req, res) => {
    try {
        const { topic_id, title, url, target_level } = req.body;
        if (!topic_id || !title || !url) {
            return res.status(400).json({ error: 'Topic, title, and URL are required.' });
        }
        const inserted = await pool.query(
            `INSERT INTO public.revision_links (topic_id, title, url, target_level)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [Number(topic_id), title.trim(), url.trim(), target_level || 'poor']
        );
        res.status(201).json(inserted.rows[0]);
    } catch (error) {
        res.status(500).json({ error: 'Failed to add revision link.' });
    }
});

app.delete('/api/revision-links/:id', requireInstructor, async (req, res) => {
    try {
        await pool.query('DELETE FROM public.revision_links WHERE link_id = $1', [Number(req.params.id)]);
        res.json({ deleted: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete revision link.' });
    }
});

// Instructor view of all student attempts & registered students
app.get('/api/instructor/attempts', requireInstructor, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                a.attempt_id,
                a.quiz_id,
                qz.title AS quiz_title,
                a.user_id,
                COALESCE(u.full_name, a.student_name) AS student_name,
                u.email AS student_email,
                a.score_percent,
                a.correct_count,
                a.total_questions,
                a.grade_label,
                a.submitted_at
            FROM public.attempts a
            JOIN public.quizzes qz ON qz.quiz_id = a.quiz_id
            LEFT JOIN public.users u ON u.user_id = a.user_id
            ORDER BY a.submitted_at DESC
        `);
        res.json(result.rows);
    } catch (error) {
        console.error('Load attempts error:', error.message);
        res.status(500).json({ error: 'Failed to load student attempts.' });
    }
});

app.get('/api/instructor/students', requireInstructor, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT user_id, full_name, email, created_at
            FROM public.users
            WHERE role = 'student'
            ORDER BY user_id
        `);
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: 'Failed to load students.' });
    }
});

// Direct Messaging (Instructor -> Student)
app.get('/api/messages', requireAuth, async (req, res) => {
    try {
        const query = req.user.role === 'instructor'
            ? `SELECT m.*, rec.full_name AS recipient_name, rec.email AS recipient_email, snd.full_name AS sender_name
               FROM public.messages m
               JOIN public.users rec ON rec.user_id = m.recipient_id
               JOIN public.users snd ON snd.user_id = m.sender_id
               ORDER BY m.created_at DESC`
            : `SELECT m.*, snd.full_name AS sender_name
               FROM public.messages m
               JOIN public.users snd ON snd.user_id = m.sender_id
               WHERE m.recipient_id = $1
               ORDER BY m.created_at DESC`;

        const result = await pool.query(query, req.user.role === 'instructor' ? [] : [req.user.user_id]);
        res.json(result.rows);
    } catch (error) {
        console.error('Load messages error:', error.message);
        res.status(500).json({ error: 'Failed to load messages.' });
    }
});

app.post('/api/messages', requireInstructor, async (req, res) => {
    try {
        const { recipient_id, attempt_id, subject, body } = req.body;
        if (!recipient_id || !subject || !body) {
            return res.status(400).json({ error: 'Recipient, subject, and message body are required.' });
        }
        const inserted = await pool.query(
            `INSERT INTO public.messages (sender_id, recipient_id, attempt_id, subject, body)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [req.user.user_id, Number(recipient_id), attempt_id ? Number(attempt_id) : null, subject.trim(), body.trim()]
        );
        res.status(201).json(inserted.rows[0]);
    } catch (error) {
        console.error('Send message error:', error.message);
        res.status(500).json({ error: 'Failed to send message.' });
    }
});

app.patch('/api/messages/:id/read', requireAuth, async (req, res) => {
    try {
        await pool.query(
            'UPDATE public.messages SET is_read = true WHERE message_id = $1 AND recipient_id = $2',
            [Number(req.params.id), req.user.user_id]
        );
        res.json({ updated: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to mark message as read.' });
    }
});

// ============================================================================
// Start Server after Database Initialization
// ============================================================================
async function startServer() {
    try {
        await initDatabase();
    } catch (error) {
        console.error('Warning during initial DB setup (will retry on requests):', error.message);
    }

    app.listen(PORT, '0.0.0.0', () => {
        console.log(`LearnLens server running on port ${PORT}`);
    });
}

startServer();
