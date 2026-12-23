// ============================================================================
// LearnLens Frontend Controller (script.js)
// Purpose:
//   - Checks API/Database health continuously for the Navbar indicator.
//   - Manages Authentication (Login / Student Registration) and automatically
//     routes the user to the Student Dashboard or Instructor Dashboard based
//     on the role returned by the backend server.
//   - Renders Student Subjects, Subject Quizzes, Live Exam Countdown Timers,
//     Quiz Runner, Learning Gap Map + Targeted Revision Links, and Inbox.
//   - Renders Instructor Analytics, Students Table, Direct Messaging Modal,
//     Quiz & Subject Builder, Grading Thresholds Editor, and Revision Sources.
// ============================================================================

// Global client state
const state = {
    token: localStorage.getItem('learnlens_token') || null,
    user: null,
    topics: [],
    quizzes: [],
    selectedTopic: null,
    activeQuiz: null,
    countdownIntervals: [],
    gradingRules: null,
    // Quiz Builder 2-step state: draft quiz info + numbered question slots list
    builderDraftQuiz: null,
    builderSlots: [],
    activeSlotIndex: 0
};

// ============================================================================
// 1. UTILITY HELPERS (API Requests, Toasts, Escaping, Countdown Formatting)
// ============================================================================

// Wrapper around fetch() that automatically attaches the Bearer Auth Token
async function apiFetch(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token) {
        headers.Authorization = `Bearer ${state.token}`;
    }

    const response = await fetch(url, { ...options, headers });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
}

// Displays animated toast notifications in the top-right corner
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
}

// Escapes HTML characters to safely display database text in the DOM
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Clears active countdown intervals before re-rendering quiz lists
function clearCountdowns() {
    state.countdownIntervals.forEach(id => clearInterval(id));
    state.countdownIntervals = [];
}

