import { auth, db } from './firebase-config.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

function attachDarkMode() {
    const darkModeBtn = document.getElementById('dark-mode-toggle');
    if (darkModeBtn) {
        const icon = darkModeBtn.querySelector('i');
        if (localStorage.getItem('theme') === 'dark') {
            document.documentElement.classList.add('dark-mode');
            if (icon) icon.className = 'fas fa-sun';
        }
        darkModeBtn.addEventListener('click', () => {
            document.documentElement.classList.toggle('dark-mode');
            const isDark = document.documentElement.classList.contains('dark-mode');
            if (icon) icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
        });
    }
}
document.addEventListener('DOMContentLoaded', attachDarkMode);

// ==========================================
// MODALS LOGIC (IMAGE & SHORTCUTS)
// ==========================================
const imgModal = document.createElement('div');
imgModal.className = 'image-modal modal-overlay';
imgModal.innerHTML = `
    <button class="btn" id="img-modal-close" style="position: absolute; top: 24px; right: 24px; z-index: 10001; padding: 8px 16px; box-shadow: 0 4px 12px rgba(0,0,0,0.3);">
        <i class="fas fa-times"></i> <span class="hide-mobile">Close</span>
    </button>
    <img src="" id="img-modal-src">
`;
document.body.appendChild(imgModal);
imgModal.onclick = () => imgModal.classList.remove('active');

const shortcutsModal = document.getElementById('shortcuts-modal');
const shortcutsToggle = document.getElementById('shortcuts-toggle');
const shortcutsClose = document.getElementById('shortcuts-close');

if (shortcutsToggle) shortcutsToggle.onclick = () => shortcutsModal.classList.add('active');
if (shortcutsClose) shortcutsClose.onclick = () => shortcutsModal.classList.remove('active');

window.onclick = (e) => {
    if (e.target === shortcutsModal) shortcutsModal.classList.remove('active');
    if (e.target === imgModal) imgModal.classList.remove('active');
};

let currentUser = null;
let activeDeck = [];
let activeDeckLabel = '';
let currentIndex = 0;
let attemptedCards = {};
let deckCache = {};

// Navigation state
let currentSystem = null;
let currentSystemTitle = null;
let currentSource = null;
let currentSourceTitle = null;
let currentChapter = null;
let returnViewFn = null;

const selectionScreen = document.getElementById('selection-screen');
const trainingScreen = document.getElementById('training-screen');
const deckGrid = document.getElementById('deck-grid');
const quickStudyBar = document.getElementById('quick-study-bar');
const flashcardInner = document.getElementById('flashcard-inner');
const evalControls = document.getElementById('fc-eval-controls');
const prevBtn = document.getElementById('btn-prev-card');
const backBtn = document.getElementById('btn-back');
const centerActions = document.getElementById('fc-center-actions');

