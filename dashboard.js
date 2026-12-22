/*
=========================================
EDEETOS DASHBOARD ENGINE (V7)
=========================================
1. FIREBASE IMPORTS, DECRYPTION & GLOBALS
2. DASHBOARD INIT, AUTH & ROLE BADGES
3. PERFORMANCE HUB (MCQs, BOOKS, FLASHCARDS + CHARTS)
4. MASTERY RANK, DAILY TARGET & RECENT EXAMS
5. NAVIGATION, TABS & UI TOGGLES
6. DYNAMIC MODALS (Tasks, Guests, Bans, Mentors)
7. PREMIUM MODAL, COURSE SELECTOR, PAYMENT & REDEEM
8. USER PROFILE MANAGEMENT
9. GROUP STUDY (Create & Join)
=========================================
*/

// === 1. FIREBASE IMPORTS, DECRYPTION & GLOBALS ===
import { auth, db, functions, courseNamesMap, mergedNamesMap } from './firebase-config.js';
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-functions.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { doc, getDoc, updateDoc, addDoc, collection, setDoc, serverTimestamp, query, where, onSnapshot, getDocs } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

let currentUserData = null;
let currentUserId = null;
let hasCheckedDowngrade = false;

const chartInstances = {};
let lastTelemetrySnapshot = null;
let lastFlashcardSnapshot = null;

const BOOK_KEYS = [
    "brs_patho", "brs_physio", "doubleAA", "firstaid_step1", "firstaid_step2",
    "im_medicine", "im_pathology", "im_pediatrics", "im_surgery",
    "pretest_surgery", "rafiullah", "RWR"
];

const CORE_FC_SYSTEMS = [
    // Organ Systems
    { id: 'Cardiovascular System', title: 'Cardio', coreFile: 'Cardiovascular System', ankiFile: 'Cardiovascular System Anki' },
    { id: 'Respiratory System', title: 'Resp', coreFile: 'Respiratory System', ankiFile: 'Respiratory System Anki' },
    { id: 'Gastrointestinal System', title: 'GI', coreFile: 'Gastrointestinal System', ankiFile: 'Gastrointestinal System Anki' },
    { id: 'hepatopancreaticobiliary System', title: 'HPB', coreFile: 'hepatopancreaticobiliary System', ankiFile: null },
    { id: 'Renal System', title: 'Renal', coreFile: 'Renal System', ankiFile: 'Renal System Anki' },
    { id: 'Endocrine System', title: 'Endo', coreFile: 'Endocrine System', ankiFile: 'Endocrine System Anki' },
    { id: 'Reproductive System', title: 'Repro', coreFile: null, ankiFile: 'Reproductive System Anki' },
    { id: 'Musculoskeletal System', title: 'MSK', coreFile: 'Musculoskeletal System', ankiFile: 'Musculoskeletal System Anki' },
    { id: 'Nervous System', title: 'Neuro', coreFile: 'Nervous System', ankiFile: 'Nervous System Anki' },
    { id: 'Hematological System', title: 'Heme', coreFile: 'Hematological System', ankiFile: 'Hematological System Anki' },
    { id: 'General Psychiatry', title: 'Psych', coreFile: null, ankiFile: 'General Psychiatry Anki' },

    // Basic Sciences & General Foundations
    { id: 'Gross Anatomy', title: 'Anatomy', coreFile: 'Gross Anatomy', ankiFile: null },
    { id: 'Biochemistry', title: 'Biochem', coreFile: 'Biochemistry', ankiFile: 'General Biochemistry Anki' },
    { id: 'General Embryology', title: 'Embryo', coreFile: 'General Embryology', ankiFile: null },
    { id: 'General Histology', title: 'Histo', coreFile: 'General Histology', ankiFile: null },
    { id: 'General Physiology', title: 'Physio', coreFile: 'General Physiology', ankiFile: null },
    { id: 'General Pathology', title: 'Patho', coreFile: 'General Pathology', ankiFile: 'General Pathology Anki' },
    { id: 'General Pharmacology', title: 'Pharma', coreFile: 'General Pharmacology', ankiFile: 'General Pharmacology Anki' },
    { id: 'General Microbiology', title: 'Micro', coreFile: 'General Microbiology', ankiFile: 'General Microbiology Anki' },
    { id: 'General Immunology', title: 'Immuno', coreFile: 'General Immunology', ankiFile: 'General Immunology Anki' },
    { id: 'General Oncology', title: 'Onco', coreFile: 'General Oncology', ankiFile: null },
    { id: 'Public Health Science', title: 'Pub Health', coreFile: 'Public Health Science', ankiFile: 'Public Health Sciences Anki' }
];

const TROPHY_TIERS = [
    { title: "Novice", req: 10, icon: "👶" },
    { title: "Bronze", req: 100, icon: "🥉" },
    { title: "Silver", req: 500, icon: "🥈" },
    { title: "Gold", req: 1000, icon: "🥇" },
    { title: "Diamond", req: 2000, icon: "💎" },
    { title: "Master", req: 5000, icon: "👑" }
];

const idbCache = {
    async init() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open("EdeetosCacheDB", 1);
            req.onupgradeneeded = (e) => e.target.result.createObjectStore("user_profiles");
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    },
    async set(uid, data) {
        try {
            const idb = await this.init();
            const tx = idb.transaction("user_profiles", "readwrite");
            tx.objectStore("user_profiles").put(data, uid);
        } catch (e) { console.warn("Cache write failed", e); }
    },
    async get(uid) {
        try {
            const idb = await this.init();
            return new Promise((resolve) => {
                const tx = idb.transaction("user_profiles", "readonly");
                const req = tx.objectStore("user_profiles").get(uid);
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            });
        } catch (e) { return null; }
    }
};

