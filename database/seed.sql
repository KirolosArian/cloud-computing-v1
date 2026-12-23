-- ============================================================================
-- LearnLens Seed Data
-- Purpose: Populates default demo accounts (1 instructor, 2 students),
--          cloud topics, grading thresholds, 2 quizzes (1 available now,
--          1 scheduled in the future for countdown demo), questions, options,
--          level-targeted revision links, and 1 sample attempt + message.
-- ============================================================================

-- 1. Seed Demo Users (Instructor password: admin123 | Student password: 123456)
INSERT INTO public.users (user_id, full_name, email, password_hash, role) VALUES
(1, 'Dr. Marco Sameh (Instructor)', 'instructor@learnlens.edu', 'learnlens_seed_salt_admin123:c40ce62afd3c99405ba06d88366aedcc0fb63ab955cf79f2619ff30357f4137bab629848b5394651a37d9fd8406d20177bcf4a3f81476a7d3e1f134f329dd602', 'instructor'),
(2, 'Kirolos Erian', 'student@learnlens.edu', 'learnlens_seed_salt_123456:8f743e6125086f464f5893c1a85bd55132d3de1e2a223bdaa3900a543f6e29035e31fd658de6fe4a13304e48e9a458595a6a73c5fcb3ad4b83ee0fa298ba63c8', 'student'),
(3, 'Mazen Ahmed', 'mazen@learnlens.edu', 'learnlens_seed_salt_123456:8f743e6125086f464f5893c1a85bd55132d3de1e2a223bdaa3900a543f6e29035e31fd658de6fe4a13304e48e9a458595a6a73c5fcb3ad4b83ee0fa298ba63c8', 'student')
ON CONFLICT (email) DO NOTHING;

-- 2. Seed Default Global Grading Thresholds (<50% Poor, 50-79% Review, >=80% Good)
INSERT INTO public.grading_settings (setting_id, poor_max, review_max, poor_label, review_label, good_label) VALUES
(1, 50, 79, 'سيء جداً - محتاج تذاكر من البداية', 'مقبول - محتاج مراجعة', 'ممتاز - مستوى قوي')
ON CONFLICT (setting_id) DO NOTHING;

-- 3. Seed Subjects / Topics
INSERT INTO public.topics (topic_id, topic_name, description) VALUES
(1, 'Virtualization', 'Hypervisors, Virtual Machines (VMware / VirtualBox), Guest OS, and Networking.'),
(2, 'Docker', 'Containers, Dockerfiles, Images, Docker Compose, and Persistent Volumes.'),
(3, 'Kubernetes', 'Pods, Deployments, Services, Self-Healing, and Horizontal Scaling.')
ON CONFLICT (topic_id) DO NOTHING;

-- 4. Seed Quizzes:
--    Quiz 1: Available immediately (scheduled_at in the past)
--    Quiz 2: Scheduled 2 days from now (shows live countdown timer to students)
INSERT INTO public.quizzes (quiz_id, topic_id, title, description, scheduled_at, duration_minutes) VALUES
(1, 1, 'Cloud Computing Core Quiz', 'Covers Virtualization, Docker, and Kubernetes fundamentals.', NOW() - INTERVAL '1 hour', 15),
(2, 2, 'Docker Containers & Volumes Exam', 'Scheduled practical assessment on Dockerfiles, Compose, and Volumes.', NOW() + INTERVAL '2 days', 20),
(3, 3, 'Kubernetes & Hybrid Cloud Assessment', 'Evaluate Pods, Services, Self-Healing, and Hybrid DB connectivity.', NOW() - INTERVAL '1 day', 15)
ON CONFLICT (quiz_id) DO NOTHING;

-- 5. Seed Questions
INSERT INTO public.questions (question_id, quiz_id, topic_id, question_text) VALUES
(1, 1, 1, 'What is virtualization?'),
(2, 1, 1, 'Which tool is used to create virtual machines?'),
(3, 1, 2, 'What is Docker used for?'),
(4, 1, 2, 'What is a Docker image?'),
(5, 1, 3, 'What is Kubernetes used for?'),
(6, 1, 3, 'What is a Pod in Kubernetes?'),
(7, 3, 3, 'Which Kubernetes feature automatically replaces a deleted or crashed Pod?'),
(8, 3, 3, 'Which command scales a deployment named learnlens-app to 4 replicas?'),
(9, 3, 2, 'Why do we use a Named Volume with PostgreSQL in Docker?')
ON CONFLICT (question_id) DO NOTHING;

-- 6. Seed Options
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