// Converts remaining milliseconds into a readable "Xd Xh Xm Xs" countdown string
function formatCountdown(ms) {
    if (ms <= 0) return 'Opening now...';
    const totalSec = Math.floor(ms / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${days}d : ${String(hours).padStart(2, '0')}h : ${String(mins).padStart(2, '0')}m : ${String(secs).padStart(2, '0')}s`;
}

// ============================================================================
// 2. SYSTEM HEALTH CHECK (Navbar Live Indicator)
// ============================================================================
async function checkHealth() {
    const pill = document.getElementById('healthPill');
    const text = document.getElementById('statusText');
    try {
        const data = await apiFetch('/api/health');
        if (data.status === 'healthy') {
            pill.className = 'health-pill online';
            text.textContent = 'Online • DB Connected';
            return;
        }
        throw new Error('Unhealthy');
    } catch {
        pill.className = 'health-pill offline';
        text.textContent = 'Offline • DB Error';
    }
}

// ============================================================================
// 3. AUTHENTICATION & ROLE-BASED ROUTING
// ============================================================================

// Helper called by the Quick Demo Login buttons on the login card
window.fillDemoLogin = function fillDemoLogin(email, password) {
    document.getElementById('loginEmail').value = email;
    document.getElementById('loginPassword').value = password;
    document.getElementById('loginForm').dispatchEvent(new Event('submit'));
};

// Switches between Login and Student Sign Up tabs
document.getElementById('showLoginTab').addEventListener('click', () => {
    document.getElementById('showLoginTab').classList.add('active');
    document.getElementById('showRegisterTab').classList.remove('active');
    document.getElementById('loginForm').classList.remove('hidden');
    document.getElementById('registerForm').classList.add('hidden');
});

document.getElementById('showRegisterTab').addEventListener('click', () => {
    document.getElementById('showRegisterTab').classList.add('active');
    document.getElementById('showLoginTab').classList.remove('active');
    document.getElementById('registerForm').classList.remove('hidden');
    document.getElementById('loginForm').classList.add('hidden');
});

// Handles login: sends email + password to server, receives user role & token
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    try {
        const data = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password })
        });
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem('learnlens_token', data.token);
        showToast(`Welcome, ${data.user.full_name}!`, 'success');
        routeByRole();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// Handles new student registration
document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const full_name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;

    try {
        const data = await apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ full_name, email, password })
        });
        state.token = data.token;
        state.user = data.user;
        localStorage.setItem('learnlens_token', data.token);
        showToast('Student account created!', 'success');
        routeByRole();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// Logout button
document.getElementById('logoutBtn').addEventListener('click', () => {
    clearCountdowns();
    state.token = null;
    state.user = null;
    localStorage.removeItem('learnlens_token');
    routeByRole();
    showToast('Signed out.', 'info');
});

// Restores session on page refresh if token exists in localStorage
async function restoreSession() {
    if (!state.token) {
        routeByRole();
        return;
    }
    try {
        const data = await apiFetch('/api/auth/me');
        state.user = data.user;
    } catch {
        state.token = null;
        state.user = null;
        localStorage.removeItem('learnlens_token');
    }
    routeByRole();
}

// Routes UI to Login Page, Student Dashboard, or Instructor Dashboard based on server role
function routeByRole() {
    const authSec = document.getElementById('authSection');
    const studentSec = document.getElementById('studentSection');
    const instSec = document.getElementById('instructorSection');
    const userControls = document.getElementById('userControls');

    authSec.classList.add('hidden');
    studentSec.classList.add('hidden');
    instSec.classList.add('hidden');

    if (!state.user) {
        userControls.classList.add('hidden');
        authSec.classList.remove('hidden');
        return;
    }

    userControls.classList.remove('hidden');
    document.getElementById('navUserName').textContent = state.user.full_name;
    document.getElementById('navUserRole').textContent = state.user.role === 'instructor' ? 'Instructor / Admin' : 'Student';

    if (state.user.role === 'instructor') {
        instSec.classList.remove('hidden');
        loadInstructorDashboard();
    } else {
        studentSec.classList.remove('hidden');
        loadStudentDashboard();
    }
}

// ============================================================================
// 4. STUDENT DASHBOARD LOGIC (Subjects -> Quizzes -> Countdown / Runner / Gap Map / Inbox)
// ============================================================================
async function loadStudentDashboard() {
    showStudentView('subjects');
    await Promise.all([loadStudentSubjects(), loadStudentMessages()]);
}

function showStudentView(viewName) {
    clearCountdowns();
    const views = [
        'studentSubjectsView',
        'studentSubjectQuizzesView',
        'quizRunnerView',
        'attemptResultView',
        'studentMessagesView'
    ];
    views.forEach(id => document.getElementById(id).classList.add('hidden'));

    document.getElementById('studentTabSubjects').classList.toggle('active', viewName !== 'messages');
    document.getElementById('studentTabMessages').classList.toggle('active', viewName === 'messages');

    if (viewName === 'subjects') document.getElementById('studentSubjectsView').classList.remove('hidden');
    if (viewName === 'subjectQuizzes') document.getElementById('studentSubjectQuizzesView').classList.remove('hidden');
    if (viewName === 'runner') document.getElementById('quizRunnerView').classList.remove('hidden');
    if (viewName === 'result') document.getElementById('attemptResultView').classList.remove('hidden');
    if (viewName === 'messages') document.getElementById('studentMessagesView').classList.remove('hidden');
}

document.getElementById('studentTabSubjects').addEventListener('click', () => {
    showStudentView('subjects');
    loadStudentSubjects();
});

document.getElementById('studentTabMessages').addEventListener('click', () => {
    showStudentView('messages');
    loadStudentMessages();
});

document.getElementById('backToSubjectsBtn').addEventListener('click', () => {
    showStudentView('subjects');
});

document.getElementById('cancelQuizBtn').addEventListener('click', () => {
    if (state.selectedTopic) openSubjectQuizzes(state.selectedTopic);
    else showStudentView('subjects');
});

document.getElementById('backFromResultBtn').addEventListener('click', () => {
    if (state.user.role === 'instructor') {
        routeByRole();
    } else if (state.selectedTopic) {
        openSubjectQuizzes(state.selectedTopic);
    } else {
        showStudentView('subjects');
    }
});

// Loads all Subjects / Topics as clickable cards
async function loadStudentSubjects() {
    const grid = document.getElementById('studentSubjectsGrid');
    try {
        state.topics = await apiFetch('/api/topics');
        grid.replaceChildren();

        if (state.topics.length === 0) {
            grid.innerHTML = '<p class="muted">No subjects available yet.</p>';
            return;
        }

        state.topics.forEach(topic => {
            const card = document.createElement('div');
            card.className = 'subject-card';
            card.innerHTML = `
                <div>
                    <span class="subject-tag">${topic.quiz_count} Quiz(zes)</span>
                    <h3 style="margin: 10px 0 6px;">${escapeHtml(topic.topic_name)}</h3>
                    <p class="muted">${escapeHtml(topic.description || 'Explore quizzes and study resources for this subject.')}</p>
                </div>
                <div>
                    <button class="btn btn-soft btn-sm" type="button">Open Subject &rarr;</button>
                </div>
            `;
            card.addEventListener('click', () => openSubjectQuizzes(topic));
            grid.appendChild(card);
        });
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Opens quizzes belonging to the chosen Subject, showing score OR live countdown timer
async function openSubjectQuizzes(topic) {
    state.selectedTopic = topic;
    showStudentView('subjectQuizzes');
    document.getElementById('selectedSubjectTitle').textContent = topic.topic_name;
    document.getElementById('selectedSubjectDesc').textContent = topic.description || '';

    const list = document.getElementById('subjectQuizzesList');
    list.innerHTML = '<p class="muted">Loading quizzes...</p>';

    try {
        const [quizzes, rules] = await Promise.all([
            apiFetch(`/api/quizzes?topicId=${topic.topic_id}`),
            apiFetch('/api/grading-settings')
        ]);
        state.gradingRules = rules;
        list.replaceChildren();

        if (quizzes.length === 0) {
            list.innerHTML = '<div class="panel"><p class="muted">No quizzes assigned to this subject yet.</p></div>';
            return;
        }

        const now = Date.now();
        quizzes.forEach(qz => {
            const card = document.createElement('div');
            card.className = 'quiz-card';

            const schedMs = qz.scheduled_at ? new Date(qz.scheduled_at).getTime() : null;
            const deadlineMs = qz.deadline_at ? new Date(qz.deadline_at).getTime() : null;
            const isUpcoming = schedMs && schedMs > now;
            const isExpired = deadlineMs && deadlineMs < now;
            const allowRetake = qz.allow_retake !== false;
            const attempt = qz.my_attempt;

            let rightHtml = '';
            if (attempt) {
                const pct = Number(attempt.score_percent);
                const poorMax = Number(qz.poor_max ?? rules.poor_max);
                const reviewMax = Number(qz.review_max ?? rules.review_max);
                const level = pct < poorMax ? 'poor' : (pct <= reviewMax ? 'review' : 'good');

                const retakeHtml = (allowRetake && !isExpired)
                    ? `<button class="btn btn-outline btn-sm start-quiz-btn" data-quiz="${qz.quiz_id}" type="button">Retake</button>`
                    : `<span class="muted" style="font-size:12px; align-self:center;">${isExpired ? 'Deadline Passed' : 'No Retake Allowed'}</span>`;

                rightHtml = `
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:8px;">
                        <span class="status-pill ${level}">
                            Score: ${pct}% (${attempt.correct_count}/${attempt.total_questions}) &bull; ${escapeHtml(attempt.grade_label)}
                        </span>
                        <div style="display:flex; gap:8px;">
                            <button class="btn btn-primary btn-sm view-result-btn" data-attempt="${attempt.attempt_id}" type="button">
                                View Evaluation &amp; Revision Links
                            </button>
                            ${retakeHtml}
                        </div>
                    </div>
                `;
            } else if (isUpcoming) {
                const schedDateStr = new Date(schedMs).toLocaleString();
                rightHtml = `
                    <div class="countdown-box">
                        <div class="cd-label">Exam Starts In</div>
                        <div class="cd-timer" data-target="${schedMs}">--</div>
                        <div class="muted" style="font-size:11px; margin-top:4px;">${escapeHtml(schedDateStr)}</div>
                    </div>
                `;
            } else if (isExpired) {
                rightHtml = `
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:6px;">
                        <span class="status-pill poor">Deadline Passed &bull; Closed</span>
                    </div>
                `;
            } else {
                rightHtml = `
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:8px;">
                        <span class="status-pill good">Available Now</span>
                        <button class="btn btn-primary start-quiz-btn" data-quiz="${qz.quiz_id}" type="button">
                            Start Quiz (${qz.question_count} Qs)
                        </button>
                    </div>
                `;
            }

            const deadlineMeta = deadlineMs
                ? `<span>Deadline: <strong>${escapeHtml(new Date(deadlineMs).toLocaleString())}</strong></span>`
                : '';

            card.innerHTML = `
                <div style="flex:1; min-width:240px;">
                    <h4>${escapeHtml(qz.title)}</h4>
                    <p class="muted">${escapeHtml(qz.description || '')}</p>
                    <div class="quiz-meta">
                        <span>Questions: <strong>${qz.question_count}</strong></span>
                        <span>Duration: <strong>${qz.duration_minutes || 15} mins</strong></span>
                        <span>Retake: <strong>${allowRetake ? 'Allowed' : 'Single Attempt'}</strong></span>
                        ${deadlineMeta}
                    </div>
                </div>
                ${rightHtml}
            `;

            list.appendChild(card);
        });

        // Attach event listeners to Start / View Result buttons
        list.querySelectorAll('.start-quiz-btn').forEach(btn => {
            btn.addEventListener('click', () => startQuizRunner(Number(btn.dataset.quiz)));
        });
        list.querySelectorAll('.view-result-btn').forEach(btn => {
            btn.addEventListener('click', () => openAttemptResult(Number(btn.dataset.attempt)));
        });

        // Start live 1-second countdown timers for any upcoming quizzes
        const timers = list.querySelectorAll('.cd-timer[data-target]');
        if (timers.length > 0) {
            const updateAllTimers = () => {
                const current = Date.now();
                timers.forEach(el => {
                    const diff = Number(el.dataset.target) - current;
                    el.textContent = formatCountdown(diff);
                    if (diff <= 0) {
                        openSubjectQuizzes(topic); // Refresh automatically when countdown hits zero
                    }
                });
            };
            updateAllTimers();
            state.countdownIntervals.push(setInterval(updateAllTimers, 1000));
        }
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Loads a quiz's questions and displays the interactive Quiz Runner
async function startQuizRunner(quizId) {
    try {
        const quiz = await apiFetch(`/api/quizzes/${quizId}`);
        state.activeQuiz = quiz;
        showStudentView('runner');

        document.getElementById('activeQuizTitle').textContent = quiz.title;
        document.getElementById('activeQuizMeta').textContent = `${quiz.questions.length} Questions • Duration: ${quiz.duration_minutes || 15} mins`;

        const container = document.getElementById('quizQuestionsContainer');
        container.replaceChildren();

        if (quiz.questions.length === 0) {
            container.innerHTML = '<div class="panel"><p class="muted">This quiz has no questions yet.</p></div>';
            return;
        }

        quiz.questions.forEach((q, idx) => {
            const card = document.createElement('div');
            card.className = 'question-card';
            const qType = q.question_type || 'mcq';
            const typeBadgeMap = { mcq: 'MCQ', true_false: 'True / False', essay: 'Essay', matching: 'Matching' };

            let answerInputHtml = '';
            if (qType === 'mcq' || qType === 'true_false') {
                answerInputHtml = `<div class="options-list">` + q.options.map(opt => `
                    <label class="option-label">
                        <input type="radio" name="question_${q.question_id}" value="${opt.option_id}" required>
                        <span>${escapeHtml(opt.option_text)}</span>
                    </label>
                `).join('') + `</div>`;
            } else if (qType === 'essay') {
                answerInputHtml = `
                    <textarea class="essay-textarea" name="essay_${q.question_id}" rows="3" placeholder="Write your answer here..." required></textarea>
                `;
            } else if (qType === 'matching') {
                const leftItems = q.metadata?.left_items || [];
                const rightItems = q.metadata?.right_items || [];
                const rightOptions = `<option value="">-- Select match --</option>` +
                    rightItems.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');

                answerInputHtml = `<div class="qb-type-fields">` + leftItems.map((leftText, pairIdx) => `
                    <div class="matching-row" style="grid-template-columns: 1fr 1.2fr;">
                        <div class="option-label" style="margin:0; cursor:default;"><strong>${escapeHtml(leftText)}</strong></div>
                        <select class="select-input match-select" data-qid="${q.question_id}" data-left="${escapeHtml(leftText)}" required>
                            ${rightOptions}
                        </select>
                    </div>
                `).join('') + `</div>`;
            }

            card.innerHTML = `
                <div class="question-head">
                    <strong>Q${idx + 1}. ${escapeHtml(q.question_text)}</strong>
                    <div style="display:flex; gap:6px;">
                        <span class="subject-tag">${escapeHtml(typeBadgeMap[qType] || qType)}</span>
                        <span class="subject-tag">${escapeHtml(q.topic_name)}</span>
                    </div>
                </div>
                ${answerInputHtml}
            `;
            container.appendChild(card);
        });
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Submits student answers across all 4 question types and opens Learning Gap Map
document.getElementById('quizRunnerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeQuiz) return;

    const answers = [];
    state.activeQuiz.questions.forEach(q => {
        const qType = q.question_type || 'mcq';
        if (qType === 'mcq' || qType === 'true_false') {
            const selected = document.querySelector(`input[name="question_${q.question_id}"]:checked`);
            if (selected) {
                answers.push({ question_id: q.question_id, option_id: Number(selected.value) });
            }
        } else if (qType === 'essay') {
            const txt = document.querySelector(`textarea[name="essay_${q.question_id}"]`)?.value || '';
            answers.push({ question_id: q.question_id, text_answer: txt });
        } else if (qType === 'matching') {
            const selects = document.querySelectorAll(`.match-select[data-qid="${q.question_id}"]`);
            const matching_answer = Array.from(selects).map(sel => ({
                left: sel.dataset.left,
                right: sel.value
            }));
            answers.push({ question_id: q.question_id, matching_answer });
        }
    });

    try {
        const res = await apiFetch(`/api/quizzes/${state.activeQuiz.quiz_id}/submit`, {
            method: 'POST',
            body: JSON.stringify({ answers })
        });
        showToast('Quiz submitted and graded!', 'success');
        openAttemptResult(res.attempt_id);
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// Fetches and renders detailed Attempt Result, Learning Gap Map, & Targeted Revision Links
async function openAttemptResult(attemptId) {
    try {
        const data = await apiFetch(`/api/attempts/${attemptId}/result`);
        // Make sure studentSection is visible if opened from Instructor view
        if (state.user.role === 'instructor') {
            document.getElementById('instructorSection').classList.add('hidden');
            document.getElementById('studentSection').classList.remove('hidden');
        }
        showStudentView('result');

        const content = document.getElementById('attemptResultContent');
        const gapHtml = data.learning_gap_map.map(item => {
            const linksHtml = item.revision_links.length > 0
                ? `<div class="revision-box">
                        <h5>Recommended Revision Sources (${escapeHtml(item.level.toUpperCase())} level):</h5>
                        ${item.revision_links.map(l => `
                            <a class="revision-link-item" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">
                                &#128218; ${escapeHtml(l.title)} &nearr;
                            </a>
                        `).join('')}
                   </div>`
                : '';

            return `
                <div class="gap-item">
                    <div class="gap-item-top">
                        <div>
                            <strong>${escapeHtml(item.topic_name)}</strong>
                            <span class="muted" style="margin-left:8px;">(${item.correct_answers} / ${item.total_answered} correct)</span>
                        </div>
                        <span class="status-pill ${item.level}">${item.percentage}% &bull; ${escapeHtml(item.status_label)}</span>
                    </div>
                    <div class="progress-track">
                        <div class="progress-fill ${item.level}" style="width: ${item.percentage}%;"></div>
                    </div>
                    ${linksHtml}
                </div>
            `;
        }).join('');

        const isInst = state.user && state.user.role === 'instructor';
        const reviewHtml = data.question_review.map((qr, i) => {
            const qType = qr.question_type || 'mcq';
            let detailHtml = '';

            if (qType === 'essay') {
                detailHtml = `
                    <div class="muted" style="margin-top:4px;">
                        Student Answer: <strong>${escapeHtml(qr.text_answer || 'No answer')}</strong>
                        ${qr.metadata?.model_answer ? `<br>Expected Keywords / Model Answer: <em>${escapeHtml(qr.metadata.model_answer)}</em>` : ''}
                        <br>Status: ${qr.is_correct ? '&#9989; Marked Correct' : '&#10060; Marked Incorrect'}
                    </div>
                    ${isInst && qr.response_id ? `
                        <div style="display:flex; gap:8px; margin-top:8px;">
                            <button class="btn btn-soft btn-sm grade-resp-btn" data-rid="${qr.response_id}" data-correct="true" type="button">Mark Correct</button>
                            <button class="btn btn-danger btn-sm grade-resp-btn" data-rid="${qr.response_id}" data-correct="false" type="button">Mark Incorrect</button>
                        </div>
                    ` : ''}
                `;
            } else if (qType === 'matching') {
                const expectedPairs = Array.isArray(qr.metadata?.pairs) ? qr.metadata.pairs : [];
                const studentPairs = Array.isArray(qr.matching_answer) ? qr.matching_answer : [];
                const pairsText = expectedPairs.map(ep => {
                    const sp = studentPairs.find(p => p.left === ep.left);
                    const ok = sp && sp.right === ep.right;
                    return `${escapeHtml(ep.left)} &rarr; ${escapeHtml(sp?.right || '-')} ${ok ? '&#9989;' : `(Correct: ${escapeHtml(ep.right)}) &#10060;`}`;
                }).join('<br>');
                detailHtml = `<div class="muted" style="margin-top:4px;">${pairsText}</div>`;
            } else {
                detailHtml = `
                    <div class="muted" style="margin-top:4px;">
                        Your answer: <strong>${escapeHtml(qr.chosen_option || 'None')}</strong>
                        ${qr.is_correct ? '&#9989; Correct' : `&#10060; Correct answer: <strong>${escapeHtml(qr.correct_option)}</strong>`}
                    </div>
                `;
            }

            return `
                <div class="message-item" style="border-left: 4px solid ${qr.is_correct ? 'var(--success)' : 'var(--danger)'};">
                    <div><strong>Q${i + 1} (${escapeHtml(qr.topic_name)} &bull; ${escapeHtml(qType.toUpperCase())}):</strong> ${escapeHtml(qr.question_text)}</div>
                    ${detailHtml}
                </div>
            `;
        }).join('');

        content.innerHTML = `
            <div class="result-banner">
                <div>
                    <h2 style="margin:0 0 6px;">${escapeHtml(data.quiz_title)}</h2>
                    <p class="muted">Student: <strong>${escapeHtml(data.student_name)}</strong> &bull; ${data.correct_count} / ${data.total_questions} Correct</p>
                    <div style="margin-top:10px;">
                        <span class="status-pill ${data.level}">${escapeHtml(data.grade_label)}</span>
                    </div>
                </div>
                <div class="score-circle ${data.level}">${data.score_percent}%</div>
            </div>

            <div class="panel">
                <h3>Learning Gap Map &amp; Targeted Revision Sources</h3>
                <div class="gap-list">${gapHtml}</div>
            </div>

            <div class="panel">
                <h3>Question-by-Question Review</h3>
                <div class="messages-list">${reviewHtml}</div>
            </div>
        `;

        // Wire Instructor manual essay grading buttons
        content.querySelectorAll('.grade-resp-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                await apiFetch(`/api/responses/${btn.dataset.rid}/grade`, {
                    method: 'PATCH',
                    body: JSON.stringify({ is_correct: btn.dataset.correct === 'true' })
                });
                showToast('Grade updated!', 'success');
                openAttemptResult(attemptId);
            });
        });
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// Loads Student Inbox Messages from the Instructor
async function loadStudentMessages() {
    try {
        const msgs = await apiFetch('/api/messages');
        const unreadCount = msgs.filter(m => !m.is_read).length;
        const badge = document.getElementById('unreadBadge');
        badge.textContent = unreadCount;
        badge.classList.toggle('hidden', unreadCount === 0);

        const list = document.getElementById('studentMessagesList');
        list.replaceChildren();
        if (msgs.length === 0) {
            list.innerHTML = '<p class="muted">No messages from your instructor yet.</p>';
            return;
        }

        msgs.forEach(m => {
            const div = document.createElement('div');
            div.className = `message-item ${m.is_read ? '' : 'unread'}`;
            div.innerHTML = `
                <div style="display:flex; justify-content:space-between; gap:10px; align-items:center;">
                    <strong>${escapeHtml(m.subject)}</strong>
                    <span class="muted" style="font-size:12px;">${new Date(m.created_at).toLocaleString()}</span>
                </div>
                <p style="margin:8px 0;">${escapeHtml(m.body)}</p>
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span class="muted" style="font-size:12px;">From: ${escapeHtml(m.sender_name)}</span>
                    ${m.is_read ? '' : `<button class="btn btn-soft btn-sm mark-read-btn" data-id="${m.message_id}" type="button">Mark as Read</button>`}
                </div>
            `;
            list.appendChild(div);
        });

        list.querySelectorAll('.mark-read-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                await apiFetch(`/api/messages/${btn.dataset.id}/read`, { method: 'PATCH' });
                loadStudentMessages();
            });
        });
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// ============================================================================
// 5. INSTRUCTOR (ADMIN) DASHBOARD LOGIC
// ============================================================================
document.querySelectorAll('[data-inst-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('[data-inst-tab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        document.querySelectorAll('.inst-tab-pane').forEach(p => p.classList.add('hidden'));
        document.getElementById(`instTab-${btn.dataset.instTab}`).classList.remove('hidden');
    });
});

async function loadInstructorDashboard() {
    try {
        const [topics, quizzes, attempts, students, rules, links, messages] = await Promise.all([
            apiFetch('/api/topics'),
            apiFetch('/api/quizzes'),
            apiFetch('/api/instructor/attempts'),
            apiFetch('/api/instructor/students'),
            apiFetch('/api/grading-settings'),
            apiFetch('/api/revision-links'),
            apiFetch('/api/messages')
        ]);

        state.topics = topics;
        state.quizzes = quizzes;
        state.gradingRules = rules;

        renderInstructorStats(students, quizzes, attempts);
        populateTopicAndQuizSelects(topics, quizzes);
        await loadInstructorAnalytics('all');
        renderInstructorAttemptsTable(attempts, rules);
        renderGradingSettingsForm(rules);
        renderRevisionLinksList(links);
        renderSentMessages(messages);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function renderInstructorStats(students, quizzes, attempts) {
    const avgScore = attempts.length > 0
        ? (attempts.reduce((sum, a) => sum + Number(a.score_percent), 0) / attempts.length).toFixed(1)
        : 0;

    document.getElementById('instructorStatsGrid').innerHTML = `
        <div class="stat-card"><div class="stat-label">Registered Students</div><div class="stat-value">${students.length}</div></div>
        <div class="stat-card"><div class="stat-label">Published Quizzes</div><div class="stat-value">${quizzes.length}</div></div>
        <div class="stat-card"><div class="stat-label">Total Quiz Attempts</div><div class="stat-value">${attempts.length}</div></div>
        <div class="stat-card"><div class="stat-label">Average Student Score</div><div class="stat-value">${avgScore}%</div></div>
    `;
}

function populateTopicAndQuizSelects(topics, quizzes) {
    const topicOptions = topics.map(t => `<option value="${t.topic_id}">${escapeHtml(t.topic_name)}</option>`).join('');
    document.getElementById('quizTopicSelect').innerHTML = topicOptions;
    document.getElementById('linkTopicSelect').innerHTML = topicOptions;
    document.getElementById('qbTopic').innerHTML = topicOptions;

    const quizSelect = document.getElementById('analyticsQuizSelect');
    quizSelect.innerHTML = `<option value="all">All Quizzes Combined</option>` +
        quizzes.map(q => `<option value="${q.quiz_id}">${escapeHtml(q.title)}</option>`).join('');
}

document.getElementById('analyticsQuizSelect').addEventListener('change', (e) => {
    loadInstructorAnalytics(e.target.value);
});

async function loadInstructorAnalytics(quizId) {
    const container = document.getElementById('instructorAnalyticsList');
    try {
        const rows = await apiFetch(`/api/analytics/${quizId}/topics`);
        container.innerHTML = rows.map(r => `
            <div class="gap-item">
                <div class="gap-item-top">
                    <div>
                        <strong>${escapeHtml(r.topic_name)}</strong>
                        <span class="muted" style="margin-left:8px;">(${r.correct_answers} / ${r.total_answers} correct responses)</span>
                    </div>
                    <span class="status-pill ${r.level === 'none' ? 'upcoming' : r.level}">${r.percentage}% &bull; ${escapeHtml(r.status_label)}</span>
                </div>
                <div class="progress-track">
                    <div class="progress-fill ${r.level === 'none' ? 'review' : r.level}" style="width: ${r.percentage}%;"></div>
                </div>
            </div>
        `).join('');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function renderInstructorAttemptsTable(attempts, rules) {
    const tbody = document.getElementById('instructorAttemptsBody');
    if (attempts.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="muted">No student attempts yet.</td></tr>';
        return;
    }

    tbody.innerHTML = attempts.map(a => {
        const pct = Number(a.score_percent);
        const level = pct < rules.poor_max ? 'poor' : (pct <= rules.review_max ? 'review' : 'good');
        return `
            <tr>
                <td><strong>${escapeHtml(a.student_name)}</strong><br><span class="muted" style="font-size:12px;">${escapeHtml(a.student_email || '')}</span></td>
                <td>${escapeHtml(a.quiz_title)}</td>
                <td><strong>${pct}%</strong> (${a.correct_count}/${a.total_questions})</td>
                <td><span class="status-pill ${level}">${escapeHtml(a.grade_label)}</span></td>
                <td>${new Date(a.submitted_at).toLocaleString()}</td>
                <td>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button class="btn btn-soft btn-sm inst-view-btn" data-attempt="${a.attempt_id}" type="button">Details</button>
                        ${a.user_id ? `<button class="btn btn-primary btn-sm inst-msg-btn" data-uid="${a.user_id}" data-name="${escapeHtml(a.student_name)}" data-attempt="${a.attempt_id}" type="button">Message</button>` : ''}
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('.inst-view-btn').forEach(btn => {
        btn.addEventListener('click', () => openAttemptResult(Number(btn.dataset.attempt)));
    });
    tbody.querySelectorAll('.inst-msg-btn').forEach(btn => {
        btn.addEventListener('click', () => openMessageModal(btn.dataset.uid, btn.dataset.name, btn.dataset.attempt));
    });
}

// ============================================================================
// 6. 2-STEP INTERACTIVE QUIZ BUILDER
//    Step 1: Enter Quiz Title & Settings -> Opens Step 2 Questions Page
//    Step 2: Starts with empty slot #1 in the list; saving creates #2, #3...
//            Clicking any number in the list re-opens that question for editing.
// ============================================================================
document.getElementById('createTopicForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await apiFetch('/api/topics', {
            method: 'POST',
            body: JSON.stringify({
                topic_name: document.getElementById('newTopicName').value.trim(),
                description: document.getElementById('newTopicDesc').value.trim()
            })
        });
        e.target.reset();
        showToast('Subject added successfully!', 'success');
        loadInstructorDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