async function fetchDecrypted(path, options = {}) {
    const res = await fetch(path, options);
    if (!res.ok) return res;

    let text = await res.text();
    text = text.trim().replace(/^\uFEFF/, '');

    if (text.startsWith('{') || text.startsWith('[')) {
        return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    try {
        let keyB64 = sessionStorage.getItem('edeetos_master_key');
        if (!keyB64) {
            const keyDoc = await getDoc(doc(db, 'system_config', 'security'));
            if (keyDoc.exists()) {
                keyB64 = keyDoc.data().masterKey;
                if (keyB64) sessionStorage.setItem('edeetos_master_key', keyB64);
            }
        }

        if (keyB64) {
            const keyStr = atob(keyB64.trim());
            const keyBytes = new Uint8Array(keyStr.length);
            for (let i = 0; i < keyStr.length; i++) keyBytes[i] = keyStr.charCodeAt(i);

            const cipherStr = atob(text.replace(/\s+/g, ''));
            const cipherBytes = new Uint8Array(cipherStr.length);
            for (let i = 0; i < cipherStr.length; i++) cipherBytes[i] = cipherStr.charCodeAt(i);

            const nonce = cipherBytes.slice(0, 12);
            const data = cipherBytes.slice(12);

            const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
            const decryptedBuffer = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, cryptoKey, data);

            const jsonString = new TextDecoder('utf-8').decode(decryptedBuffer).trim().replace(/^\uFEFF/, '');
            return new Response(jsonString, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        const secureFetch = httpsCallable(functions, 'secureFetchAndDecrypt');
        const absoluteUrl = new URL(path, window.location.href).href;
        const result = await secureFetch({ path: absoluteUrl });

        let payload = result.data?.data || result.data;
        let jsonString = typeof payload === 'string' ? payload : JSON.stringify(payload);
        jsonString = jsonString.trim().replace(/^\uFEFF/, '');
        return new Response(jsonString, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
        console.error(`Decryption failed for ${path}:`, e);
        return new Response("[]", { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
}

// === 2. DASHBOARD INIT, AUTH & ROLE BADGES ===
onAuthStateChanged(auth, async (user) => {
    const freeWarning = document.getElementById('free-warning-text');
    const subStatus = document.getElementById('subscription-status');
    const userNameEl = document.getElementById('user-name');

    if (user) {
        currentUserId = user.uid;
        const userRef = doc(db, "users", user.uid);

        const cachedUser = await idbCache.get(user.uid);
        if (cachedUser && userNameEl.textContent === "Doctor") {
            let fName = (cachedUser.fullName || "User").replace(/^Dr\.?\s*/i, '');
            userNameEl.textContent = `Dr. ${fName}`;
        }

        try {
            const docSnap = await getDoc(userRef);
            if (docSnap.exists()) {
                currentUserData = docSnap.data();
                idbCache.set(user.uid, currentUserData);
                const userRoleUpper = (currentUserData.role || 'STUDENT').toUpperCase();

                // BAN CHECK
                if (currentUserData.isBanned || currentUserData.role === 'BANNED') {
                    const mainEl = document.querySelector('main.section-container');
                    if (mainEl) mainEl.innerHTML = '';
                    const navEl = document.querySelector('.dashboard-nav');
                    if (navEl) navEl.innerHTML = '';
                    renderLockoutScreen();
                    return;
                }

                // PROFILE COMPLETION LOCK
                if (currentUserData.profileCompleted === false) {
                    const setupModal = document.getElementById('profile-setup-modal');
                    if (setupModal) {
                        setupModal.classList.remove('view-hidden');
                        document.body.style.overflow = 'hidden';

                        const setupForm = document.getElementById('profile-setup-form');
                        setupForm.addEventListener('submit', async (e) => {
                            e.preventDefault();
                            const btn = document.getElementById('btn-submit-setup');
                            btn.textContent = "Saving...";
                            btn.disabled = true;

                            try {
                                await updateDoc(doc(db, "users", user.uid), {
                                    fullName: document.getElementById('setup-name').value.trim(),
                                    phone: document.getElementById('setup-phone').value.trim(),
                                    institution: document.getElementById('setup-uni').value.trim(),
                                    location: document.getElementById('setup-location').value.trim(),
                                    selectedCourse: document.getElementById('setup-course').value,
                                    examDate: document.getElementById('setup-exam-date').value,
                                    profileCompleted: true
                                });
                                window.location.reload();
                            } catch (error) {
                                console.error(error);
                                alert("Failed to save profile details.");
                                btn.textContent = "Enter Dashboard";
                                btn.disabled = false;
                            }
                        });
                    }
                    return;
                }

                // HEADER UI
                let cleanName = (currentUserData.fullName || "User").replace(/^Dr\.?\s*/i, '');
                userNameEl.textContent = `Dr. ${cleanName}`;

                if (currentUserData.examDate) {
                    const today = new Date(); today.setHours(0, 0, 0, 0);
                    const examD = new Date(currentUserData.examDate); examD.setHours(0, 0, 0, 0);
                    const diffDays = Math.ceil((examD - today) / (1000 * 60 * 60 * 24));

                    const countdownContainer = document.getElementById('exam-countdown-container');
                    const countdownText = document.getElementById('exam-countdown-text');

                    if (countdownContainer && countdownText) {
                        countdownContainer.classList.remove('view-hidden');
                        if (diffDays > 0) countdownText.textContent = `${diffDays} Days Left`;
                        else if (diffDays === 0) countdownText.textContent = "Exam Day Today!";
                        else {
                            countdownText.textContent = "Exam Date Passed";
                            document.getElementById('exam-countdown-badge').className = "countdown-badge-expired";
                        }
                    }
                }

                const userCourseCode = currentUserData.selectedCourse;
                const activeCourseEl = document.getElementById('active-course-name');
                if (activeCourseEl) {
                    activeCourseEl.textContent = userCourseCode ? (courseNamesMap[userCourseCode] || "Unknown Course") : "No Course Assigned";
                    if (!userCourseCode) activeCourseEl.classList.add('text-danger');
                }

                const dynamicCourseContainer = document.getElementById('dynamic-course-container');
                if (dynamicCourseContainer) {
                    dynamicCourseContainer.innerHTML = '';
                    if (userCourseCode) {
                        const label = document.createElement('label');
                        label.className = 'course-checkbox-label';
                        const input = document.createElement('input');
                        input.type = 'checkbox';
                        input.className = 'course-check';
                        input.value = userCourseCode;
                        input.checked = false;
                        label.appendChild(input);
                        label.appendChild(document.createTextNode(` ${courseNamesMap[userCourseCode] || "Unknown Course"}`));
                        dynamicCourseContainer.appendChild(label);
                    } else {
                        const div = document.createElement('div');
                        div.className = 'font-xs font-bold text-danger font-mono';
                        div.textContent = 'Please select a course in your Profile first.';
                        dynamicCourseContainer.appendChild(div);
                    }
                }

                // SUBSCRIPTION CHECK
                let hasActiveSubscription = false;
                if (currentUserData.isPremium && currentUserData.subscriptions) {
                    for (const expiry of Object.values(currentUserData.subscriptions)) {
                        if (expiry === 'lifetime' || new Date(expiry) > new Date()) {
                            hasActiveSubscription = true;
                            break;
                        }
                    }
                }

                if (!hasCheckedDowngrade && currentUserData.isPremium && !hasActiveSubscription) {
                    hasCheckedDowngrade = true;
                    currentUserData.isPremium = false;
                }

                // ROLE BADGES
                if (subStatus) subStatus.className = "status-badge";
                if (userRoleUpper === 'MANAGEMENT' || userRoleUpper === 'ADMIN') {
                    if (subStatus) { subStatus.textContent = "ADMIN"; subStatus.classList.add('badge-role-admin'); }
                    document.getElementById('btn-admin-panel')?.classList.remove('view-hidden');
                    if (freeWarning) freeWarning.classList.add('view-hidden');
                } else if (userRoleUpper === 'MENTOR') {
                    if (subStatus) { subStatus.textContent = "MENTOR"; subStatus.classList.add('badge-role-mentor'); }
                    if (freeWarning) freeWarning.classList.add('view-hidden');
                } else if (hasActiveSubscription) {
                    if (subStatus) { subStatus.textContent = "PREMIUM"; subStatus.classList.add('badge-role-student'); }
                    if (freeWarning) freeWarning.classList.add('view-hidden');
                } else {
                    if (subStatus) { subStatus.textContent = "FREE TIER"; subStatus.classList.add('badge-role-student'); }
                    if (freeWarning) {
                        freeWarning.classList.remove('view-hidden');
                        freeWarning.innerHTML = `<i class="fas fa-info-circle"></i> Free Tier Limit: 50 Questions / Subject`;
                    }
                }

                document.getElementById('btn-reports-panel')?.classList.remove('view-hidden');

                if (userRoleUpper === 'MENTOR' || userRoleUpper === 'MANAGEMENT' || userRoleUpper === 'ADMIN') {
                    const btnMentor = document.getElementById('btn-contact-mentor');
                    if (btnMentor) {
                        btnMentor.textContent = "Open Mentor Dashboard";
                        const cardH3 = document.getElementById('mentor-card-title');
                        const cardP = document.getElementById('mentor-card-desc');
                        if (cardH3) cardH3.textContent = "Mentor Hub";
                        if (cardP) cardP.textContent = "Manage incoming messages from students.";
                    }
                    setupMentorStatus();
                    setupMentorAlerts();
                }

                if (userRoleUpper === 'STUDENT' || hasActiveSubscription) checkAssignedExams();

// LOAD ALL PERFORMANCE DATA & CHARTS
                await Promise.all([
                    loadAllPerformanceData(user.uid, currentUserData.selectedCourse, userRoleUpper),
                    loadFlashcardAnalytics(user.uid)
                ]);
            }
        } catch (error) {
            console.error("Dashboard load failed:", error);
        }
    } else {
        if (localStorage.getItem('edeetos_guest_mode') === 'true') {
            userNameEl.textContent = "Guest User";
            const activeCourseEl = document.getElementById('active-course-name');
            if (activeCourseEl) activeCourseEl.textContent = "Demo Mode";
            if (subStatus) {
                subStatus.textContent = "GUEST MODE";
                subStatus.className = "status-badge badge-free";
            }
            if (freeWarning) {
                freeWarning.classList.remove('view-hidden');
                freeWarning.innerHTML = `<i class="fas fa-info-circle"></i> Guest Limit: 20 Questions / Subject`;
            }
            loadFlashcardAnalytics();
        } else {
            window.location.href = 'index.html';
        }
    }
});

// === 3. PERFORMANCE HUB (MCQs, BOOKS, FLASHCARDS + CHARTS) ===
function getThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
        text: styles.getPropertyValue('--text-primary').trim() || '#08090B',
        muted: styles.getPropertyValue('--text-secondary').trim() || '#52525B',
        grid: styles.getPropertyValue('--border-color').trim() || 'rgba(8, 9, 11, 0.12)',
        primary: styles.getPropertyValue('--primary-ui').trim() || '#08090B',
        accent: styles.getPropertyValue('--accent-color').trim() || '#FFC900',
        success: styles.getPropertyValue('--success').trim() || '#10B981',
        danger: styles.getPropertyValue('--danger').trim() || '#DC2626',
        warning: styles.getPropertyValue('--warning').trim() || '#D97706'
    };
}

function toggleChartEmpty(canvasId, emptyId, isEmpty) {
    const canvas = document.getElementById(canvasId);
    const emptyEl = document.getElementById(emptyId);
    if (canvas) canvas.style.display = isEmpty ? 'none' : 'block';
    if (emptyEl) emptyEl.classList.toggle('view-hidden', !isEmpty);
}

function destroyChart(key) {
    if (chartInstances[key]) {
        chartInstances[key].destroy();
        delete chartInstances[key];
    }
}

async function loadAllPerformanceData(uid, activeCourse, roleUpper) {
    if (!activeCourse) activeCourse = 'fcps_part1';

    const fetchShard = async (folder, docName) => {
        try {
            const snap = await getDoc(doc(db, "users", uid, folder, docName));
            return snap.exists() ? snap.data() : {};
        } catch (e) { return {}; }
    };

    try {
        const [
            cSol, cMis, cBkm, cSkp, cHis, cRev,
            bSol, bMis, bBkm, bSkp, bHis, bRev
        ] = await Promise.all([
            fetchShard(activeCourse, "solved"),
            fetchShard(activeCourse, "mistakes"),
            fetchShard(activeCourse, "bookmarks"),
            fetchShard(activeCourse, "skipped"),
            fetchShard(activeCourse, "history"),
            fetchShard(activeCourse, "revisions"),
            fetchShard("books", "solved"),
            fetchShard("books", "mistakes"),
            fetchShard("books", "bookmarks"),
            fetchShard("books", "skipped"),
            fetchShard("books", "history"),
            fetchShard("books", "revisions")
        ]);

        // --- COURSE MCQS STATS ---
        const cSolved = [...new Set((cSol.list || []).map(String))];
        const cMistakes = [...new Set([...(cMis.practice || []), ...(cMis.exam || [])].map(String))];
        const cHistMistakes = [...new Set((cMis.historical || []).map(String))];
        const cBookmarks = [...new Set((cBkm.list || []).map(String))];
        const cSkipped = [...new Set((cSkp.list || []).map(String))];
        const cHistory = Array.isArray(cHis.list) ? cHis.list : [];

        const cAttempts = [...new Set([...cSolved, ...cMistakes, ...cHistMistakes])];
        const cFirstTry = cAttempts.filter(id => !cHistMistakes.includes(id) && !cMistakes.includes(id));
        const cAccuracy = cAttempts.length > 0 ? Math.round((cFirstTry.length / cAttempts.length) * 100) : 0;

        document.getElementById('stat-solved').textContent = cSolved.length;
        document.getElementById('stat-accuracy').textContent = `${cAccuracy}%`;
        document.getElementById('stat-mistakes').textContent = cMistakes.length;
        document.getElementById('stat-bookmarks').textContent = cBookmarks.length;

        // --- BOOKS STATS ---
        const bSolved = [...new Set((bSol.list || []).map(String))];
        const bMistakes = [...new Set([...(bMis.practice || []), ...(bMis.exam || [])].map(String))];
        const bHistMistakes = [...new Set((bMis.historical || []).map(String))];
        const bSkipped = [...new Set((bSkp.list || []).map(String))];
        const bHistory = Array.isArray(bHis.list) ? bHis.list : [];

        const bAttempts = [...new Set([...bSolved, ...bMistakes, ...bHistMistakes])];
        const bFirstTry = bAttempts.filter(id => !bHistMistakes.includes(id) && !bMistakes.includes(id));
        const bAccuracy = bAttempts.length > 0 ? Math.round((bFirstTry.length / bAttempts.length) * 100) : 0;

        let unlockedBooksCount = 0;
        if (roleUpper === 'ADMIN' || roleUpper === 'MANAGEMENT') {
            unlockedBooksCount = BOOK_KEYS.length;
        } else if (currentUserData?.subscriptions) {
            const subs = currentUserData.subscriptions;
            const allExp = subs['ALL'];
            const hasAll = allExp === 'lifetime' || (allExp && new Date(allExp) > new Date());
            if (hasAll) {
                unlockedBooksCount = BOOK_KEYS.length;
            } else {
                unlockedBooksCount = BOOK_KEYS.filter(key => {
                    const exp = subs[key];
                    return exp === 'lifetime' || (exp && new Date(exp) > new Date());
                }).length;
            }
        }

        document.getElementById('book-stat-solved').textContent = bSolved.length;
        document.getElementById('book-stat-accuracy').textContent = `${bAccuracy}%`;
        document.getElementById('book-stat-mistakes').textContent = bMistakes.length;
        document.getElementById('book-stat-unlocked').textContent = `${unlockedBooksCount} / ${BOOK_KEYS.length}`;

        // --- SPACED REPETITION DUE BANNER ---
        const allRevs = { ...cRev, ...bRev };
        const now = Date.now();
        const dueCount = Object.keys(allRevs).filter(k => allRevs[k] && allRevs[k].dueDate <= now && allRevs[k].status !== 'missed').length;
        const srBanner = document.getElementById('sr-due-banner');
        if (srBanner && dueCount > 0) {
            document.getElementById('sr-due-count').textContent = dueCount;
            srBanner.classList.remove('view-hidden');
        }

        // --- MASTERY RANK ---
        const allSolvedCombined = [...new Set([...cSolved, ...bSolved])];
        const allMistakesCombined = new Set([...cMistakes, ...cHistMistakes, ...bMistakes, ...bHistMistakes]);
        const flawlessCount = allSolvedCombined.filter(id => !allMistakesCombined.has(id)).length;
        renderMasteryRank(flawlessCount);

        // --- RECENT EXAMS FEED ---
        const combinedHistory = [
            ...cHistory.map(e => ({ ...e, _source: 'Course' })),
            ...bHistory.map(e => ({ ...e, _source: 'Book' }))
        ].sort((a, b) => new Date(b.date) - new Date(a.date));
        renderRecentExams(combinedHistory);

        // --- SAVE SNAPSHOT FOR THEME RE-RENDERS ---
        lastTelemetrySnapshot = {
            cSolvedCount: cSolved.length,
            cMistakesCount: cMistakes.length,
            cSkippedCount: cSkipped.length,
            cHistory,
            bSolvedCount: bSolved.length,
            bMistakesCount: bMistakes.length,
            bSkippedCount: bSkipped.length,
            bHistory,
            totalMcqsSolved: allSolvedCombined.length
        };

        renderMcqAndBookCharts(lastTelemetrySnapshot);
        syncDailyGoalWidget();
    } catch (err) {
        console.error("Performance data error:", err);
    }
}

function renderMcqAndBookCharts(data) {
    if (!data || typeof Chart === 'undefined') return;
    const colors = getThemeColors();

    // 1. Course Exam Score History (Line)
    destroyChart('mcqTrend');
    const cRecent = data.cHistory.slice().sort((a, b) => new Date(a.date) - new Date(b.date)).slice(-10);
    if (cRecent.length === 0) {
        toggleChartEmpty('chart-mcq-trend', 'empty-mcq-trend', true);
    } else {
        toggleChartEmpty('chart-mcq-trend', 'empty-mcq-trend', false);
        const ctx = document.getElementById('chart-mcq-trend');
        if (ctx) {
            chartInstances.mcqTrend = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: cRecent.map(e => new Date(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })),
                    datasets: [{
                        label: 'Score (%)',
                        data: cRecent.map(e => e.percentage || 0),
                        borderColor: colors.primary,
                        backgroundColor: 'rgba(16, 185, 129, 0.14)',
                        borderWidth: 2.5,
                        fill: true,
                        tension: 0.35,
                        pointBackgroundColor: colors.success,
                        pointRadius: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        y: { beginAtZero: true, max: 100, grid: { color: colors.grid }, ticks: { color: colors.muted } },
                        x: { grid: { display: false }, ticks: { color: colors.muted } }
                    }
                }
            });
        }
    }

    // 2. Course Answer Breakdown (Doughnut)
    destroyChart('mcqBreakdown');
    const cTotal = data.cSolvedCount + data.cMistakesCount + data.cSkippedCount;
    if (cTotal === 0) {
        toggleChartEmpty('chart-mcq-breakdown', 'empty-mcq-breakdown', true);
    } else {
        toggleChartEmpty('chart-mcq-breakdown', 'empty-mcq-breakdown', false);
        const ctx = document.getElementById('chart-mcq-breakdown');
        if (ctx) {
            chartInstances.mcqBreakdown = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Solved', 'Mistakes', 'Skipped'],
                    datasets: [{
                        data: [data.cSolvedCount, data.cMistakesCount, data.cSkippedCount],
                        backgroundColor: [colors.success, colors.danger, colors.warning],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '68%',
                    plugins: {
                        legend: { position: 'bottom', labels: { color: colors.muted, boxWidth: 12, padding: 14 } }
                    }
                }
            });
        }
    }

    // 3. Books Exam Score History (Line)
    destroyChart('bookTrend');
    const bRecent = data.bHistory.slice().sort((a, b) => new Date(a.date) - new Date(b.date)).slice(-10);
    if (bRecent.length === 0) {
        toggleChartEmpty('chart-book-trend', 'empty-book-trend', true);
    } else {
        toggleChartEmpty('chart-book-trend', 'empty-book-trend', false);
        const ctx = document.getElementById('chart-book-trend');
        if (ctx) {
            chartInstances.bookTrend = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: bRecent.map(e => new Date(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })),
                    datasets: [{
                        label: 'Book Score (%)',
                        data: bRecent.map(e => e.percentage || 0),
                        borderColor: colors.warning,
                        backgroundColor: 'rgba(245, 158, 11, 0.14)',
                        borderWidth: 2.5,
                        fill: true,
                        tension: 0.35,
                        pointBackgroundColor: colors.warning,
                        pointRadius: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        y: { beginAtZero: true, max: 100, grid: { color: colors.grid }, ticks: { color: colors.muted } },
                        x: { grid: { display: false }, ticks: { color: colors.muted } }
                    }
                }
            });
        }
    }

    // 4. Books Answer Breakdown (Doughnut)
    destroyChart('bookBreakdown');
    const bTotal = data.bSolvedCount + data.bMistakesCount + data.bSkippedCount;
    if (bTotal === 0) {
        toggleChartEmpty('chart-book-breakdown', 'empty-book-breakdown', true);
    } else {
        toggleChartEmpty('chart-book-breakdown', 'empty-book-breakdown', false);
        const ctx = document.getElementById('chart-book-breakdown');
        if (ctx) {
            chartInstances.bookBreakdown = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Solved', 'Mistakes', 'Skipped'],
                    datasets: [{
                        data: [data.bSolvedCount, data.bMistakesCount, data.bSkippedCount],
                        backgroundColor: [colors.success, colors.danger, colors.warning],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '68%',
                    plugins: {
                        legend: { position: 'bottom', labels: { color: colors.muted, boxWidth: 12, padding: 14 } }
                    }
                }
            });
        }
    }
}