// Mapped directly to your exact JSON filenames in Flashcards/
const coreSystems = [
    // Organ Systems
    { id: 'Cardiovascular System', title: 'Cardiovascular', coreFile: 'Cardiovascular System', ankiFile: 'Cardiovascular System Anki' },
    { id: 'Respiratory System', title: 'Respiratory', coreFile: 'Respiratory System', ankiFile: 'Respiratory System Anki' },
    { id: 'Gastrointestinal System', title: 'Gastrointestinal', coreFile: 'Gastrointestinal System', ankiFile: 'Gastrointestinal System Anki' },
    { id: 'hepatopancreaticobiliary System', title: 'Hepatopancreaticobiliary', coreFile: 'hepatopancreaticobiliary System', ankiFile: null },
    { id: 'Renal System', title: 'Renal', coreFile: 'Renal System', ankiFile: 'Renal System Anki' },
    { id: 'Endocrine System', title: 'Endocrinology', coreFile: 'Endocrine System', ankiFile: 'Endocrine System Anki' },
    { id: 'Reproductive System', title: 'Reproductive', coreFile: null, ankiFile: 'Reproductive System Anki' },
    { id: 'Musculoskeletal System', title: 'Musculoskeletal', coreFile: 'Musculoskeletal System', ankiFile: 'Musculoskeletal System Anki' },
    { id: 'Nervous System', title: 'Nervous System', coreFile: 'Nervous System', ankiFile: 'Nervous System Anki' },
    { id: 'Hematological System', title: 'Hematology', coreFile: 'Hematological System', ankiFile: 'Hematological System Anki' },
    { id: 'General Psychiatry', title: 'Psychiatry', coreFile: null, ankiFile: 'General Psychiatry Anki' },

    // Basic Sciences & General Foundations
    { id: 'Gross Anatomy', title: 'Gross Anatomy', coreFile: 'Gross Anatomy', ankiFile: null },
    { id: 'Biochemistry', title: 'Biochemistry', coreFile: 'Biochemistry', ankiFile: 'General Biochemistry Anki' },
    { id: 'General Embryology', title: 'Embryology', coreFile: 'General Embryology', ankiFile: null },
    { id: 'General Histology', title: 'Histology', coreFile: 'General Histology', ankiFile: null },
    { id: 'General Physiology', title: 'Physiology', coreFile: 'General Physiology', ankiFile: null },
    { id: 'General Pathology', title: 'Pathology', coreFile: 'General Pathology', ankiFile: 'General Pathology Anki' },
    { id: 'General Pharmacology', title: 'Pharmacology', coreFile: 'General Pharmacology', ankiFile: 'General Pharmacology Anki' },
    { id: 'General Microbiology', title: 'Microbiology', coreFile: 'General Microbiology', ankiFile: 'General Microbiology Anki' },
    { id: 'General Immunology', title: 'Immunology', coreFile: 'General Immunology', ankiFile: 'General Immunology Anki' },
    { id: 'General Oncology', title: 'Oncology', coreFile: 'General Oncology', ankiFile: null },
    { id: 'Public Health Science', title: 'Public Health Sciences', coreFile: 'Public Health Science', ankiFile: 'Public Health Sciences Anki' }
];

function getSystemConfig(sysId) {
    return coreSystems.find(s => s.id === sysId) || null;
}

deckGrid.onmousemove = e => {
    for (const card of document.getElementsByClassName("bento-card")) {
        const rect = card.getBoundingClientRect(),
              x = e.clientX - rect.left,
              y = e.clientY - rect.top;
        card.style.setProperty("--mouse-x", `${x}px`);
        card.style.setProperty("--mouse-y", `${y}px`);
    }
};

function getLocalStorageKey(uid) {
    return uid ? `edeetos_fc_attempts_${uid}` : 'edeetos_fc_attempts';
}

async function loadUserProgress(user) {
    const userStorageKey = getLocalStorageKey(user.uid);
    const localUserAttempts = JSON.parse(localStorage.getItem(userStorageKey) || '{}');
    const legacyAttempts = JSON.parse(localStorage.getItem('edeetos_fc_attempts') || '{}');
    let merged = { ...legacyAttempts, ...localUserAttempts };

    try {
        const progressRef = doc(db, 'users', user.uid, 'flashcards', 'progress');
        const snap = await getDoc(progressRef);
        const cloudAttempts = snap.exists() && snap.data().attemptedCards ? snap.data().attemptedCards : {};

        merged = { ...merged, ...cloudAttempts };
        attemptedCards = merged;
        localStorage.setItem(userStorageKey, JSON.stringify(attemptedCards));

        const hasUnsyncedLocal = Object.keys(merged).some(id => !cloudAttempts[id]);
        if (hasUnsyncedLocal) {
            await setDoc(progressRef, {
                attemptedCards: merged,
                totalSolved: Object.keys(merged).length,
                updatedAt: serverTimestamp()
            }, { merge: true });
        }
    } catch (err) {
        console.error('Failed to load flashcard progress from Firestore:', err);
        attemptedCards = merged;
    }
}

function tagCards(cards, isAnki) {
    return cards.map(c => ({ ...c, _isAnki: isAnki }));
}