function createEmptySlot() {
    const defaultTopicId = Number(state.builderDraftQuiz?.topic_id || state.topics[0]?.topic_id || 1);
    return {
        saved: false,
        question_type: 'mcq',
        topic_id: defaultTopicId,
        question_text: '',
        options: [
            { option_text: '', is_correct: true },
            { option_text: '', is_correct: false },
            { option_text: '', is_correct: false },
            { option_text: '', is_correct: false }
        ],
        model_answer: '',
        pairs: [
            { left: '', right: '' },
            { left: '', right: '' },
            { left: '', right: '' }
        ]
    };
}

// Toggles visible fields in the active editor based on question type (mcq / true_false / essay / matching)
function toggleQbTypeFields() {
    const qType = document.getElementById('qbType').value;
    document.getElementById('qbMcqFields').classList.toggle('hidden', qType !== 'mcq');
    document.getElementById('qbTfFields').classList.toggle('hidden', qType !== 'true_false');
    document.getElementById('qbEssayFields').classList.toggle('hidden', qType !== 'essay');
    document.getElementById('qbMatchingFields').classList.toggle('hidden', qType !== 'matching');
}

document.getElementById('qbType').addEventListener('change', toggleQbTypeFields);

// Adds a Left <-> Right pair row inside the Matching editor
function addMatchingPairRow(leftVal = '', rightVal = '') {
    const list = document.getElementById('qbMatchingPairsList');
    const row = document.createElement('div');
    row.className = 'matching-row';
    row.innerHTML = `
        <input class="qb-match-left" type="text" placeholder="Left item (e.g. Docker)" value="${escapeHtml(leftVal)}">
        <input class="qb-match-right" type="text" placeholder="Right match (e.g. Containers)" value="${escapeHtml(rightVal)}">
        <button type="button" class="btn btn-danger btn-sm del-pair-btn">&times;</button>
    `;
    row.querySelector('.del-pair-btn').addEventListener('click', () => {
        if (list.children.length > 2) row.remove();
        else showToast('Matching needs at least 2 pairs.', 'error');
    });
    list.appendChild(row);
}