// --- FLASHCARD ANALYTICS ---
function getFlashcardId(card) {
    if (card.FlashcardID) return String(card.FlashcardID);
    if (card.id) return String(card.id);
    if (card.QuestionID) return String(card.QuestionID);
    const str = (card.Stem || "") + (card.Answer || "");
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = Math.imul(31, hash) + str.charCodeAt(i) | 0;
    return "fc_" + hash;
}

async function loadFlashcardAnalytics(uid = null) {
    let attemptedMap = JSON.parse(localStorage.getItem('edeetos_fc_attempts') || '{}');

    if (uid) {
        const userStorageKey = `edeetos_fc_attempts_${uid}`;
        const localUserAttempts = JSON.parse(localStorage.getItem(userStorageKey) || '{}');
        attemptedMap = { ...attemptedMap, ...localUserAttempts };

        try {
            const snap = await getDoc(doc(db, 'users', uid, 'flashcards', 'progress'));
            if (snap.exists() && snap.data().attemptedCards) {
                attemptedMap = { ...attemptedMap, ...snap.data().attemptedCards };
                localStorage.setItem(userStorageKey, JSON.stringify(attemptedMap));
            }
        } catch (e) {
            console.error('Failed to load flashcard analytics from Firestore:', e);
        }
    }
    const systemStats = [];
    let grandTotal = 0;
    let grandCompleted = 0;
    let activeSystems = 0;

await Promise.all(CORE_FC_SYSTEMS.map(async (sys) => {
        let sysTotal = 0;
        let sysDone = 0;
        const filesToFetch = [sys.coreFile, sys.ankiFile].filter(Boolean);

        await Promise.all(filesToFetch.map(async (fileName) => {
            try {
                const res = await fetch(`Flashcards/${fileName}.json`);
                if (!res.ok) return;
                const cards = await res.json();
                if (!Array.isArray(cards)) return;
                sysTotal += cards.length;
                sysDone += cards.filter(c => attemptedMap[getFlashcardId(c)]).length;
            } catch (e) { }
        }));

        grandTotal += sysTotal;
        grandCompleted += sysDone;
        if (sysDone > 0) activeSystems++;

        const pct = sysTotal > 0 ? Math.round((sysDone / sysTotal) * 100) : 0;
        systemStats.push({ title: sys.title, total: sysTotal, done: sysDone, pct });
    }));

    const overallPct = grandTotal > 0 ? Math.round((grandCompleted / grandTotal) * 100) : 0;
    const remaining = Math.max(0, grandTotal - grandCompleted);

    document.getElementById('fc-stat-completed').textContent = grandCompleted.toLocaleString();
    document.getElementById('fc-stat-completion-pct').textContent = `${overallPct}%`;
    document.getElementById('fc-stat-systems').textContent = `${activeSystems} / ${CORE_FC_SYSTEMS.length}`;
    document.getElementById('fc-stat-remaining').textContent = remaining.toLocaleString();

    const cardPctText = document.getElementById('fc-card-progress-text');
    const cardPctFill = document.getElementById('fc-card-progress-fill');
    if (cardPctText) cardPctText.textContent = `${overallPct}% Done`;
    if (cardPctFill) cardPctFill.style.width = `${overallPct}%`;

    lastFlashcardSnapshot = { systemStats, grandTotal, grandCompleted, remaining };
    renderFlashcardCharts(lastFlashcardSnapshot);
    syncDailyGoalWidget();
}