async function prefetchAllDecks() {
    const fetchPromises = [];
    coreSystems.forEach(sys => {
        if (sys.coreFile) {
            fetchPromises.push(
                fetch(`Flashcards/${sys.coreFile}.json`)
                    .then(res => res.ok ? res.json() : null)
                    .then(data => { if (data) deckCache[sys.coreFile] = tagCards(data, false); })
                    .catch(() => {})
            );
        }
        if (sys.ankiFile) {
            fetchPromises.push(
                fetch(`Flashcards/${sys.ankiFile}.json`)
                    .then(res => res.ok ? res.json() : null)
                    .then(data => { if (data) deckCache[sys.ankiFile] = tagCards(data, true); })
                    .catch(() => {})
            );
        }
    });
    await Promise.all(fetchPromises);
    buildSystemSelection();
}

onAuthStateChanged(auth, async (user) => {
    if (user) {
        currentUser = user;
        buildSystemSelection();
        await Promise.all([
            loadUserProgress(user),
            prefetchAllDecks()
        ]);
        buildSystemSelection();
    } else {
        window.location.href = 'login.html';
    }
});

function getCardId(card) {
    if (card.FlashcardID) return String(card.FlashcardID);
    if (card.id) return String(card.id);
    if (card.QuestionID) return String(card.QuestionID);
    const str = (card.Stem || "") + (card.Answer || "");
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = Math.imul(31, hash) + str.charCodeAt(i) | 0;
    return "fc_" + hash;
}

async function markCardAttempted(card) {
    const id = getCardId(card);
    if (!attemptedCards[id]) {
        attemptedCards[id] = true;

        if (currentUser) {
            localStorage.setItem(getLocalStorageKey(currentUser.uid), JSON.stringify(attemptedCards));
            try {
                const progressRef = doc(db, 'users', currentUser.uid, 'flashcards', 'progress');
                await setDoc(progressRef, {
                    attemptedCards: { [id]: true },
                    totalSolved: Object.keys(attemptedCards).length,
                    updatedAt: serverTimestamp()
                }, { merge: true });
            } catch (err) {
                console.error('Failed to save flashcard progress to Firestore:', err);
            }
        } else {
            localStorage.setItem('edeetos_fc_attempts', JSON.stringify(attemptedCards));
        }
    }
}

function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function hideQuickStudyBar() {
    quickStudyBar.style.display = 'none';
    quickStudyBar.innerHTML = '';
}

function renderQuickStudyBar(poolCards, scopeLabel, backCallback, sourcePools = null) {
    let activeKey = 'both';

    const getActivePool = () => {
        if (!sourcePools) return poolCards || [];
        return sourcePools[activeKey] || [];
    };

    const getActiveLabel = () => {
        if (!sourcePools) return scopeLabel;
        if (activeKey === 'edeetos') return `${scopeLabel} (Core Deck)`;
        if (activeKey === 'community') return `${scopeLabel} (Rapid Recall)`;
        return `${scopeLabel} (Both Decks)`;
    };

    const initialPool = getActivePool();
    if (!initialPool || initialPool.length === 0) {
        hideQuickStudyBar();
        return;
    }

    const showFilter = sourcePools && sourcePools.edeetos.length > 0 && sourcePools.community.length > 0;

    quickStudyBar.style.display = 'flex';
    quickStudyBar.innerHTML = `
        <div class="quick-study-info">
            <div class="quick-study-title" id="qs-title"></div>
            <div class="quick-study-meta" id="qs-meta"></div>
            ${showFilter ? `
                <div class="source-filter-group" id="qs-source-filter">
                    <button type="button" class="filter-pill active" data-source="both">Both</button>
                    <button type="button" class="filter-pill" data-source="edeetos">Core</button>
                    <button type="button" class="filter-pill" data-source="community">Rapid Recall</button>
                </div>
            ` : ''}
        </div>
        <div class="quick-study-actions">
            <button id="btn-full-deck" class="btn btn-primary"></button>
            <div class="random-mix-box">
                <label for="random-count-input">Random:</label>
                <input type="number" id="random-count-input" class="random-count-input" min="1">
                <button id="btn-random-deck" class="btn btn-secondary">
                    <i class="fas fa-shuffle"></i> Start
                </button>
            </div>
        </div>
    `;

    const titleEl = document.getElementById('qs-title');
    const metaEl = document.getElementById('qs-meta');
    const fullBtn = document.getElementById('btn-full-deck');
    const randomInput = document.getElementById('random-count-input');

    const syncBarState = () => {
        const pool = getActivePool();
        const total = pool.length;
        const attempted = pool.filter(c => attemptedCards[getCardId(c)]).length;

        titleEl.textContent = `Study ${getActiveLabel()}`;
        metaEl.textContent = `${attempted} / ${total} completed`;
        fullBtn.innerHTML = `<i class="fas fa-layer-group"></i> Full Deck (${total})`;

        randomInput.max = total;
        const currentVal = parseInt(randomInput.value, 10);
        if (isNaN(currentVal) || currentVal < 1 || currentVal > total) {
            randomInput.value = Math.min(20, total);
        }
    };

    syncBarState();

    if (showFilter) {
        const pills = document.querySelectorAll('#qs-source-filter .filter-pill');
        pills.forEach(pill => {
            pill.onclick = () => {
                pills.forEach(p => p.classList.remove('active'));
                pill.classList.add('active');
                activeKey = pill.dataset.source;
                syncBarState();
            };
        });
    }

    fullBtn.onclick = () => {
        launchFlashcards(getActivePool(), getActiveLabel(), backCallback, false);
    };

    const startRandom = () => {
        const pool = getActivePool();
        const total = pool.length;
        let count = parseInt(randomInput.value, 10);
        if (isNaN(count) || count < 1) count = 1;
        if (count > total) count = total;
        const subset = shuffleArray(pool).slice(0, count);
        launchFlashcards(subset, `${getActiveLabel()} (${count} Random)`, backCallback, true);
    };

    document.getElementById('btn-random-deck').onclick = startRandom;
    randomInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            startRandom();
        }
    });
}