document.getElementById('addMatchingPairBtn').addEventListener('click', () => addMatchingPairRow());

// Renders the numbered Questions List (#1, #2, #3...)
function renderQbList() {
    const savedCount = state.builderSlots.filter(s => s.saved).length;
    document.getElementById('qbSavedBadge').textContent = `${savedCount} Saved`;

    const list = document.getElementById('qbQuestionsList');
    list.replaceChildren();
    const typeNames = { mcq: 'MCQ', true_false: 'True/False', essay: 'Essay', matching: 'Matching' };

    state.builderSlots.forEach((slot, idx) => {
        const item = document.createElement('div');
        item.className = `qb-list-item ${state.activeSlotIndex === idx ? 'active' : ''}`;

        const labelHtml = slot.saved
            ? `<div style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                   <strong>${idx + 1}.</strong>
                   <span class="subject-tag" style="margin:0 4px;">${typeNames[slot.question_type] || 'MCQ'}</span>
                   <span class="muted">${escapeHtml(slot.question_text)}</span>
               </div>`
            : `<div style="flex:1;">
                   <strong>${idx + 1}.</strong>
                   <span class="muted"><em>(New Question)</em></span>
               </div>`;

        const canDelete = slot.saved && state.builderSlots.length > 1;
        item.innerHTML = `
            ${labelHtml}
            ${canDelete ? '<button type="button" class="btn btn-danger btn-sm qb-del-btn">&times;</button>' : ''}
        `;

        // Clicking any slot in the list opens that question in the editor
        item.addEventListener('click', (e) => {
            if (e.target.classList.contains('qb-del-btn')) return;
            loadSlotIntoEditor(idx);
        });

        const delBtn = item.querySelector('.qb-del-btn');
        if (delBtn) {
            delBtn.addEventListener('click', () => {
                state.builderSlots.splice(idx, 1);
                if (state.builderSlots.length === 0) {
                    state.builderSlots = [createEmptySlot()];
                    state.activeSlotIndex = 0;
                } else if (state.activeSlotIndex >= state.builderSlots.length) {
                    state.activeSlotIndex = state.builderSlots.length - 1;
                }
                loadSlotIntoEditor(state.activeSlotIndex);
            });
        }

        list.appendChild(item);
    });
}