function renderFlashcardCharts(data) {
    if (!data || typeof Chart === 'undefined') return;
    const colors = getThemeColors();

    // 5. Flashcards by System (Bar)
    destroyChart('fcSystems');
    const validSystems = data.systemStats.filter(s => s.total > 0);
    if (validSystems.length === 0) {
        toggleChartEmpty('chart-fc-systems', 'empty-fc-systems', true);
    } else {
        toggleChartEmpty('chart-fc-systems', 'empty-fc-systems', false);
        const ctx = document.getElementById('chart-fc-systems');
        if (ctx) {
            chartInstances.fcSystems = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: validSystems.map(s => s.title),
                    datasets: [{
                        label: 'Completed (%)',
                        data: validSystems.map(s => s.pct),
                        backgroundColor: colors.primary,
                        borderRadius: 6,
                        maxBarThickness: 28
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: (ctxItem) => {
                                    const s = validSystems[ctxItem.dataIndex];
                                    return `${s.done} / ${s.total} cards (${s.pct}%)`;
                                }
                            }
                        }
                    },
                    scales: {
                        y: { beginAtZero: true, max: 100, grid: { color: colors.grid }, ticks: { color: colors.muted, callback: v => `${v}%` } },
                        x: { grid: { display: false }, ticks: { color: colors.muted } }
                    }
                }
            });
        }
    }

    // 6. Overall Flashcard Split (Doughnut)
    destroyChart('fcBreakdown');
    if (data.grandTotal === 0) {
        toggleChartEmpty('chart-fc-breakdown', 'empty-fc-breakdown', true);
    } else {
        toggleChartEmpty('chart-fc-breakdown', 'empty-fc-breakdown', false);
        const ctx = document.getElementById('chart-fc-breakdown');
        if (ctx) {
            chartInstances.fcBreakdown = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Completed', 'Remaining'],
                    datasets: [{
                        data: [data.grandCompleted, data.remaining],
                        backgroundColor: [colors.success, colors.grid],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '68%',
                    plugins: {
                        legend: { position: 'bottom', labels: { color: colors.muted, boxWidth: 12, padding: 14 } }
                    }
                }
            });
        }
    }
}

// === 4. MASTERY RANK, DAILY TARGET & RECENT EXAMS ===
function renderMasteryRank(flawlessCount) {
    let cumulative = 0;
    let currentRank = { title: "Unranked", icon: "🌱" };
    let nextTarget = TROPHY_TIERS[0];
    let prevCum = 0;

    for (const tier of TROPHY_TIERS) {
        prevCum = cumulative;
        cumulative += tier.req;
        if (flawlessCount >= cumulative) {
            currentRank = tier;
            nextTarget = null;
        } else {
            nextTarget = { ...tier, cumulativeReq: cumulative, prevCum };
            break;
        }
    }

    const iconEl = document.getElementById('rank-badge-icon');
    const titleEl = document.getElementById('rank-title');
    const progressTextEl = document.getElementById('rank-progress-text');
    const progressFillEl = document.getElementById('rank-progress-fill');

    if (iconEl) iconEl.textContent = currentRank.icon;
    if (titleEl) titleEl.textContent = currentRank.title;

    if (!nextTarget) {
        if (progressTextEl) progressTextEl.textContent = `${flawlessCount} Flawless (MAX)`;
        if (progressFillEl) progressFillEl.style.width = '100%';
    } else {
        const intoTier = Math.max(0, flawlessCount - nextTarget.prevCum);
        const pct = Math.min(100, Math.round((intoTier / nextTarget.req) * 100));
        if (progressTextEl) progressTextEl.textContent = `${intoTier} / ${nextTarget.req} to ${nextTarget.title}`;
        if (progressFillEl) progressFillEl.style.width = `${pct}%`;
    }
}