// ==========================================
// LEVEL 1: MEDICAL SYSTEMS
// ==========================================
function buildSystemSelection() {
    currentSystem = null;
    currentSystemTitle = null;
    currentSource = null;
    currentSourceTitle = null;
    currentChapter = null;
    document.body.classList.remove('training-active');

    document.getElementById('selection-title').textContent = "Select a System";
    document.getElementById('selection-subtitle').textContent = "Choose a medical system or subject to begin reviewing.";
    backBtn.style.display = 'none';
    hideQuickStudyBar();
    deckGrid.innerHTML = '';

    coreSystems.forEach(system => {
        let totalQs = 0; let attemptedQs = 0; let loadedDecks = 0;
        [system.coreFile, system.ankiFile].forEach(fileName => {
            if (fileName && deckCache[fileName]) {
                loadedDecks++;
                totalQs += deckCache[fileName].length;
                attemptedQs += deckCache[fileName].filter(c => attemptedCards[getCardId(c)]).length;
            }
        });
        let percent = totalQs > 0 ? Math.round((attemptedQs / totalQs) * 100) : 0;
        let metaText = loadedDecks > 0 ? `${attemptedQs} / ${totalQs}` : 'Loading...';

        const cardEl = document.createElement('div');
        cardEl.className = 'bento-card';
        cardEl.onclick = () => buildSourceSelection(system.id, system.title);
        cardEl.innerHTML = `
            <div class="bento-content">
                <div class="card-header"><h3 class="card-title">${system.title}</h3><span class="meta-text">${metaText}</span></div>
                <div class="progress-track"><div class="progress-fill" style="width: ${percent}%; ${loadedDecks === 0 ? 'background:transparent;' : ''}"></div></div>
            </div>`;
        deckGrid.appendChild(cardEl);
    });
}