// Loads a specific slot (#1, #2, etc.) into the editor panel
function loadSlotIntoEditor(idx) {
    state.activeSlotIndex = idx;
    const slot = state.builderSlots[idx] || createEmptySlot();

    document.getElementById('qbEditorTitle').textContent = `Question #${idx + 1}`;
    document.getElementById('qbModeBadge').textContent = slot.saved ? 'Saved (Editing)' : 'New / Empty';
    document.getElementById('saveQuestionBtn').textContent = slot.saved ? `Update Question #${idx + 1}` : `Save Question #${idx + 1}`;

    document.getElementById('qbType').value = slot.question_type || 'mcq';
    document.getElementById('qbTopic').value = String(slot.topic_id || state.builderDraftQuiz?.topic_id || state.topics[0]?.topic_id || '');
    document.getElementById('qbText').value = slot.question_text || '';
    toggleQbTypeFields();

    // Populate MCQ options
    const optInputs = document.querySelectorAll('.qb-mcq-opt');
    const radios = document.querySelectorAll('input[name="qbMcqCorrect"]');
    optInputs.forEach((inp, i) => {
        inp.value = slot.options?.[i]?.option_text || '';
        radios[i].checked = Boolean(slot.options?.[i]?.is_correct);
    });
    if (!Array.from(radios).some(r => r.checked) && radios[0]) radios[0].checked = true;

    // Populate True/False
    const tfCorrect = slot.options?.find(o => o.is_correct)?.option_text === 'False' ? 'False' : 'True';
    const tfRadio = document.querySelector(`input[name="qbTfCorrect"][value="${tfCorrect}"]`);
    if (tfRadio) tfRadio.checked = true;

    // Populate Essay model answer
    document.getElementById('qbModelAnswer').value = slot.model_answer || '';

    // Populate Matching pairs
    const matchList = document.getElementById('qbMatchingPairsList');
    matchList.replaceChildren();
    const pairs = Array.isArray(slot.pairs) && slot.pairs.length >= 2
        ? slot.pairs
        : [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }];
    pairs.forEach(p => addMatchingPairRow(p.left, p.right));

    renderQbList();
}