function renderRecentExams(combinedHistory) {
    const listEl = document.getElementById('recent-exams-list');
    const countEl = document.getElementById('recent-exams-count');
    if (!listEl) return;

    if (countEl) countEl.textContent = `${combinedHistory.length} Logged`;

    if (combinedHistory.length === 0) {
        listEl.innerHTML = `<div class="empty-inline-msg">No exams taken yet.</div>`;
        return;
    }

    listEl.innerHTML = '';
    combinedHistory.slice(0, 6).forEach(ex => {
        const row = document.createElement('div');
        row.className = 'recent-exam-row';

        const nameEl = document.createElement('div');
        nameEl.className = 'recent-exam-name';
        nameEl.textContent = ex.examName || 'Practice Exam';

        const metaEl = document.createElement('div');
        metaEl.className = 'recent-exam-meta';

        const dateSpan = document.createElement('span');
        dateSpan.className = 'text-muted';
        dateSpan.textContent = ex.date ? new Date(ex.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';

        const scoreSpan = document.createElement('span');
        const pct = Number(ex.percentage) || 0;
        const scoreClass = pct >= 75 ? 'score-high' : (pct >= 50 ? 'score-mid' : 'score-low');
        scoreSpan.className = `score-pill ${scoreClass}`;
        scoreSpan.textContent = `${pct}%`;

        metaEl.appendChild(dateSpan);
        metaEl.appendChild(scoreSpan);
        row.appendChild(nameEl);
        row.appendChild(metaEl);
        listEl.appendChild(row);
    });
}

function getLocalTodayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function syncDailyGoalWidget() {
    const goalInput = document.getElementById('daily-goal-input');
    const labelEl = document.getElementById('daily-goal-label');
    const pctEl = document.getElementById('daily-goal-pct');
    const barEl = document.getElementById('daily-goal-bar');
    const statusEl = document.getElementById('daily-goal-status');
    if (!goalInput) return;

    // Wait until BOTH MCQs and Flashcards have loaded so the baseline isn't skewed
    if (!lastTelemetrySnapshot || !lastFlashcardSnapshot) return;

    const todayKey = getLocalTodayKey();
    const savedGoal = parseInt(localStorage.getItem('edeetos_daily_goal') || '50', 10);
    goalInput.value = isNaN(savedGoal) ? 50 : savedGoal;

    const totalNow = (lastTelemetrySnapshot.totalMcqsSolved || 0) + (lastFlashcardSnapshot.grandCompleted || 0);
    const baselineKey = `edeetos_daily_baseline_${todayKey}`;
    let baseline = parseInt(localStorage.getItem(baselineKey), 10);

    if (isNaN(baseline) || baseline > totalNow) {
        baseline = totalNow;
        localStorage.setItem(baselineKey, String(baseline));
    }

    const doneToday = Math.max(0, totalNow - baseline);
    const target = Math.max(5, parseInt(goalInput.value, 10) || 50);
    const pct = Math.min(100, Math.round((doneToday / target) * 100));

    if (labelEl) labelEl.textContent = `${doneToday} / ${target} completed`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (statusEl) {
        statusEl.textContent = pct >= 100
            ? "Target hit for today. Great work!"
            : `${target - doneToday} more to reach today's goal.`;
    }
}

// === 5. NAVIGATION, TABS & UI TOGGLES ===
function launchQuestionBank(forceBookView = false) {
    if (localStorage.getItem('edeetos_guest_mode') === 'true') {
        const guestModal = document.getElementById('guest-course-modal');
        if (guestModal) {
            guestModal.classList.remove('view-hidden');
            document.getElementById('btn-cancel-guest').onclick = () => guestModal.classList.add('view-hidden');
            document.getElementById('btn-confirm-guest').onclick = () => {
                localStorage.setItem('edeetos_active_course', document.getElementById('guest-course-select').value);
                if (forceBookView) {
                    localStorage.setItem('edeetos_last_view', 'book');
                    localStorage.setItem('edeetos_last_title', 'Books Library');
                }
                window.location.href = 'questions.html';
            };
        }
        return;
    }

    if (currentUserData) {
        let activeSub = null;
        if (currentUserData.subscriptions && Object.keys(currentUserData.subscriptions).length > 0) {
            activeSub = Object.keys(currentUserData.subscriptions)[0];
        }
        const targetCourse = currentUserData.selectedCourse || activeSub;
        if (targetCourse) {
            localStorage.setItem('edeetos_active_course', targetCourse);
            if (forceBookView) {
                localStorage.setItem('edeetos_last_view', 'book');
                localStorage.setItem('edeetos_last_title', 'Books Library');
            } else {
                localStorage.setItem('edeetos_last_view', 'subject');
                localStorage.setItem('edeetos_last_title', 'Subject Wise');
            }
            window.location.href = 'questions.html';
        } else {
            alert("You don't have a course assigned. Please select one in your Profile.");
        }
    }
}

function launchFlashcardsPage() {
    if (localStorage.getItem('edeetos_guest_mode') === 'true') {
        return alert("Please create an account to access Flashcards.");
    }
    if (currentUserData) {
        const activeSub = currentUserData.subscriptions ? Object.keys(currentUserData.subscriptions)[0] : null;
        if (currentUserData.selectedCourse || activeSub) {
            localStorage.setItem('edeetos_active_course', currentUserData.selectedCourse || activeSub);
            window.location.href = 'flashcards.html';
        } else {
            alert("You don't have a course assigned. Please select one in your Profile.");
        }
    }
}

document.getElementById('btn-launch-course')?.addEventListener('click', () => launchQuestionBank(false));
document.getElementById('btn-launch-course-card')?.addEventListener('click', () => launchQuestionBank(false));
document.getElementById('btn-launch-books')?.addEventListener('click', () => launchQuestionBank(true));
document.getElementById('btn-go-revisions')?.addEventListener('click', () => launchQuestionBank(false));
document.getElementById('sr-due-banner')?.addEventListener('click', () => launchQuestionBank(false));

document.getElementById('btn-open-flashcards')?.addEventListener('click', launchFlashcardsPage);
document.getElementById('btn-hero-flashcards')?.addEventListener('click', launchFlashcardsPage);

document.getElementById('logout-btn')?.addEventListener('click', () => {
    localStorage.removeItem('edeetos_guest_mode');
    signOut(auth).then(() => { window.location.href = 'index.html'; }).catch(() => { window.location.href = 'index.html'; });
});

const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const navActionsMenu = document.getElementById('nav-actions-menu');
const closeMenuBtn = document.getElementById('close-menu-btn');

if (mobileMenuBtn && navActionsMenu) {
    mobileMenuBtn.addEventListener('click', () => navActionsMenu.classList.add('sidebar-active'));
}
if (closeMenuBtn && navActionsMenu) {
    closeMenuBtn.addEventListener('click', () => navActionsMenu.classList.remove('sidebar-active'));
}

document.getElementById('btn-admin-panel')?.addEventListener('click', () => window.location.href = 'admin.html');
document.getElementById('btn-reports-panel')?.addEventListener('click', () => window.location.href = 'reports.html?v=7');
document.getElementById('btn-study-vault')?.addEventListener('click', () => alert('The Study Vault is coming soon.'));

document.getElementById('btn-contact-mentor')?.addEventListener('click', () => {
    if (localStorage.getItem('edeetos_guest_mode') === 'true') return alert("Please register to contact a mentor.");
    window.location.href = 'mentor.html';
});

document.querySelectorAll('.btn-close-modal').forEach(btn => {
    btn.addEventListener('click', (e) => e.target.closest('.popup-overlay')?.classList.add('view-hidden'));
});

// Performance Tabs
document.querySelectorAll('.perf-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        document.querySelectorAll('.perf-tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.perf-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`panel-${target}`)?.classList.add('active');

        // Resize charts cleanly when switching tabs
        Object.values(chartInstances).forEach(ch => ch.resize());
    });
});

// Daily Goal Inputs
const dailyGoalInput = document.getElementById('daily-goal-input');
if (dailyGoalInput) {
    dailyGoalInput.addEventListener('change', () => {
        let val = parseInt(dailyGoalInput.value, 10);
        if (isNaN(val) || val < 5) val = 5;
        if (val > 9999) val = 9999;
        dailyGoalInput.value = val;
        localStorage.setItem('edeetos_daily_goal', String(val));
        syncDailyGoalWidget();
    });
}

document.getElementById('btn-reset-daily')?.addEventListener('click', () => {
    const todayKey = getLocalTodayKey();
    const totalNow = (lastTelemetrySnapshot?.totalMcqsSolved || 0) + (lastFlashcardSnapshot?.grandCompleted || 0);
    localStorage.setItem(`edeetos_daily_baseline_${todayKey}`, String(totalNow));
    syncDailyGoalWidget();
});

// === 6. DYNAMIC MODALS (Tasks, Bans, Mentors) ===
function renderLockoutScreen() {
    const lockoutModal = document.getElementById('lockout-screen');
    if (!lockoutModal) return;

    lockoutModal.classList.remove('view-hidden');
    document.body.style.overflow = 'hidden';

    document.getElementById('btn-submit-appeal').addEventListener('click', async (e) => {
        const text = document.getElementById('appeal-text').value.trim();
        if (!text) return alert("Please explain the situation before submitting.");

        const btn = e.target;
        btn.textContent = "Submitting...";
        btn.disabled = true;

        try {
            const user = auth.currentUser;
            await addDoc(collection(db, "ban_appeals"), {
                userId: user.uid,
                userEmail: user.email,
                appealText: text,
                status: 'pending',
                timestamp: serverTimestamp()
            });
            alert("Your appeal has been sent. The admin team will review it shortly.");
            btn.textContent = "Appeal Sent";
        } catch (err) {
            alert("Failed to submit appeal.");
            btn.textContent = "Submit Appeal";
            btn.disabled = false;
        }
    });

    document.getElementById('btn-banned-logout').addEventListener('click', () => {
        document.getElementById('btn-banned-logout').textContent = "Logging out...";
        signOut(auth).then(() => window.location.href = 'index.html').catch(() => window.location.href = 'index.html');
    });
}

function setupMentorStatus() {
    const btnMentorStatus = document.getElementById('btn-mentor-status');
    if (!btnMentorStatus) return;
    btnMentorStatus.classList.remove('view-hidden');

    const iconSpan = btnMentorStatus.querySelector('.status-icon');
    const textSpan = btnMentorStatus.querySelector('.status-text');
    let isOnline = currentUserData.isOnline || false;

    const updateStatusUI = (status) => {
        if (status) {
            iconSpan.innerHTML = '<i class="fa-solid fa-circle text-success"></i>';
            textSpan.textContent = 'Available';
        } else {
            iconSpan.innerHTML = '<i class="fa-solid fa-circle text-muted"></i>';
            textSpan.textContent = 'Offline';
        }
    };

    updateStatusUI(isOnline);
    btnMentorStatus.onclick = async () => {
        isOnline = !isOnline;
        await updateDoc(doc(db, "users", currentUserId), { isOnline: isOnline });
        currentUserData.isOnline = isOnline;
        updateStatusUI(isOnline);
    };
}

function setupMentorAlerts() {
    const chatsRef = collection(db, "chats");
    const q = query(chatsRef, where("status", "==", "pending"));

    onSnapshot(q, (snapshot) => {
        const banner = document.getElementById('mentor-alert-banner');
        if (!banner) return;

        let hasLiveRequest = false;
        snapshot.forEach(docSnap => {
            if (docSnap.data().type === 'live') hasLiveRequest = true;
        });

        if (hasLiveRequest) {
            banner.innerHTML = '<i class="fa-solid fa-message text-primary"></i> <span>Live student request waiting. Click to open.</span>';
            banner.classList.remove('view-hidden');
            banner.onclick = () => window.location.href = 'mentor.html';
        } else {
            banner.classList.add('view-hidden');
        }
    });
}