// ==========================================
// LEVEL 2: DECK SOURCE (CORE DECK vs RAPID RECALL) + FULL SYSTEM STUDY
// ==========================================
function buildSourceSelection(sysId, sysTitle) {
    currentSystem = sysId;
    currentSystemTitle = sysTitle;
    currentSource = null;
    currentSourceTitle = null;
    currentChapter = null;

    const sysConfig = getSystemConfig(sysId);
    const coreKey = sysConfig ? sysConfig.coreFile : sysId;
    const ankiKey = sysConfig ? sysConfig.ankiFile : `${sysId} Anki`;

    document.getElementById('selection-title').textContent = sysTitle;
    document.getElementById('selection-subtitle').textContent = "Run the full system, randomize by deck, or open a deck below.";
    backBtn.style.display = 'inline-flex';
    backBtn.onclick = buildSystemSelection;
    deckGrid.innerHTML = '';

    const edeetosCards = (coreKey && deckCache[coreKey]) ? deckCache[coreKey] : [];
    const communityCards = (ankiKey && deckCache[ankiKey]) ? deckCache[ankiKey] : [];
    const allSystemCards = [...edeetosCards, ...communityCards];

    renderQuickStudyBar(
        allSystemCards,
        sysTitle,
        () => buildSourceSelection(sysId, sysTitle),
        {
            both: allSystemCards,
            edeetos: edeetosCards,
            community: communityCards
        }
    );

    const sources = [];
    if (coreKey) sources.push({ id: coreKey, title: 'Core Deck', isAnki: false });
    if (ankiKey) sources.push({ id: ankiKey, title: 'Rapid Recall', isAnki: true });

    sources.forEach(src => {
        const isLoaded = !!deckCache[src.id];
        if (!isLoaded) return;

        let totalQs = deckCache[src.id].length;
        let attemptedQs = deckCache[src.id].filter(c => attemptedCards[getCardId(c)]).length;
        let percent = totalQs > 0 ? Math.round((attemptedQs / totalQs) * 100) : 0;

        const cardEl = document.createElement('div');
        cardEl.className = 'bento-card';
        cardEl.onclick = () => buildChapterSelection(src.id, `${sysTitle} > ${src.title}`, src.isAnki);
        cardEl.innerHTML = `
            <div class="bento-content">
                <div class="card-header"><h3 class="card-title" style="font-size: 1.1rem;">${src.title}</h3><span class="meta-text">${attemptedQs}/${totalQs}</span></div>
                <div class="progress-track"><div class="progress-fill" style="width: ${percent}%;"></div></div>
            </div>`;
        deckGrid.appendChild(cardEl);
    });
}

// ==========================================
// LEVEL 3: CHAPTERS + FULL DECK STUDY
// ==========================================
function buildChapterSelection(sourceId, displayTitle, isAnki = false) {
    currentSource = sourceId;
    currentSourceTitle = displayTitle;
    currentChapter = null;

    if (!deckCache[sourceId]) {
        hideQuickStudyBar();
        deckGrid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted);">Downloading data...</div>`;
        fetch(`Flashcards/${sourceId}.json`)
            .then(res => { if (!res.ok) throw new Error(); return res.json(); })
            .then(data => {
                deckCache[sourceId] = tagCards(data, isAnki || sourceId.includes('Anki'));
                renderChapters(sourceId, displayTitle);
            })
            .catch(() => {
                alert(`Could not load ${displayTitle}`);
                buildSourceSelection(currentSystem, currentSystemTitle);
            });
        return;
    }
    renderChapters(sourceId, displayTitle);
}

function renderChapters(sourceId, displayTitle) {
    document.getElementById('selection-title').textContent = displayTitle;
    document.getElementById('selection-subtitle').textContent = "Select a chapter or study the full deck.";
    backBtn.style.display = 'inline-flex';
    backBtn.onclick = () => buildSourceSelection(currentSystem, currentSystemTitle);
    deckGrid.innerHTML = '';

    const fullDeck = deckCache[sourceId] || [];
    renderQuickStudyBar(fullDeck, displayTitle, () => renderChapters(sourceId, displayTitle));

    const chaptersMap = {};
    fullDeck.forEach(card => {
        const chapterName = (card.Chapter && card.Chapter.trim()) ? card.Chapter.trim() : 'General';
        if (!chaptersMap[chapterName]) chaptersMap[chapterName] = [];
        chaptersMap[chapterName].push(card);
    });

    Object.keys(chaptersMap).sort().forEach(chapterName => {
        const chapterCards = chaptersMap[chapterName];
        const cTotal = chapterCards.length;
        const cAttempted = chapterCards.filter(c => attemptedCards[getCardId(c)]).length;
        const cPercent = cTotal > 0 ? Math.round((cAttempted / cTotal) * 100) : 0;

        const cardEl = document.createElement('div');
        cardEl.className = 'bento-card';
        cardEl.onclick = () => renderTopics(chapterName, chapterCards);
        cardEl.innerHTML = `
            <div class="bento-content">
                <div class="card-header"><h3 class="card-title" style="font-size: 1.1rem;">${chapterName}</h3><span class="meta-text">${cAttempted}/${cTotal}</span></div>
                <div class="progress-track"><div class="progress-fill" style="width: ${cPercent}%;"></div></div>
            </div>`;
        deckGrid.appendChild(cardEl);
    });
}