// Reads and validates the question currently inside the editor
function readQuestionFromEditor() {
    const question_type = document.getElementById('qbType').value;
    const topic_id = Number(document.getElementById('qbTopic').value);
    const question_text = document.getElementById('qbText').value.trim();

    if (!question_text) {
        throw new Error('Please write the question text first.');
    }

    if (question_type === 'mcq') {
        const optInputs = Array.from(document.querySelectorAll('.qb-mcq-opt'));
        const radios = Array.from(document.querySelectorAll('input[name="qbMcqCorrect"]'));
        const options = optInputs.map((inp, i) => ({
            option_text: inp.value.trim(),
            is_correct: radios[i].checked
        }));
        if (options.some(o => !o.option_text)) {
            throw new Error('Please fill in all 4 MCQ options.');
        }
        return { saved: true, question_type, topic_id, question_text, options };
    }

    if (question_type === 'true_false') {
        const correctVal = document.querySelector('input[name="qbTfCorrect"]:checked')?.value || 'True';
        return {
            saved: true,
            question_type,
            topic_id,
            question_text,
            options: [
                { option_text: 'True', is_correct: correctVal === 'True' },
                { option_text: 'False', is_correct: correctVal === 'False' }
            ]
        };
    }

    if (question_type === 'essay') {
        return {
            saved: true,
            question_type,
            topic_id,
            question_text,
            model_answer: document.getElementById('qbModelAnswer').value.trim()
        };
    }

    if (question_type === 'matching') {
        const rows = Array.from(document.querySelectorAll('#qbMatchingPairsList .matching-row'));
        const pairs = rows.map(r => ({
            left: r.querySelector('.qb-match-left').value.trim(),
            right: r.querySelector('.qb-match-right').value.trim()
        })).filter(p => p.left && p.right);

        if (pairs.length < 2) {
            throw new Error('Matching questions need at least 2 filled pairs.');
        }
        return { saved: true, question_type, topic_id, question_text, pairs };
    }
}