-- 7. Seed Real, Verified Revision Links (Targeted by performance level: poor, review, good)
INSERT INTO public.revision_links (link_id, topic_id, title, url, target_level) VALUES
(1, 1, 'Virtualization Fundamentals (IBM Guide)', 'https://www.ibm.com/think/topics/virtualization', 'poor'),
(2, 1, 'Oracle VM VirtualBox Official Manual', 'https://www.virtualbox.org/manual/UserManual.html', 'poor'),
(3, 1, 'Ubuntu Server Official Documentation', 'https://ubuntu.com/server/docs', 'review'),
(4, 1, 'NGINX Beginner''s Guide (Reverse Proxy)', 'https://nginx.org/en/docs/beginners_guide.html', 'review'),
(5, 1, 'NGINX HTTP Proxy Module Reference', 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html', 'good'),
(6, 2, 'Docker 101 Interactive Tutorial', 'https://docs.docker.com/get-started/get-docker-tutorial/', 'poor'),
(7, 2, 'Docker Official Get Started Guide', 'https://docs.docker.com/get-started/', 'poor'),
(8, 2, 'Docker Compose Overview & Guide', 'https://docs.docker.com/compose/', 'review'),
(9, 2, 'Docker Volumes & Persistent Storage', 'https://docs.docker.com/engine/storage/volumes/', 'good'),
(10, 3, 'Kubernetes Basics Interactive Tutorial', 'https://kubernetes.io/docs/tutorials/kubernetes-basics/', 'poor'),
(11, 3, 'Kubernetes Official Tutorials Hub', 'https://kubernetes.io/docs/tutorials/', 'poor'),
(12, 3, 'Kubernetes Deployments Official Docs', 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/', 'review'),
(13, 3, 'Kubernetes Tutorials & Scaling Practice', 'https://kubernetes.io/docs/tutorials/', 'good')
ON CONFLICT (link_id) DO NOTHING;

-- 8. Seed 1 Sample Attempt (Mazen scored 33% on Quiz 1 -> triggers Poor evaluation & revision links)
INSERT INTO public.attempts (attempt_id, quiz_id, user_id, student_name, score_percent, correct_count, total_questions, grade_label) VALUES
(1, 1, 3, 'Mazen Ahmed', 33.33, 2, 6, 'سيء جداً - محتاج تذاكر من البداية')
ON CONFLICT (attempt_id) DO NOTHING;

INSERT INTO public.responses (response_id, attempt_id, question_id, option_id) VALUES
(1, 1, 1, 1),
(2, 1, 2, 5),
(3, 1, 3, 10),
(4, 1, 4, 14),
(5, 1, 5, 18),
(6, 1, 6, 22)
ON CONFLICT (attempt_id, question_id) DO NOTHING;

-- 9. Seed 1 Sample Message from Instructor to Student
INSERT INTO public.messages (message_id, sender_id, recipient_id, attempt_id, subject, body) VALUES
(1, 1, 2, NULL, 'مرحباً بك في LearnLens', 'ابدأ بحل كويز Cloud Computing Core Quiz عشان نحدد نقاط القوة والضعف عندك ونبعتلك مصادر المراجعة المناسبة.')
ON CONFLICT (message_id) DO NOTHING;

-- 10. Advance PostgreSQL Sequences so future INSERTs start after seeded IDs
SELECT setval('public.users_user_id_seq', COALESCE((SELECT MAX(user_id) FROM public.users), 1), true);
SELECT setval('public.grading_settings_setting_id_seq', COALESCE((SELECT MAX(setting_id) FROM public.grading_settings), 1), true);
SELECT setval('public.topics_topic_id_seq', COALESCE((SELECT MAX(topic_id) FROM public.topics), 1), true);
SELECT setval('public.quizzes_quiz_id_seq', COALESCE((SELECT MAX(quiz_id) FROM public.quizzes), 1), true);
SELECT setval('public.questions_question_id_seq', COALESCE((SELECT MAX(question_id) FROM public.questions), 1), true);
SELECT setval('public.options_option_id_seq', COALESCE((SELECT MAX(option_id) FROM public.options), 1), true);
SELECT setval('public.attempts_attempt_id_seq', COALESCE((SELECT MAX(attempt_id) FROM public.attempts), 1), true);
SELECT setval('public.responses_response_id_seq', COALESCE((SELECT MAX(response_id) FROM public.responses), 1), true);
SELECT setval('public.revision_links_link_id_seq', COALESCE((SELECT MAX(link_id) FROM public.revision_links), 1), true);
SELECT setval('public.messages_message_id_seq', COALESCE((SELECT MAX(message_id) FROM public.messages), 1), true);