// ==========================================
// LEVEL 4: TOPICS + FULL CHAPTER STUDY
// ==========================================
function renderTopics(chapterName, chapterCards) {
    currentChapter = chapterName;

    const hasNamedTopics = chapterCards.some(c => c.Topic && c.Topic.trim() !== '');
    if (!hasNamedTopics) {
        launchFlashcards(
            chapterCards,
            `${currentSourceTitle} > ${chapterName}`,
            () => renderChapters(currentSource, currentSourceTitle),
            false
        );
        return;
    }

    const chapterTitle = `${currentSourceTitle} > ${chapterName}`;
    document.getElementById('selection-title').textContent = chapterTitle;
    document.getElementById('selection-subtitle').textContent = "Select a specific topic or study the full chapter.";
    backBtn.style.display = 'inline-flex';
    backBtn.onclick = () => renderChapters(currentSource, currentSourceTitle);
    deckGrid.innerHTML = '';

    renderQuickStudyBar(chapterCards, chapterName, () => renderTopics(chapterName, chapterCards));

    const topicsMap = {};
    chapterCards.forEach(card => {
        const topicName = (card.Topic && card.Topic.trim()) ? card.Topic.trim() : 'General';
        if (!topicsMap[topicName]) topicsMap[topicName] = [];
        topicsMap[topicName].push(card);
    });

    Object.keys(topicsMap).sort().forEach(topicName => {
        const topicCards = topicsMap[topicName];
        const tTotal = topicCards.length;
        const tAttempted = topicCards.filter(c => attemptedCards[getCardId(c)]).length;
        const tPercent = tTotal > 0 ? Math.round((tAttempted / tTotal) * 100) : 0;

        const cardEl = document.createElement('div');
        cardEl.className = 'bento-card';
        cardEl.onclick = () => launchFlashcards(
            topicCards,
            `${chapterTitle} > ${topicName}`,
            () => renderTopics(chapterName, chapterCards),
            false
        );
        cardEl.innerHTML = `
            <div class="bento-content">
                <div class="card-header"><h3 class="card-title" style="font-size: 1.05rem;">${topicName}</h3><span class="meta-text">${tAttempted}/${tTotal}</span></div>
                <div class="progress-track"><div class="progress-fill" style="width: ${tPercent}%;"></div></div>
            </div>`;
        deckGrid.appendChild(cardEl);
    });
}

// ==========================================
// TRAINING ENGINE
// ==========================================
function launchFlashcards(cardsArray, label, backCallback, isRandomized = false) {
    if (!cardsArray || cardsArray.length === 0) return;

    activeDeck = [...cardsArray];
    activeDeckLabel = label;
    returnViewFn = backCallback || buildSystemSelection;
    document.body.classList.add('training-active');

    if (isRandomized) {
        currentIndex = 0;
    } else {
        const firstUnattempted = activeDeck.findIndex(c => !attemptedCards[getCardId(c)]);
        currentIndex = firstUnattempted !== -1 ? firstUnattempted : 0;
    }

    selectionScreen.style.display = 'none';
    trainingScreen.style.display = 'flex';
    renderCard();
}