async function checkAssignedExams() {
    const examsRef = collection(db, "assigned_exams");
    const assignedQuery = query(examsRef, where("assignedTo", "array-contains", currentUserId));

    try {
        const examsSnapshot = await getDocs(assignedQuery);
        const pendingExams = [];
        examsSnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            if (!data.isCompletedBy || !data.isCompletedBy.includes(currentUserId)) {
                pendingExams.push({ id: docSnap.id, ...data });
            }
        });

        if (pendingExams.length > 0) {
            const container = document.getElementById('task-notify-container');
            if (!container || container.children.length > 0) return;

            const tmpl = document.getElementById('task-notify-template');
            if (tmpl) {
                const clone = tmpl.content.cloneNode(true);
                clone.querySelector('.task-count').textContent = `${pendingExams.length}`;
                container.appendChild(clone);

                const taskModal = document.getElementById('assigned-tasks-modal');
                const taskListContainer = document.getElementById('task-list-container');
                taskListContainer.innerHTML = '';

                pendingExams.forEach((exam, index) => {
                    const cardDiv = document.createElement('div');
                    cardDiv.className = 'task-item-card';

                    const infoDiv = document.createElement('div');
                    infoDiv.className = 'flex-1 text-left';

                    const titleDiv = document.createElement('div');
                    titleDiv.className = 'task-item-title mb-05';
                    titleDiv.textContent = exam.title;

                    const badgeRow = document.createElement('div');
                    badgeRow.className = 'flex-row gap-10px';

                    const timeBadge = document.createElement('span');
                    timeBadge.className = 'task-badge-time';
                    timeBadge.textContent = `⏱ ${exam.timerMinutes} MIN`;

                    const countBadge = document.createElement('span');
                    countBadge.className = 'task-badge-count';
                    const qCount = (exam.questionIds || exam.questions || []).length;
                    countBadge.textContent = `📋 ${qCount} Q`;

                    badgeRow.appendChild(timeBadge);
                    badgeRow.appendChild(countBadge);
                    infoDiv.appendChild(titleDiv);
                    infoDiv.appendChild(badgeRow);

                    const launchBtn = document.createElement('button');
                    launchBtn.id = `launch-assigned-${index}`;
                    launchBtn.className = 'action-btn next-btn';
                    launchBtn.textContent = 'Start';

                    cardDiv.appendChild(infoDiv);
                    cardDiv.appendChild(launchBtn);
                    taskListContainer.appendChild(cardDiv);
                });

                const notifyCard = container.querySelector('.task-notify-card');
                if (notifyCard) {
                    notifyCard.addEventListener('click', () => taskModal.classList.remove('view-hidden'));
                    notifyCard.querySelector('button')?.addEventListener('click', (e) => {
                        e.stopPropagation();
                        taskModal.classList.remove('view-hidden');
                    });
                }

                document.getElementById('close-tasks-modal')?.addEventListener('click', () => {
                    taskModal.classList.add('view-hidden');
                });

                pendingExams.forEach((exam, index) => {
                    const launchBtn = document.getElementById(`launch-assigned-${index}`);
                    launchBtn.addEventListener('click', async () => {
                        launchBtn.textContent = 'Loading...';
                        launchBtn.classList.add('btn-loading');

                        if (exam.course) localStorage.setItem('edeetos_active_course', exam.course);
                        localStorage.setItem('edeetos_quiz_config', JSON.stringify({ mode: 'exam', timer: exam.timerMinutes, examName: exam.title }));
                        localStorage.setItem('edeetos_assigned_exam_id', exam.id);
                        localStorage.removeItem('edeetos_aborted_session_backup');
                        localStorage.removeItem('edeetos_quiz_state');

                        let hydratedQueue = [];
                        try {
                            const activeCourse = exam.course || localStorage.getItem('edeetos_active_course') || 'fcps_part1';
                            const hierarchyRes = await fetchDecrypted(`Data/${activeCourse}_hierarchy.json`);
                            const hierarchyData = await hierarchyRes.json();
                            const subjects = Object.keys(hierarchyData.subjects || {});

                            const metaPromises = subjects.map(async (subj) => {
                                const subjClean = String(subj).toLowerCase().trim().replace(/[\\/*?:"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
                                try {
                                    const res = await fetchDecrypted(`Data/${activeCourse}/metadata/${subjClean}.json`);
                                    if (res.ok) return await res.json();
                                } catch (e) { }
                                return [];
                            });

                            const globalMetadata = (await Promise.all(metaPromises)).flat();
                            const chunksToLoad = new Set();

                            if (exam.questionIds) {
                                exam.questionIds.forEach(id => {
                                    const meta = globalMetadata.find(q => String(q.id || q.QuestionID) === String(id));
                                    if (meta) {
                                        const s = String(meta.Subject || meta.subject).toLowerCase().trim().replace(/[\\/*?:"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
                                        const c = String(meta.Chapter || meta.chapter).toLowerCase().trim().replace(/[\\/*?:"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
                                        chunksToLoad.add(`Data/${activeCourse}/subjects/${s}_${c}.json`);
                                    }
                                });
                            }

                            const activeChunksCache = {};
                            await Promise.all(Array.from(chunksToLoad).map(async (baseUrl) => {
                                let page = 1;
                                let keepFetching = true;
                                while (keepFetching) {
                                    const pageUrl = baseUrl.replace('.json', `_${page}.json`);
                                    try {
                                        const res = await fetchDecrypted(pageUrl);
                                        if (res.ok) activeChunksCache[pageUrl] = await res.json();
                                        else keepFetching = false;
                                    } catch (e) { keepFetching = false; }
                                    page++;
                                }
                            }));

                            const fullQuestionsMap = {};
                            Object.values(activeChunksCache).forEach(chunkArray => {
                                chunkArray.forEach(fullQ => {
                                    const qId = fullQ.id || fullQ.QuestionID;
                                    if (qId) fullQuestionsMap[String(qId)] = fullQ;
                                });
                            });

                            hydratedQueue = (exam.questionIds || []).map(id => fullQuestionsMap[String(id)]).filter(Boolean);
                        } catch (err) { console.error("Failed to load assigned questions:", err); }

                        if (hydratedQueue.length === 0) {
                            launchBtn.textContent = "Start";
                            launchBtn.classList.remove('btn-loading');
                            return alert("Failed to load the questions for this exam.");
                        }

                        const request = indexedDB.open("EdeetosDB", 1);
                        request.onupgradeneeded = (e) => {
                            if (!e.target.result.objectStoreNames.contains("quiz_sessions")) {
                                e.target.result.createObjectStore("quiz_sessions");
                            }
                        };
                        request.onsuccess = (e) => {
                            const tx = e.target.result.transaction("quiz_sessions", "readwrite");
                            tx.objectStore("quiz_sessions").put(hydratedQueue, "active_quiz_queue");
                            tx.oncomplete = () => window.location.href = 'quiz.html';
                        };
                        request.onerror = () => {
                            alert("Storage error. Please try again.");
                            launchBtn.textContent = "Start";
                            launchBtn.classList.remove('btn-loading');
                        };
                    });
                });
            }
        }
    } catch (examErr) { console.error("Error fetching tasks:", examErr); }
}

// === 7. PREMIUM MODAL, COURSE SELECTOR, PAYMENT & REDEEM ===
let activePromoCode = null;
let activePromoDiscount = 0;

document.getElementById('btn-open-premium')?.addEventListener('click', () => {
    if (localStorage.getItem('edeetos_guest_mode') === 'true') return alert("Please create an account to get Premium.");
    document.getElementById('premium-modal').classList.remove('view-hidden');
    updatePrices();
});

const tabBuy = document.getElementById('tab-buy');
const tabRedeem = document.getElementById('tab-redeem');
const viewBuy = document.getElementById('view-buy');
const viewRedeem = document.getElementById('view-redeem');

tabBuy?.addEventListener('click', () => {
    tabBuy.className = 'active-tab';
    tabRedeem.className = 'inactive-tab';
    viewBuy.classList.remove('view-hidden');
    viewRedeem.classList.add('view-hidden');
});

tabRedeem?.addEventListener('click', () => {
    tabRedeem.className = 'active-tab';
    tabBuy.className = 'inactive-tab';
    viewRedeem.classList.remove('view-hidden');
    viewBuy.classList.add('view-hidden');
});

const courseSelectorModal = document.getElementById('course-selector-modal');
document.getElementById('btn-open-course-selector')?.addEventListener('click', () => courseSelectorModal.classList.remove('view-hidden'));
document.getElementById('btn-confirm-courses')?.addEventListener('click', () => {
    if (document.querySelectorAll('.course-check:checked').length === 0 && document.querySelectorAll('.book-check:checked').length === 0) {
        return alert("Please select at least one course or book.");
    }
    courseSelectorModal.classList.add('view-hidden');
    updatePrices();
});

function updatePrices() {
    const courseCount = document.querySelectorAll('.course-check:checked').length;
    const bookCount = document.querySelectorAll('.book-check:checked').length;
    const bookDiscount = bookCount >= 5 ? 0.30 : (bookCount >= 3 ? 0.20 : (bookCount >= 2 ? 0.10 : 0));

    const baseC = [100, 500, 800, 1200, 2500, 3500, 4500, 5000];
    const baseB = [20, 50, 80, 120, 250, 350, 450, 500];

    for (let i = 0; i < 8; i++) {
        let totalPrice = Math.round((courseCount > 0 ? baseC[i] : 0) + ((bookCount * baseB[i]) * (1 - bookDiscount)));
        if (activePromoDiscount > 0) totalPrice = Math.round(totalPrice * (1 - (activePromoDiscount / 100)));
        const priceEl = document.getElementById('price-' + i);
        if (priceEl) priceEl.textContent = 'Rs. ' + totalPrice.toLocaleString();
    }
    const summaryText = document.getElementById('selected-courses-text');
    if (summaryText) summaryText.textContent = `${courseCount} Course | ${bookCount} Books`;
}

document.querySelectorAll('.plan-card').forEach(card => {
    card.addEventListener('click', function () {
        document.querySelectorAll('.plan-card').forEach(c => c.classList.remove('selected'));
        this.classList.add('selected');
    });
});

const fileInput = document.getElementById('payment-proof');
const fileNameDisplay = document.getElementById('file-name-display');
if (fileInput && fileNameDisplay) {
    fileInput.addEventListener('change', function () {
        if (this.files && this.files[0]) {
            fileNameDisplay.textContent = this.files[0].name;
            fileNameDisplay.classList.add('file-uploaded');
        } else {
            fileNameDisplay.textContent = 'Click to upload receipt image';
            fileNameDisplay.classList.remove('file-uploaded');
        }
    });
}

const btnApplyPromo = document.getElementById('btn-apply-promo');
if (btnApplyPromo) {
    btnApplyPromo.addEventListener('click', async () => {
        const codeInput = document.getElementById('promo-input').value.trim().toUpperCase();
        const msgBox = document.getElementById('promo-message');

        if (!codeInput) {
            activePromoCode = null; activePromoDiscount = 0;
            msgBox.textContent = "";
            updatePrices();
            return;
        }

        btnApplyPromo.textContent = "Checking...";
        btnApplyPromo.disabled = true;

        try {
            const promoSnap = await getDoc(doc(db, "promo_codes", codeInput));
            if (promoSnap.exists()) {
                const data = promoSnap.data();
                if (data.isActive && (!data.expiryDate || new Date(data.expiryDate) > new Date())) {
                    activePromoCode = codeInput;
                    activePromoDiscount = data.discountPercentage || 0;
                    msgBox.textContent = `Promo applied! You get ${activePromoDiscount}% off.`;
                    msgBox.className = 'font-sm font-bold text-left mb-1-5 font-mono text-success';
                    updatePrices();
                } else throw new Error("This promo code has expired.");
            } else throw new Error("Invalid promo code.");
        } catch (e) {
            activePromoCode = null; activePromoDiscount = 0;
            msgBox.textContent = e.message || "Invalid code";
            msgBox.className = 'font-sm font-bold text-left mb-1-5 font-mono text-danger';
            updatePrices();
        } finally {
            btnApplyPromo.textContent = "Apply";
            btnApplyPromo.disabled = false;
        }
    });
}

function compressImage(file) {
    return new Promise((resolve, reject) => {
        if (!file) return reject(new Error("No file selected"));
        const reader = new FileReader();
        reader.onload = e => {
            const img = new Image();
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    const MAX_WIDTH = 600;
                    let scale = img.width > MAX_WIDTH ? MAX_WIDTH / img.width : 1;
                    canvas.width = img.width * scale;
                    canvas.height = img.height * scale;
                    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL('image/jpeg', 0.4));
                } catch (err) { reject(err); }
            };
            img.onerror = () => reject(new Error("Invalid image format"));
            img.src = e.target.result;
        };
        reader.onerror = () => reject(new Error("Failed to read file"));
        reader.readAsDataURL(file);
    });
}

const btnSubmitPayment = document.getElementById('btn-submit-payment');
if (btnSubmitPayment) {
    btnSubmitPayment.addEventListener('click', async () => {
        if (!currentUserId) return alert("You must be logged in.");
        btnSubmitPayment.textContent = "Submitting Request...";
        btnSubmitPayment.disabled = true;

        try {
            const courses = Array.from(document.querySelectorAll('.course-check:checked')).map(cb => cb.value);
            const books = Array.from(document.querySelectorAll('.book-check:checked')).map(cb => cb.value);
            if (courses.length === 0 && books.length === 0) { alert("Please select a course or book to purchase."); return; }

            const selectedPlan = document.querySelector('.plan-card.selected');
            if (!selectedPlan) throw new Error("Please select a plan duration.");

            const file = document.getElementById('payment-proof').files[0];
            if (!file) { alert("Please upload a picture of your receipt."); return; }

            let receiptUrl = "";
            try { receiptUrl = await compressImage(file); }
            catch (e) { alert("Invalid picture format. Please upload a JPG or PNG."); return; }

            const submitPromise = addDoc(collection(db, "payment_requests"), {
                userId: currentUserId,
                userEmail: currentUserData?.email || (auth.currentUser ? auth.currentUser.email : "Unknown"),
                courses, books,
                durationDays: selectedPlan.getAttribute('data-days'),
                planName: selectedPlan.getAttribute('data-name'),
                receiptUrl,
                appliedPromoCode: activePromoCode,
                promoDiscountApplied: activePromoDiscount,
                status: 'pending',
                timestamp: serverTimestamp()
            });

            await Promise.race([
                submitPromise,
                new Promise((_, reject) => setTimeout(() => reject(new Error("Connection timeout. Please check your internet.")), 12000))
            ]);
            alert("Your request has been submitted! We will review it shortly.");

            activePromoCode = null; activePromoDiscount = 0;
            document.getElementById('promo-input').value = "";
            document.getElementById('promo-message').textContent = "";
            document.getElementById('premium-modal').classList.add('view-hidden');
        } catch (e) {
            alert("Failed to submit request: " + (e.message || "Unknown error."));
        } finally {
            btnSubmitPayment.textContent = "Submit Payment Request";
            btnSubmitPayment.disabled = false;
        }
    });
}

const btnRedeem = document.getElementById('btn-submit-redeem');
if (btnRedeem) {
    btnRedeem.addEventListener('click', async () => {
        const codeInput = document.getElementById('redeem-input').value.trim().toUpperCase();
        if (codeInput.length < 3) return alert("Please enter a valid code.");
        btnRedeem.textContent = "Checking Code...";
        btnRedeem.disabled = true;

        try {
            const keyRef = doc(db, "keys", codeInput);
            const keySnap = await getDoc(keyRef);
            if (!keySnap.exists()) { alert("That code doesn't exist."); return; }

            const keyData = keySnap.data();
            if (keyData.usedCount >= keyData.maxUsage) { alert("This code has already reached its usage limit."); return; }
            if (keyData.expiryDate && new Date(keyData.expiryDate) < new Date()) { alert("This code has expired."); return; }
            if (currentUserData.redeemedKeys && currentUserData.redeemedKeys.includes(codeInput)) {
                alert("You have already used this code.");
                return;
            }

            const expiryValue = keyData.duration === "lifetime"
                ? "lifetime"
                : new Date(new Date().setDate(new Date().getDate() + parseInt(keyData.duration, 10))).toISOString();
            const currentSubs = currentUserData.subscriptions || {};

            if (keyData.course === 'ALL') {
                ['fcps_part1', 'fcps_part2', 'fcps_imm', 'mrcs_part1', 'mrcs_part2', 'mbbs_year1', 'mbbs_year2', 'mbbs_year3', 'mbbs_year4', 'mbbs_year5']
                    .forEach(c => currentSubs[c] = expiryValue);
            } else if (keyData.course && keyData.course !== 'NONE') {
                currentSubs[keyData.course] = expiryValue;
            }

            if (keyData.books && Array.isArray(keyData.books)) {
                keyData.books.forEach(b => currentSubs[b] = expiryValue);
            }

            const updatedRedeemedKeys = currentUserData.redeemedKeys || [];
            updatedRedeemedKeys.push(codeInput);

            await updateDoc(doc(db, "users", currentUserId), {
                subscriptions: currentSubs,
                isPremium: true,
                redeemedKeys: updatedRedeemedKeys
            });
            await updateDoc(keyRef, { usedCount: keyData.usedCount + 1 });

            alert("Code redeemed! Reloading your dashboard.");
            window.location.reload();
        } catch (e) {
            alert("There was an error redeeming your code.");
        } finally {
            btnRedeem.textContent = "Redeem Code";
            btnRedeem.disabled = false;
        }
    });
}

// === 8. USER PROFILE MANAGEMENT ===
document.getElementById('btn-open-profile')?.addEventListener('click', () => {
    if (localStorage.getItem('edeetos_guest_mode') === 'true') return alert("Please register an account to set up your profile.");
    if (!currentUserData) return alert("Loading your profile data...");
    document.getElementById('profile-modal').classList.remove('view-hidden');

    const roleUpper = (currentUserData.role || 'STUDENT').toUpperCase();
    const badgeEl = document.getElementById('prof-role-badge');
    badgeEl.textContent = roleUpper;
    badgeEl.className = "status-badge mt-05";
    if (roleUpper === 'ADMIN' || roleUpper === 'MANAGEMENT') badgeEl.classList.add('badge-role-admin');
    else if (roleUpper === 'MENTOR') badgeEl.classList.add('badge-role-mentor');
    else badgeEl.classList.add('badge-role-student');

    ['name', 'username', 'email', 'phone', 'uni', 'location', 'exam-date'].forEach(id => {
        const map = { name: 'fullName', uni: 'institution', 'exam-date': 'examDate' };
        const el = document.getElementById(`prof-${id}`);
        if (el) el.value = currentUserData[map[id] || id] || '';
    });

    const displayField = document.getElementById('prof-course-display');
    if (displayField) displayField.value = currentUserData.selectedCourse ? (courseNamesMap[currentUserData.selectedCourse] || "Unknown Course") : "None Selected";

    const btnChange = document.getElementById('btn-request-course-change');
    if (btnChange && currentUserData.courseChangeRequested) {
        btnChange.textContent = "Change Pending Admin Approval";
    }

    const subsList = document.getElementById('prof-subs-list');
    subsList.innerHTML = '';
    let hasSubs = false;

    for (const [key, expiry] of Object.entries(currentUserData.subscriptions || {})) {
        hasSubs = true;
        const item = document.createElement('div');
        item.className = 'sub-item';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'sub-name';
        nameSpan.textContent = mergedNamesMap[key] || key;

        const badgeSpan = document.createElement('span');
        badgeSpan.className = "sub-tag";

        if (expiry === 'lifetime') {
            badgeSpan.style.color = "var(--primary-ui)";
            badgeSpan.style.borderColor = "var(--primary-ui)";
            badgeSpan.textContent = 'Lifetime Access';
        } else if (new Date(expiry) < new Date()) {
            badgeSpan.style.color = "var(--danger)";
            badgeSpan.style.borderColor = "var(--danger)";
            badgeSpan.textContent = 'Expired';
        } else {
            badgeSpan.style.color = "var(--success)";
            badgeSpan.style.borderColor = "var(--success)";
            badgeSpan.textContent = `Valid until ${new Date(expiry).toLocaleDateString()}`;
        }

        item.appendChild(nameSpan);
        item.appendChild(badgeSpan);
        subsList.appendChild(item);
    }

    if (!hasSubs) {
        const p = document.createElement('div');
        p.className = 'text-muted font-sm text-center p-1 font-mono';
        p.textContent = 'No active subscriptions found.';
        subsList.appendChild(p);
    }
});

const btnRequestChange = document.getElementById('btn-request-course-change');
const courseChangeModal = document.getElementById('course-change-modal');
if (btnRequestChange && courseChangeModal) {
    btnRequestChange.addEventListener('click', () => courseChangeModal.classList.remove('view-hidden'));
    document.getElementById('btn-submit-course-change')?.addEventListener('click', async () => {
        const btnSubmitChange = document.getElementById('btn-submit-course-change');
        const newCourse = document.getElementById('new-course-request-select').value;
        if (!newCourse) return alert("Please select the course you want to switch to.");

        btnSubmitChange.textContent = "Sending Request...";
        btnSubmitChange.disabled = true;
        try {
            await updateDoc(doc(db, "users", currentUserId), { courseChangeRequested: true, requestedCourse: newCourse });
            currentUserData.courseChangeRequested = true;
            currentUserData.requestedCourse = newCourse;
            btnRequestChange.textContent = "Change Pending Admin Approval";
            alert(`Your request to switch to ${courseNamesMap[newCourse] || newCourse} has been sent!`);
            courseChangeModal.classList.add('view-hidden');
        } catch (error) {
            alert("Failed to send request.");
        } finally {
            btnSubmitChange.textContent = "Submit Request";
            btnSubmitChange.disabled = false;
        }
    });
}

document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btnSave = document.getElementById('btn-save-profile');
    btnSave.textContent = "Saving...";
    btnSave.disabled = true;

    try {
        await updateDoc(doc(db, "users", currentUserId), {
            fullName: document.getElementById('prof-name').value,
            phone: document.getElementById('prof-phone').value,
            institution: document.getElementById('prof-uni').value,
            location: document.getElementById('prof-location').value,
            examDate: document.getElementById('prof-exam-date').value
        });

        ['name', 'phone', 'uni', 'location', 'exam-date'].forEach(id => {
            const map = { name: 'fullName', uni: 'institution', 'exam-date': 'examDate' };
            currentUserData[map[id] || id] = document.getElementById(`prof-${id}`).value;
        });

        const cleanName = currentUserData.fullName.replace(/^Dr\.?\s*/i, '');
        document.getElementById('user-name').textContent = `Dr. ${cleanName}`;
        idbCache.set(currentUserId, JSON.parse(JSON.stringify(currentUserData)));

        alert("Profile saved!");
        document.getElementById('profile-modal').classList.add('view-hidden');
    } catch (error) {
        alert("Failed to save profile.");
    } finally {
        btnSave.textContent = "Save Profile";
        btnSave.disabled = false;
    }
});

// === 9. GROUP STUDY (Create & Join) ===
const btnCreate = document.getElementById('btn-create-room');
if (btnCreate) {
    btnCreate.onclick = async () => {
        if (!currentUserId) return alert("Loading your details...");
        if (localStorage.getItem('edeetos_guest_mode') === 'true') return alert("Guest users cannot host Group Study sessions.");

        const roomId = Math.floor(1000 + Math.random() * 9000).toString();
        const activeCourse = localStorage.getItem('edeetos_active_course') || currentUserData.selectedCourse || 'Unknown';
        btnCreate.textContent = "Creating...";
        btnCreate.disabled = true;

        try {
            await setDoc(doc(db, "study_rooms", roomId), {
                hostId: currentUserId,
                course: activeCourse,
                currentQuestionIndex: 0,
                status: "waiting",
                createdAt: serverTimestamp()
            });

            const modal = document.getElementById('room-created-modal');
            document.getElementById('room-code-box').textContent = roomId;
            modal.classList.remove('view-hidden');

            document.getElementById('copy-room-code').onclick = () => {
                navigator.clipboard.writeText(roomId);
                document.getElementById('copy-room-code').innerHTML = '<i class="fas fa-check"></i> Copied';
            };
            document.getElementById('enter-room').onclick = () => {
                localStorage.setItem('active_study_room', roomId);
                localStorage.removeItem('is_study_guest');
                window.location.href = 'questions.html';
            };
        } catch (error) {
            alert("Failed to create room.");
        } finally {
            btnCreate.textContent = "Create";
            btnCreate.disabled = false;
        }
    };
}

const joinModal = document.getElementById('join-room-modal');
const btnJoin = document.getElementById('btn-join-room');
const btnSubmitJoin = document.getElementById('btn-submit-join');
const joinInput = document.getElementById('join-room-input');

if (btnJoin) {
    btnJoin.onclick = () => {
        if (localStorage.getItem('edeetos_guest_mode') === 'true') return alert("Guest users cannot join Group Study sessions.");
        joinInput.value = "";
        joinModal.classList.remove('view-hidden');
        joinInput.focus();
    };
}

if (btnSubmitJoin) {
    btnSubmitJoin.onclick = async () => {
        const code = joinInput.value.trim();
        if (code.length !== 4) return alert("Please enter a valid 4-digit code.");
        btnSubmitJoin.textContent = "Connecting...";
        btnSubmitJoin.disabled = true;

        try {
            const roomSnap = await getDoc(doc(db, "study_rooms", code));
            if (roomSnap.exists()) {
                const roomCourse = roomSnap.data().course;
                const subs = currentUserData.subscriptions || {};
                const expiry = subs[roomCourse] || subs['ALL'];
                const role = (currentUserData.role || '').toUpperCase();
                const hasPremiumAccess = (expiry && (expiry === 'lifetime' || new Date(expiry) > new Date())) || role === 'ADMIN' || role === 'MANAGEMENT';

                if (!hasPremiumAccess) {
                    alert(`Access Denied\n\nThis room is studying the Premium Question Bank for ${courseNamesMap[roomCourse] || roomCourse}. You need an active subscription to join.`);
                    joinModal.classList.add('view-hidden');
                    document.getElementById('premium-modal').classList.remove('view-hidden');
                    updatePrices();
                    return;
                }

                localStorage.setItem('active_study_room', code);
                localStorage.setItem('is_study_guest', 'true');
                btnSubmitJoin.textContent = "Connected!";
                setTimeout(() => window.location.href = 'quiz.html', 600);
            } else {
                alert("Room not found. Check the code and try again.");
            }
        } catch (error) {
            alert("Error connecting to room.");
        } finally {
            btnSubmitJoin.textContent = "Join Room";
            btnSubmitJoin.disabled = false;
        }
    };
}

// === THEME TOGGLE & CARD GLOW ===
document.addEventListener('DOMContentLoaded', () => {
    const darkModeBtn = document.getElementById('dark-mode-toggle');
    if (darkModeBtn) {
        const icon = darkModeBtn.querySelector('i');
        const syncThemeIcon = () => {
            const isDark = document.documentElement.classList.contains('dark-mode');
            if (icon) icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
        };
        syncThemeIcon();

        darkModeBtn.addEventListener('click', () => {
            document.documentElement.classList.toggle('dark-mode');
            const isDark = document.documentElement.classList.contains('dark-mode');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
            syncThemeIcon();

            // Re-render charts so grid lines and labels match the new theme
            if (lastTelemetrySnapshot) renderMcqAndBookCharts(lastTelemetrySnapshot);
            if (lastFlashcardSnapshot) renderFlashcardCharts(lastFlashcardSnapshot);
        });
    }

    document.addEventListener('mousemove', (e) => {
        document.querySelectorAll('.feature-card').forEach(card => {
            const rect = card.getBoundingClientRect();
            card.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
            card.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
        });
    });
});