// STEP 1 Submit: Save Quiz Title/Info (including Deadline & Retake setting) and open Step 2 Questions Page
document.getElementById('quizInfoStepForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.getElementById('quizTitle').value.trim();
    if (!title) return;

    const rawSched = document.getElementById('quizScheduledAt').value;
    const rawDeadline = document.getElementById('quizDeadlineAt').value;
    // Convert browser local datetime-local strings to UTC ISO strings so server & browser stay in sync
    const scheduled_at = rawSched ? new Date(rawSched).toISOString() : null;
    const deadline_at = rawDeadline ? new Date(rawDeadline).toISOString() : null;
    if (scheduled_at && deadline_at && new Date(deadline_at) <= new Date(scheduled_at)) {
        showToast('Deadline must be after the start date/time.', 'error');
        return;
    }

    state.builderDraftQuiz = {
        title,
        description: document.getElementById('quizDesc').value.trim(),
        topic_id: Number(document.getElementById('quizTopicSelect').value),
        scheduled_at,
        deadline_at,
        allow_retake: document.getElementById('quizAllowRetake').value === 'true',
        duration_minutes: Number(document.getElementById('quizDuration').value) || 15
    };

    // Start with 1 empty slot if coming fresh
    if (state.builderSlots.length === 0) {
        state.builderSlots = [createEmptySlot()];
        state.activeSlotIndex = 0;
    }

    document.getElementById('qbPageQuizTitle').textContent = state.builderDraftQuiz.title;
    document.getElementById('quizInfoStepForm').classList.add('hidden');
    document.getElementById('quizQuestionsStepPage').classList.remove('hidden');
    loadSlotIntoEditor(state.activeSlotIndex);
});

// Return from Step 2 back to Step 1 (keeps already-built questions)
document.getElementById('backToQuizInfoBtn').addEventListener('click', () => {
    document.getElementById('quizQuestionsStepPage').classList.add('hidden');
    document.getElementById('quizInfoStepForm').classList.remove('hidden');
});