function renderCard() {
    const card = activeDeck[currentIndex];
    const isAnkiMode = !!card._isAnki;

    const fcContainer = document.getElementById('flashcard-container');
    fcContainer.className = isAnkiMode ? 'fc-perspective mode-inline' : 'fc-perspective mode-3d';

    flashcardInner.classList.remove('flipped');
    evalControls.style.display = 'none';
    centerActions.style.display = 'none';
    centerActions.innerHTML = '';
    prevBtn.style.visibility = currentIndex > 0 ? 'visible' : 'hidden';

    document.getElementById('fc-jump-input').value = currentIndex + 1;
    document.getElementById('fc-progress-total').textContent = `of ${activeDeck.length}`;

    const metaParts = [
        card.System || currentSystemTitle || 'System',
        card.Chapter,
        card.Topic
    ].filter(p => p && p.trim() !== '');
    document.getElementById('fc-meta-front').textContent = metaParts.join(' > ');
    document.getElementById('fc-meta-back').textContent = `VERIFIED ANSWER`;

    const stemText = card.Stem || "No question provided.";
    const answerText = card.Answer || "No answer provided.";

    const safeStem = document.createElement('div');
    safeStem.textContent = stemText;
    if (isAnkiMode) {
        safeStem.innerHTML = safeStem.innerHTML.replace(/________/g, '<span class="cloze-blank">________</span>');
    }
    document.getElementById('fc-stem').innerHTML = safeStem.innerHTML;

    const backAnswerContainer = document.getElementById('fc-answer');
    let explanation = '';

    if (isAnkiMode) {
        const parts = answerText.split('--- Explanation ---');
        const coreAns = parts[0].trim();
        explanation = parts[1] ? parts[1].trim() : '';

        const safeCoreDiv = document.createElement('div');
        safeCoreDiv.textContent = coreAns;
        backAnswerContainer.innerHTML = safeCoreDiv.innerHTML.replace(/\[(.*?)\]/g, '<strong class="revealed-cloze">$1</strong>');
    } else {
        const tempDiv2 = document.createElement('div');
        tempDiv2.textContent = answerText;
        backAnswerContainer.innerHTML = tempDiv2.innerHTML.replace(/\n/g, '<br>');
    }

    if (explanation) {
        const expDiv = document.createElement('div');
        expDiv.className = 'extra-content';
        expDiv.id = 'fc-extra-content';
        const safeExp = document.createElement('div');
        safeExp.textContent = explanation;
        expDiv.innerHTML = safeExp.innerHTML.replace(/\n/g, '<br>');
        expDiv.style.display = 'none';
        backAnswerContainer.appendChild(expDiv);

        const detailsBtn = document.createElement('button');
        detailsBtn.className = 'btn btn-secondary reveal-only';
        detailsBtn.id = 'btn-view-details';
        detailsBtn.style.display = 'none';
        detailsBtn.innerHTML = '<i class="fas fa-align-left"></i> <span class="hide-mobile">Details</span>';
        detailsBtn.onclick = (ev) => {
            ev.stopPropagation();
            if (expDiv.style.display === 'none') {
                expDiv.style.display = 'block';
                detailsBtn.innerHTML = '<i class="fas fa-eye-slash"></i> <span class="hide-mobile">Hide</span>';
            } else {
                expDiv.style.display = 'none';
                detailsBtn.innerHTML = '<i class="fas fa-align-left"></i> <span class="hide-mobile">Details</span>';
            }
        };
        centerActions.appendChild(detailsBtn);
    }

    if (card.Image && card.Image.trim() !== "") {
        const imgList = card.Image.split(',').map(s => s.trim()).filter(Boolean);
        const showFirstBeforeReveal = isAnkiMode && imgList.length >= 2;

        imgList.forEach((imgFile, idx) => {
            const imgSrc = isAnkiMode ? `Flashcards/AnkiImages/${imgFile}` : imgFile;
            const imgBtn = document.createElement('button');
            imgBtn.className = 'btn btn-secondary';
            if (idx === 0) imgBtn.id = 'btn-view-image';

            if (showFirstBeforeReveal && idx === 0) {
                centerActions.style.display = 'flex';
            } else {
                imgBtn.classList.add('reveal-only');
                imgBtn.style.display = 'none';
            }

            const label = imgList.length > 1 ? `Image ${idx + 1}` : 'Image';
            imgBtn.innerHTML = `<i class="fas fa-image"></i> <span class="hide-mobile">${label}</span>`;
            imgBtn.onclick = (ev) => {
                ev.stopPropagation();
                document.getElementById('img-modal-src').src = imgSrc;
                imgModal.classList.add('active');
            };
            centerActions.appendChild(imgBtn);
        });
    }

    const trickContainer = document.getElementById('fc-trick');
    if (card.Trick && card.Trick.trim() !== "") {
        trickContainer.textContent = "";
        const strongTag = document.createElement('strong');
        strongTag.textContent = "Trick: ";
        trickContainer.appendChild(strongTag);
        trickContainer.appendChild(document.createTextNode(card.Trick));
        trickContainer.style.display = 'block';
    } else {
        trickContainer.style.display = 'none';
    }
}

