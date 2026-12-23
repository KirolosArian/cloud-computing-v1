-- ============================================================================
-- LearnLens Database Schema (PostgreSQL 16)
-- Purpose: Stores users (instructors & students), subjects/topics, quizzes,
--          questions, options, student attempts, answers, revision resources,
--          configurable grading thresholds, and instructor-student messages.
-- ============================================================================

-- 1. USERS TABLE: Stores both Instructors (Admins) and Students for login & role detection
CREATE TABLE IF NOT EXISTS public.users (
    user_id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('instructor', 'student')),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. TOPICS TABLE: Represents academic subjects/modules (e.g., Virtualization, Docker, Kubernetes)
CREATE TABLE IF NOT EXISTS public.topics (
    topic_id SERIAL PRIMARY KEY,
    topic_name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT DEFAULT ''
);

-- 3. GRADING SETTINGS TABLE: Stores configurable grade thresholds & feedback labels set by Admin
CREATE TABLE IF NOT EXISTS public.grading_settings (
    setting_id SERIAL PRIMARY KEY,
    poor_max INTEGER NOT NULL DEFAULT 50,
    review_max INTEGER NOT NULL DEFAULT 79,
    poor_label VARCHAR(120) NOT NULL DEFAULT 'Needs Urgent Study (سيء جداً ومحتاج تذاكر)',
    review_label VARCHAR(120) NOT NULL DEFAULT 'Needs Review (محتاج مراجعة)',
    good_label VARCHAR(120) NOT NULL DEFAULT 'Good / Mastered (ممتاز)',
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. QUIZZES TABLE: Stores quizzes, linked subject (topic_id), optional scheduled date for countdown,
--    optional deadline_at, allow_retake flag, and optional per-quiz custom grading thresholds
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

-- 5. QUESTIONS TABLE: Each question belongs to a quiz, is tagged with a topic,
--    and supports 4 types: 'mcq', 'true_false', 'essay', and 'matching'.
CREATE TABLE IF NOT EXISTS public.questions (
    question_id SERIAL PRIMARY KEY,
    quiz_id INTEGER NOT NULL REFERENCES public.quizzes(quiz_id) ON DELETE CASCADE,
    topic_id INTEGER NOT NULL REFERENCES public.topics(topic_id) ON DELETE CASCADE,
    question_text TEXT NOT NULL,
    question_type VARCHAR(20) NOT NULL DEFAULT 'mcq' CHECK (question_type IN ('mcq', 'true_false', 'essay', 'matching')),
    metadata JSONB DEFAULT '{}'::jsonb
);

-- 6. OPTIONS TABLE: Multiple-choice / True-False options for each question
CREATE TABLE IF NOT EXISTS public.options (
    option_id SERIAL PRIMARY KEY,
    question_id INTEGER NOT NULL REFERENCES public.questions(question_id) ON DELETE CASCADE,
    option_text TEXT NOT NULL,
    is_correct BOOLEAN DEFAULT false,
    UNIQUE (question_id, option_id)
);

-- 7. ATTEMPTS TABLE: Records every time a student submits a quiz, along with calculated score summary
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

-- 8. RESPONSES TABLE: Stores the student's answer for each question
--    (option_id for MCQ/True-False, text_answer for Essay, matching_answer for Matching)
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

-- 9. REVISION LINKS TABLE: Targeted study links per topic and performance level (poor / review / good / all)
CREATE TABLE IF NOT EXISTS public.revision_links (
    link_id SERIAL PRIMARY KEY,
    topic_id INTEGER NOT NULL REFERENCES public.topics(topic_id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    url TEXT NOT NULL,
    target_level VARCHAR(20) NOT NULL DEFAULT 'poor' CHECK (target_level IN ('poor', 'review', 'good', 'all'))
);

-- 10. MESSAGES TABLE: Direct feedback/messages sent by an Instructor to a specific Student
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