// Save current slot: saves #1 and creates/opens #2 (or updates #1 if editing an older question)
document.getElementById('saveQuestionBtn').addEventListener('click', () => {
    try {
        const idx = state.activeSlotIndex;
        const wasLastSlot = idx === state.builderSlots.length - 1;
        const qObj = readQuestionFromEditor();

        state.builderSlots[idx] = qObj;

        if (wasLastSlot) {
            // Automatically add the next numbered empty slot (#2, #3, ...) and open it
            state.builderSlots.push(createEmptySlot());
            showToast(`Question #${idx + 1} saved! Now writing Question #${idx + 2}.`, 'success');
            loadSlotIntoEditor(state.builderSlots.length - 1);
        } else {
            showToast(`Question #${idx + 1} updated!`, 'success');
            loadSlotIntoEditor(state.builderSlots.length - 1);
        }
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// Publish Quiz to PostgreSQL
document.getElementById('publishQuizBtn').addEventListener('click', async () => {
    try {
        if (!state.builderDraftQuiz) return;

        // If user typed a question in the active empty slot without clicking Save first, include it
        const currentSlot = state.builderSlots[state.activeSlotIndex];
        if (currentSlot && !currentSlot.saved && document.getElementById('qbText').value.trim()) {
            state.builderSlots[state.activeSlotIndex] = readQuestionFromEditor();
        }

        const questionsToPublish = state.builderSlots.filter(s => s.saved);
        if (questionsToPublish.length === 0) {
            throw new Error('Please save at least 1 question before publishing the quiz.');
        }

        await apiFetch('/api/quizzes', {
            method: 'POST',
            body: JSON.stringify({
                ...state.builderDraftQuiz,
                questions: questionsToPublish
            })
        });

        // Reset builder back to Step 1
        document.getElementById('quizInfoStepForm').reset();
        state.builderDraftQuiz = null;
        state.builderSlots = [];
        state.activeSlotIndex = 0;
        document.getElementById('quizQuestionsStepPage').classList.add('hidden');
        document.getElementById('quizInfoStepForm').classList.remove('hidden');

        showToast('Quiz published successfully!', 'success');
        loadInstructorDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// ============================================================================
// 7. GRADING THRESHOLDS, REVISION SOURCES & MESSAGING MODAL
// ============================================================================
function renderGradingSettingsForm(rules) {
    document.getElementById('rulePoorMax').value = rules.poor_max;
    document.getElementById('ruleReviewMax').value = rules.review_max;
    document.getElementById('rulePoorLabel').value = rules.poor_label;
    document.getElementById('ruleReviewLabel').value = rules.review_label;
    document.getElementById('ruleGoodLabel').value = rules.good_label;
}

document.getElementById('gradingSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await apiFetch('/api/grading-settings', {
            method: 'PUT',
            body: JSON.stringify({
                poor_max: Number(document.getElementById('rulePoorMax').value),
                review_max: Number(document.getElementById('ruleReviewMax').value),
                poor_label: document.getElementById('rulePoorLabel').value.trim(),
                review_label: document.getElementById('ruleReviewLabel').value.trim(),
                good_label: document.getElementById('ruleGoodLabel').value.trim()
            })
        });
        showToast('Grading thresholds updated!', 'success');
        loadInstructorDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

function renderRevisionLinksList(links) {
    const container = document.getElementById('revisionLinksList');
    container.replaceChildren();
    links.forEach(l => {
        const row = document.createElement('div');
        row.className = 'link-manage-row';
        row.innerHTML = `
            <div>
                <strong>${escapeHtml(l.title)}</strong>
                <div class="muted" style="font-size:12px;">
                    ${escapeHtml(l.topic_name)} &bull; Level: <strong>${escapeHtml(l.target_level)}</strong> &bull;
                    <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.url)}</a>
                </div>
            </div>
            <button class="btn btn-danger btn-sm del-link-btn" data-id="${l.link_id}" type="button">Delete</button>
        `;
        container.appendChild(row);
    });
    container.querySelectorAll('.del-link-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            await apiFetch(`/api/revision-links/${btn.dataset.id}`, { method: 'DELETE' });
            showToast('Revision link deleted.', 'info');
            loadInstructorDashboard();
        });
    });
}

document.getElementById('addRevisionLinkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await apiFetch('/api/revision-links', {
            method: 'POST',
            body: JSON.stringify({
                topic_id: Number(document.getElementById('linkTopicSelect').value),
                target_level: document.getElementById('linkTargetLevel').value,
                title: document.getElementById('linkTitle').value.trim(),
                url: document.getElementById('linkUrl').value.trim()
            })
        });
        e.target.reset();
        showToast('Revision link added!', 'success');
        loadInstructorDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// Send Message Modal Controls
function openMessageModal(userId, studentName, attemptId) {
    document.getElementById('msgRecipientId').value = userId;
    document.getElementById('msgAttemptId').value = attemptId || '';
    document.getElementById('msgRecipientName').textContent = studentName;
    document.getElementById('messageModal').classList.remove('hidden');
}

function closeMessageModal() {
    document.getElementById('messageModal').classList.add('hidden');
    document.getElementById('sendMessageForm').reset();
}

document.getElementById('closeModalBtn').addEventListener('click', closeMessageModal);
document.getElementById('cancelModalBtn').addEventListener('click', closeMessageModal);

document.getElementById('sendMessageForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await apiFetch('/api/messages', {
            method: 'POST',
            body: JSON.stringify({
                recipient_id: Number(document.getElementById('msgRecipientId').value),
                attempt_id: document.getElementById('msgAttemptId').value || null,
                subject: document.getElementById('msgSubject').value.trim(),
                body: document.getElementById('msgBody').value.trim()
            })
        });
        closeMessageModal();
        showToast('Message sent to student!', 'success');
        loadInstructorDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

function renderSentMessages(msgs) {
    const container = document.getElementById('instructorSentMessages');
    if (msgs.length === 0) {
        container.innerHTML = '<p class="muted">No messages sent yet.</p>';
        return;
    }
    container.innerHTML = msgs.map(m => `
        <div class="message-item">
            <div style="display:flex; justify-content:space-between;">
                <strong>To: ${escapeHtml(m.recipient_name)} &mdash; ${escapeHtml(m.subject)}</strong>
                <span class="muted" style="font-size:12px;">${new Date(m.created_at).toLocaleString()}</span>
            </div>
            <p style="margin:6px 0 0;">${escapeHtml(m.body)}</p>
        </div>
    `).join('');
}

// ============================================================================
// INITIALIZE APPLICATION ON PAGE LOAD
// ============================================================================
checkHealth();
setInterval(checkHealth, 30000); // Re-check DB health every 30 seconds
restoreSession();