document.getElementById('flashcard-container').onclick = () => {
    if (!flashcardInner.classList.contains('flipped')) {
        flashcardInner.classList.add('flipped');
        evalControls.style.display = 'flex';
        centerActions.querySelectorAll('.reveal-only').forEach(btn => {
            btn.style.display = 'inline-flex';
        });
        if (centerActions.children.length > 0) {
            centerActions.style.display = 'flex';
        }
    }
};

document.getElementById('btn-back-decks').onclick = () => {
    document.body.classList.remove('training-active');
    trainingScreen.style.display = 'none';
    selectionScreen.style.display = 'block';
    if (typeof returnViewFn === 'function') {
        returnViewFn();
    } else {
        buildSystemSelection();
    }
};

prevBtn.onclick = (e) => {
    e.stopPropagation();
    if (currentIndex > 0) {
        flashcardInner.classList.remove('flipped');
        evalControls.style.display = 'none';
        centerActions.style.display = 'none';
        setTimeout(() => { currentIndex--; renderCard(); }, 150);
    }
};

document.getElementById('btn-eval-easy').onclick = (e) => {
    e.stopPropagation();
    markCardAttempted(activeDeck[currentIndex]);
    moveToNextCard();
};

document.getElementById('btn-eval-hard').onclick = (e) => {
    e.stopPropagation();
    activeDeck.push(activeDeck[currentIndex]);
    moveToNextCard();
};

function moveToNextCard() {
    if (currentIndex < activeDeck.length - 1) {
        flashcardInner.classList.remove('flipped');
        evalControls.style.display = 'none';
        centerActions.style.display = 'none';
        setTimeout(() => { currentIndex++; renderCard(); }, 150);
    } else {
        alert("You have completed this section.");
        document.getElementById('btn-back-decks').click();
    }
}

// KEYBOARD SHORTCUTS
document.addEventListener('keydown', (e) => {
    if (imgModal.classList.contains('active')) {
        if (e.key === 'Escape') imgModal.classList.remove('active');
        return;
    }
    if (shortcutsModal.classList.contains('active')) {
        if (e.key === 'Escape') shortcutsModal.classList.remove('active');
        return;
    }

    if (trainingScreen.style.display === 'flex' || trainingScreen.style.display === 'block') {
        if (e.target.tagName === 'INPUT') return;

        const isRevealed = flashcardInner.classList.contains('flipped');

        if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            if (!isRevealed) document.getElementById('flashcard-container').click();
        }

        if (isRevealed) {
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                document.getElementById('btn-eval-easy').click();
            }
            if (e.key.toLowerCase() === 'r') {
                e.preventDefault();
                document.getElementById('btn-eval-hard').click();
            }
            if (e.key.toLowerCase() === 'd') {
                e.preventDefault();
                const viewDetailsBtn = document.getElementById('btn-view-details');
                if (viewDetailsBtn) viewDetailsBtn.click();
            }
        }

        if (e.key.toLowerCase() === 'i') {
            const viewImgBtn = document.getElementById('btn-view-image');
            if (viewImgBtn && viewImgBtn.style.display !== 'none') {
                e.preventDefault();
                viewImgBtn.click();
            }
        }

        if (e.key === 'ArrowLeft' && currentIndex > 0) {
            e.preventDefault();
            prevBtn.click();
        }
    }
});

const jumpInput = document.getElementById('fc-jump-input');
function executeJump() {
    let val = parseInt(jumpInput.value, 10);
    if (isNaN(val) || val < 1) val = 1;
    if (val > activeDeck.length) val = activeDeck.length;
    currentIndex = val - 1;
    flashcardInner.classList.remove('flipped');
    evalControls.style.display = 'none';
    centerActions.style.display = 'none';
    setTimeout(renderCard, 150);
}

jumpInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        jumpInput.blur();
        executeJump();
    }
});
document.getElementById('btn-jump').addEventListener('click', executeJump);