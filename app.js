import { initializeApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, collection, addDoc, getDocs, updateDoc, deleteDoc, doc, query, where, setDoc, getDoc, limit, startAfter, getCountFromServer, arrayUnion, writeBatch, increment } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-storage.js";
import { getMessaging, getToken, onMessage } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-messaging.js";
import { analizarComprobantePago } from "./ocr-comprobantes.js?v=2";

const firebaseConfig = {
    apiKey: "AIzaSyAUKSeBHdB9An-01RdHx_vYg8yq3UY-bzw",
    authDomain: "dashboard-streaming-akaza.firebaseapp.com",
    projectId: "dashboard-streaming-akaza",
    storageBucket: "dashboard-streaming-akaza.firebasestorage.app",
    messagingSenderId: "143744610768",
    appId: "1:143744610768:web:f522c5dda22d24f1bcc9d5"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(console.error);
const db = getFirestore(app);
const storage = getStorage(app);
const messaging = getMessaging(app);
const googleProvider = new GoogleAuthProvider();

let currentUser = null; let currentUserData = null; let clients = []; let editingClientId = null;
let currentManageUserId = null;
let multiAccData = {};
let currentActiveTab = '';
window.getDefaultAccData = () => ({ email: '', password: '', profile: '', pin: '', units: 1, months: 1, deviceName: '', deviceType: '', saleType: 'Perfil', inventoryId: null });
let globalCurrency = "S/";
let lastVisibleDoc = null;
let editingNewsId = null;
let editingNewsOldImg = null;

const macPalette = ['#FF2D55', '#5856D6', '#FF9500', '#34C759', '#007AFF', '#AF52DE', '#FF3B30', '#FFCC00', '#5AC8FA'];
const getCurrencyForCountry = (country) => {
    const dict = {
        "Perú": "S/",
        "Colombia": "COP $",
        "México": "MXN $",
        "Argentina": "ARS $",
        "Chile": "CLP $",
        "Ecuador": "$", // Dolarizado
        "Bolivia": "Bs.",
        "Venezuela": "Bs.",
        "Paraguay": "Gs.",
        "Uruguay": "$U",
        "España": "€",
        "Costa Rica": "₡",
        "Panamá": "B/.", // O $
        "República Dominicana": "RD$",
        "Guatemala": "Q",
        "Honduras": "L",
        "El Salvador": "$", // Dolarizado
        "Nicaragua": "C$",
        "Puerto Rico": "$",
        "Cuba": "CUP $"
    };
    return dict[country] || "USD $"; // Por defecto USD si es "Otro País"
};
const updateThemeIcon = () => {
    const isDark = document.body.classList.contains('dark-mode');
    document.querySelectorAll('.theme-toggle').forEach(btn => {
        btn.innerHTML = isDark ? "<i class='bx bx-sun'></i> Modo claro" : "<i class='bx bx-moon'></i> Modo oscuro";
    });
};
if (localStorage.getItem('darkMode') === 'true') document.body.classList.add('dark-mode'); updateThemeIcon();
window.toggleTheme = () => {
    document.body.classList.toggle('dark-mode');
    localStorage.setItem('darkMode', document.body.classList.contains('dark-mode'));
    updateThemeIcon();

    // Si los gráficos están abiertos, los repintamos con el nuevo tema
    if (document.getElementById('analyticsSection') && document.getElementById('analyticsSection').style.display === 'flex') {
        if (typeof window.toggleStats === 'function') window.toggleStats(true);
    }
};
// --- MOTOR LIGERO DE EFECTOS DE SONIDO DEL PANEL (WEB AUDIO API) ---
const AGC_SOUND_STORAGE_KEY = 'agc_sound_enabled';
let _agcAudioCtx = null;
let _agcLastSoundAt = 0;
let _lastKnownPendingOrdersCount = null;

window.isSoundEnabled = () => {
    try {
        return localStorage.getItem(AGC_SOUND_STORAGE_KEY) !== 'false';
    } catch (_) {
        return true;
    }
};

const isPanelSoundContextAllowed = () => {
    try {
        if (!document.body.classList.contains('logged-in')) return false;
        const publicIds = ['publicStoreView', 'clientPortalView', 'publicPlanesView', 'publicReferencesView', 'publicCodesView'];
        for (const id of publicIds) {
            const el = document.getElementById(id);
            if (el && el.style.display && el.style.display !== 'none') return false;
        }
        return true;
    } catch (_) {
        return false;
    }
};

const getOrCreatePanelAudioCtx = () => {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!_agcAudioCtx) {
        _agcAudioCtx = new AudioCtx();
    }
    if (_agcAudioCtx.state === 'suspended') {
        _agcAudioCtx.resume().catch(() => { });
    }
    return _agcAudioCtx;
};

const unlockPanelAudioOnGesture = () => {
    try {
        if (!window.isSoundEnabled() || !isPanelSoundContextAllowed()) return;
        getOrCreatePanelAudioCtx();
    } catch (_) { }
};

if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlockPanelAudioOnGesture, { passive: true });
    window.addEventListener('keydown', unlockPanelAudioOnGesture, { passive: true });
}

window.updateSoundToggleUI = () => {
    const enabled = window.isSoundEnabled();
    const iconClass = enabled ? 'bx bx-volume-full' : 'bx bx-volume-mute';

    const toggleEl = document.getElementById('soundEffectsToggle');
    if (toggleEl) {
        toggleEl.checked = enabled;
        const cardEl = toggleEl.closest('.profile-sound-card');
        if (cardEl) cardEl.classList.toggle('is-muted', !enabled);
    }

    const profIcon = document.getElementById('soundIconProfile');
    const profLabel = document.getElementById('soundLabelProfile');
    if (profIcon) profIcon.className = iconClass;
    if (profLabel) profLabel.textContent = enabled ? 'Activados' : 'Silenciados';
};

window.playAgcSound = (type = 'save', opts = {}) => {
    try {
        if (!opts.force && !window.isSoundEnabled()) return false;
        if (!opts.force && !isPanelSoundContextAllowed()) return false;

        const nowMs = Date.now();
        if (!opts.force && nowMs - _agcLastSoundAt < 120) return false;
        _agcLastSoundAt = nowMs;

        const ctx = getOrCreatePanelAudioCtx();
        if (!ctx) return false;

        const scheduleTone = (freq, startOffset, duration, wave = 'sine', peakGain = 0.14, endFreq = null) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const t0 = ctx.currentTime + startOffset;
            const tEnd = t0 + duration;

            osc.type = wave;
            osc.frequency.setValueAtTime(freq, t0);
            if (endFreq && endFreq !== freq) {
                osc.frequency.exponentialRampToValueAtTime(endFreq, tEnd);
            }

            gain.gain.setValueAtTime(0.0001, t0);
            gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t0);
            osc.stop(tEnd + 0.015);
        };

        if (type === 'sale') {
            // Doble campanita suave (C6 -> E6)
            scheduleTone(1046.5, 0.00, 0.22, 'sine', 0.16);
            scheduleTone(1318.5, 0.095, 0.30, 'sine', 0.18);
            scheduleTone(2093.0, 0.095, 0.18, 'triangle', 0.045);
        } else if (type === 'renew') {
            // Acorde / tono ascendente suave (E5 -> G#5 -> B5)
            scheduleTone(659.25, 0.00, 0.15, 'sine', 0.14);
            scheduleTone(830.61, 0.07, 0.17, 'sine', 0.16);
            scheduleTone(987.77, 0.14, 0.24, 'sine', 0.18);
        } else if (type === 'sweep') {
            // Sonido clásico de escoba barriendo (ruido blanco filtrado bandpass + highpass, caída rápida ~180ms)
            const duration = 0.185;
            const sampleRate = ctx.sampleRate || 44100;
            const frameCount = Math.max(1, Math.floor(sampleRate * duration));
            const noiseBuffer = ctx.createBuffer(1, frameCount, sampleRate);
            const channelData = noiseBuffer.getChannelData(0);
            for (let i = 0; i < frameCount; i++) {
                channelData[i] = (Math.random() * 2 - 1);
            }

            const noiseSource = ctx.createBufferSource();
            noiseSource.buffer = noiseBuffer;

            const highpass = ctx.createBiquadFilter();
            highpass.type = 'highpass';
            highpass.frequency.setValueAtTime(480, ctx.currentTime);

            const bandpass = ctx.createBiquadFilter();
            bandpass.type = 'bandpass';
            bandpass.Q.setValueAtTime(1.5, ctx.currentTime);
            bandpass.frequency.setValueAtTime(2400, ctx.currentTime);
            bandpass.frequency.exponentialRampToValueAtTime(680, ctx.currentTime + duration);

            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0.0001, ctx.currentTime);
            gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

            noiseSource.connect(highpass);
            highpass.connect(bandpass);
            bandpass.connect(gain);
            gain.connect(ctx.destination);

            noiseSource.start(ctx.currentTime);
            noiseSource.stop(ctx.currentTime + duration + 0.01);
        } else if (type === 'alert') {
            // Tono grave breve y suave (D4 -> A3)
            scheduleTone(293.66, 0.00, 0.12, 'triangle', 0.15);
            scheduleTone(220.00, 0.11, 0.16, 'triangle', 0.14);
        } else {
            // 'save': clic/pop muy sutil
            scheduleTone(520, 0.00, 0.06, 'sine', 0.12, 780);
        }
        return true;
    } catch (_) {
        return false;
    }
};
window.playSound = window.playAgcSound;

window.toggleSoundEnabled = (forcedState) => {
    const nextEnabled = typeof forcedState === 'boolean' ? forcedState : !window.isSoundEnabled();
    try {
        localStorage.setItem(AGC_SOUND_STORAGE_KEY, nextEnabled ? 'true' : 'false');
    } catch (_) { }
    window.updateSoundToggleUI();
    if (nextEnabled) {
        window.playAgcSound('save', { force: true });
        window.showNotification("🔊 Sonidos del panel activados.");
    } else {
        window.showNotification("🔇 Sonidos del panel silenciados.");
    }
};

window.updateSoundToggleUI();

window.showNotification = (msg) => {
    const t = document.getElementById('toast');
    if (t) {
        t.textContent = msg;
        t.classList.add('show');
        setTimeout(() => t.classList.remove('show'), 5000);
    }
    const text = String(msg || '').trim();
    if (/^(⚠️|❌|🚨|Error\b)/i.test(text)) {
        window.playAgcSound('alert');
    }
};

/* --- HELPERS CENTRALIZADOS DE ALIAS, URLS Y VARIABLES AUTO-WA --- */
window.normalizeStoreAlias = (raw) => {
    if (!raw) return '';
    return String(raw)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
};

window.getAliasOrUid = (userData = currentUserData, uid = currentUser?.uid) => {
    const normalized = window.normalizeStoreAlias(userData?.storeAlias);
    return normalized || uid || userData?.uid || '';
};

// Base limpia sin /index.html ni barras duplicadas: https://panelagc.com
window.getCleanBaseUrl = () => {
    return (window.location.origin + window.location.pathname)
        .replace(/\/index\.html$/i, '')
        .replace(/\/+$/, '');
};

window.getStoreUrl = (userData = currentUserData, uid = currentUser?.uid) => {
    const alias = window.getAliasOrUid(userData, uid);
    return `${window.getCleanBaseUrl()}/?tienda=${alias}`;
};

window.getPortalUrl = (userData = currentUserData, uid = currentUser?.uid) => {
    const alias = window.getAliasOrUid(userData, uid);
    return `${window.getCleanBaseUrl()}/?portal=${alias}`;
};

window.getCodesUrl = (userData = currentUserData, uid = currentUser?.uid) => {
    const alias = window.getAliasOrUid(userData, uid);
    return `${window.getCleanBaseUrl()}/?codigos=${alias}`;
};

window.syncDynamicLinksUI = () => {
    const storeInput = document.getElementById('storeLinkInput');
    if (storeInput) storeInput.value = window.getStoreUrl();
    const portalInput = document.getElementById('globalPortalUrlInput');
    if (portalInput) portalInput.value = window.getPortalUrl();
    const codesInput = document.getElementById('publicCodesUrlInput');
    if (codesInput) codesInput.value = window.getCodesUrl();
};

window.updateAliasPreviewUI = (rawVal) => {
    const storePreview = document.getElementById('aliasPreviewStore');
    const portalPreview = document.getElementById('aliasPreviewPortal');
    if (!storePreview && !portalPreview) return;

    const inputVal = rawVal !== undefined
        ? rawVal
        : (document.getElementById('editProfileAlias')?.value ?? currentUserData?.storeAlias ?? '');
    const normalized = window.normalizeStoreAlias(inputVal);
    const effectiveAlias = normalized || currentUser?.uid || 'tu-alias';
    const baseUrl = window.getCleanBaseUrl();

    if (storePreview) storePreview.textContent = `${baseUrl}/?tienda=${effectiveAlias}`;
    if (portalPreview) portalPreview.textContent = `${baseUrl}/?portal=${effectiveAlias}`;
};

window.resolveUserByAliasOrUid = async (rawParam) => {
    const rawTrimmed = String(rawParam || '').trim();
    if (!rawTrimmed) return null;

    const normalized = window.normalizeStoreAlias(rawTrimmed);
    if (normalized) {
        const qNorm = query(collection(db, "users"), where("storeAlias", "==", normalized), limit(1));
        const snapNorm = await getDocs(qNorm);
        if (!snapNorm.empty) {
            const docSnap = snapNorm.docs[0];
            return { ...docSnap.data(), uid: docSnap.id };
        }
    }

    if (rawTrimmed !== normalized) {
        const qRaw = query(collection(db, "users"), where("storeAlias", "==", rawTrimmed), limit(1));
        const snapRaw = await getDocs(qRaw);
        if (!snapRaw.empty) {
            const docSnap = snapRaw.docs[0];
            return { ...docSnap.data(), uid: docSnap.id };
        }
    }

    if (!rawTrimmed.includes('/')) {
        try {
            const docRef = await getDoc(doc(db, "users", rawTrimmed));
            if (docRef.exists()) {
                return { ...docRef.data(), uid: docRef.id };
            }
        } catch (err) {
            console.warn("Error resolviendo usuario por UID:", err);
        }
    }

    return null;
};

window.formatPaymentMethodsForWa = (methods = currentUserData?.paymentMethods) => {
    if (!Array.isArray(methods) || methods.length === 0) {
        return currentUserData?.waPaymentInfo || "(Pregúntame por mis métodos de pago)";
    }
    const lines = methods
        .filter(m => m && (m.bank || m.number))
        .map(m => {
            const bank = String(m.bank || '').trim();
            const number = String(m.number || '').trim();
            const holder = String(m.holder || '').trim();
            let line = `💳 *${bank || 'Pago'}:* ${number}`;
            if (holder) line += ` (${holder})`;
            return line;
        });
    return lines.length > 0 ? lines.join('\n') : "(Pregúntame por mis métodos de pago)";
};

window.applyWaVariables = (template, ctx = {}) => {
    if (!template) return '';
    const userData = ctx.userData || currentUserData || {};
    const uid = ctx.uid || currentUser?.uid || '';
    const portalUrl = ctx.link || ctx.portal || window.getPortalUrl(userData, uid);
    const storeUrl = ctx.tienda || window.getStoreUrl(userData, uid);
    const marca = ctx.marca ?? (userData?.name || 'Mi Tienda');
    const moneda = ctx.moneda ?? (userData?.currency || globalCurrency || 'S/');
    const precioVal = ctx.precio !== undefined && ctx.precio !== null ? ctx.precio : '';
    const pagoVal = ctx.pago !== undefined && ctx.pago !== null ? ctx.pago : window.formatPaymentMethodsForWa(userData?.paymentMethods);

    const replacements = {
        nombre: ctx.nombre ?? 'Cliente',
        plataforma: ctx.plataforma ?? 'Streaming',
        fecha: ctx.fecha ?? '',
        precio: String(precioVal),
        moneda: String(moneda),
        pago: String(pagoVal),
        correo: ctx.correo ?? '-',
        pass: ctx.pass ?? '-',
        profile: ctx.profile ?? 'N/A',
        pin: ctx.pin ?? 'N/A',
        reglas: ctx.reglas ?? '',
        bloqueCuentas: ctx.bloqueCuentas ?? '',
        link: portalUrl,
        portal: portalUrl,
        tienda: storeUrl,
        marca: String(marca),
        numero: ctx.numero ?? '',
        codigo: ctx.codigo ?? 'N/A'
    };

    return Object.entries(replacements).reduce((acc, [key, val]) => {
        return acc.replace(new RegExp(`\\{${key}\\}`, 'gi'), () => String(val ?? ''));
    }, String(template));
};

/* --- VALIDACIÓN Y DETECCIÓN ROBUSTA DE ROL ADMINISTRADOR --- */
window.isUserAdmin = (userData = null, userAuth = null) => {
    // Si no se pasa userData explícitamente, usar currentUserData
    const targetData = userData || currentUserData;
    // Si no se pasa userAuth explícitamente y tampoco se pasó userData, usar currentUser
    const targetAuth = userAuth || (!userData ? (currentUser || auth?.currentUser) : null);

    const email = (targetData?.email || targetAuth?.email || '').trim().toLowerCase();
    if (email === 'admin@akaza.com') {
        return true;
    }

    if (targetData) {
        // Flags booleanos
        if (targetData.isAdmin === true || targetData.admin === true || targetData.is_admin === true) return true;

        // Rol en documento
        const rawRole = targetData.role || targetData.rol || targetData.userRole || targetData.type || targetData.tipo || '';
        const normRole = String(rawRole).trim().toLowerCase();
        if (
            normRole === 'admin' ||
            normRole === 'administrador' ||
            normRole === 'superadmin' ||
            normRole === 'administrator'
        ) {
            return true;
        }
        return false;
    }

    // Si no hay datos de usuario cargados en memoria, consultar almacenamiento de sesión
    const cachedRole = localStorage.getItem('agc_user_role') || sessionStorage.getItem('agc_user_role');
    const cachedIsAdmin = localStorage.getItem('agc_is_admin') || sessionStorage.getItem('agc_is_admin');
    if (cachedIsAdmin === 'true' || (cachedRole && String(cachedRole).trim().toLowerCase() === 'admin')) {
        return true;
    }

    return false;
};

function showView(viewId) {
    // 🛡️ Salvaguarda de sesión: si el usuario es admin y se intenta cargar la vista de cliente, forzar adminView
    if (viewId === 'appView' && window.isUserAdmin()) {
        console.warn("🛡️ Redirección corregida: Usuario administrador detectado, mostrando adminView.");
        viewId = 'adminView';
    }

    if (viewId !== 'publicCodesView' && typeof window.stopPublicCodeAutoPolling === 'function') {
        window.stopPublicCodeAutoPolling();
    }
    const pubCodesViewEl = document.getElementById('publicCodesView');
    if (pubCodesViewEl && viewId !== 'publicCodesView') {
        pubCodesViewEl.style.display = 'none';
    }

    document.getElementById('authView').style.display = 'none';
    document.getElementById('appView').style.display = 'none';
    document.getElementById('adminView').style.display = 'none';
    document.getElementById(viewId).style.display = 'block';

    const comp = document.getElementById('arcadeCompanion');

    if (viewId === 'appView' || viewId === 'adminView') {
        document.body.classList.add('logged-in');
        // Guile debe permanecer oculto en el panel principal y en el panel admin
        if (comp) {
            comp.classList.remove('active', 'show', 'in-public-view', 'assistant-right', 'assistant-left');
        }
    } else {
        document.body.classList.remove('logged-in');
        if (comp) {
            comp.classList.remove('active', 'show', 'in-public-view', 'assistant-right', 'assistant-left');
        }
    }

    const bottomNav = document.querySelector('.bottom-nav');
    if (bottomNav) {
        if (viewId === 'appView' && window.innerWidth <= 768) {
            bottomNav.style.display = 'flex';
        } else {
            bottomNav.style.display = 'none';
        }
    }
}

if (!window._agcBottomNavResizeBound) {
    window._agcBottomNavResizeBound = true;
    window.addEventListener('resize', () => {
        const bottomNav = document.querySelector('.bottom-nav');
        const appView = document.getElementById('appView');
        if (!bottomNav || !appView) return;
        const appVisible = document.body.classList.contains('logged-in') && appView.style.display !== 'none';
        bottomNav.style.display = (appVisible && window.innerWidth <= 768) ? 'flex' : 'none';
    });
}
window.showLogin = () => {
    window.isGoogleSignup = false;
    window.tempGoogleUser = null;
    window._botConfigFormInitialized = false;
    window._tempAgentLearnedRules = [];
    _lastKnownPendingOrdersCount = null;
    const regEmail = document.getElementById('regEmail');
    if (regEmail) regEmail.disabled = false;
    const regPassword = document.getElementById('regPassword');
    if (regPassword) {
        if (regPassword.parentElement) regPassword.parentElement.style.display = '';
        regPassword.setAttribute('required', 'required');
    }

    document.getElementById('loginForm').style.display = 'flex';
    document.getElementById('registerForm').style.display = 'none';
    document.getElementById('resetForm').style.display = 'none';
    document.getElementById('authSubtitle').innerText = 'Iniciar Sesión';
    document.getElementById('authTabLogin')?.classList.add('active');
    document.getElementById('authTabRegister')?.classList.remove('active');
};
window.showRegister = () => {
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'flex';
    document.getElementById('resetForm').style.display = 'none';
    document.getElementById('authSubtitle').innerText = 'Crear Cuenta (Demo 3h)';
    document.getElementById('authTabLogin')?.classList.remove('active');
    document.getElementById('authTabRegister')?.classList.add('active');
};
window.showReset = () => {
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'none';
    document.getElementById('resetForm').style.display = 'flex';
    document.getElementById('authSubtitle').innerText = 'Recuperar Contraseña';
    document.getElementById('authTabLogin')?.classList.remove('active');
    document.getElementById('authTabRegister')?.classList.remove('active');
};
window.focusAuthForm = (mode = 'login') => {
    if (mode === 'register') window.showRegister();
    else window.showLogin();
    const card = document.getElementById('authAccessCard');
    if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const input = document.getElementById(mode === 'register' ? 'regName' : 'loginEmail');
    if (input) setTimeout(() => input.focus({ preventScroll: true }), 220);
};
window.openPublicPlanesView = () => {
    const url = new URL(window.location);
    url.searchParams.set('planes', 'true');
    window.history.pushState({ planes: true }, '', url);
    if (typeof window.checkPlanesView === 'function') {
        window.checkPlanesView();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
};
window.closePublicPlanesView = () => {
    const planesView = document.getElementById('planesPublicView');
    if (planesView) planesView.style.display = 'none';
    const url = new URL(window.location);
    url.searchParams.delete('planes');
    window.history.pushState({}, '', url);
    showView('authView');
    window.showLogin();
    window.scrollTo({ top: 0, behavior: 'smooth' });
};
window.goToRegisterFromPlanes = () => {
    // 1. Ocultar la vista del catálogo de planes
    document.getElementById('planesPublicView').style.display = 'none';

    // 2. Limpiar la URL (Quitar ?planes=true) para que no vuelva a atrapar la pantalla
    const url = new URL(window.location);
    url.searchParams.delete('planes');
    window.history.pushState({}, '', url);

    // 3. Mandar al usuario directo a crear su cuenta
    showView('authView');
    window.showRegister();
};
window.togglePassword = (inputId, btn) => {
    const input = typeof inputId === 'string' ? document.getElementById(inputId) : inputId;
    if (!input || !btn) return;
    if (input.classList.contains('masked-secret-input')) {
        const isVisible = input.classList.toggle('secret-visible');
        btn.innerHTML = isVisible ? "<i class='bx bx-hide'></i>" : "<i class='bx bx-show'></i>";
        return;
    }
    if (input.type === "password") { input.type = "text"; btn.innerText = "🙈"; }
    else { input.type = "password"; btn.innerText = "👁️"; }
};

window.resetSecretInputMask = (inputId) => {
    const input = typeof inputId === 'string' ? document.getElementById(inputId) : inputId;
    if (!input || !input.classList.contains('masked-secret-input')) return;
    input.classList.remove('secret-visible');
    const toggleBtn = input.parentElement?.querySelector('.pwd-toggle');
    if (toggleBtn) toggleBtn.innerHTML = "<i class='bx bx-show'></i>";
};

window.isGoogleSignup = false;
window.tempGoogleUser = null;

window.loginWithGoogle = async () => {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        const user = result.user;
        const docSnap = await getDoc(doc(db, "users", user.uid));

        if (!docSnap.exists()) {
            // NO se crea en Firebase aún. Guardamos temporal y mostramos el formulario pre-llenado.
            window.isGoogleSignup = true;
            window.tempGoogleUser = user;

            document.getElementById('loginForm').style.display = 'none';
            document.getElementById('registerForm').style.display = 'flex';
            document.getElementById('authSubtitle').innerText = 'Completa tu Registro';
            document.getElementById('authTabLogin')?.classList.remove('active');
            document.getElementById('authTabRegister')?.classList.add('active');

            document.getElementById('regName').value = user.displayName || '';
            document.getElementById('regEmail').value = user.email || '';
            document.getElementById('regEmail').disabled = true; // Bloqueado para que no lo cambien

            // Ocultamos la contraseña porque ya se autenticó con Google
            const pwdWrapper = document.getElementById('regPassword').parentElement;
            if (pwdWrapper) pwdWrapper.style.display = 'none';
            document.getElementById('regPassword').removeAttribute('required');

            window.showNotification("¡Casi listo! Completa tu número y país.");
        } else {
            // Si ya existe, el onAuthStateChanged se encarga de cargarlo.
            window.showNotification("Iniciando sesión...");
        }
    } catch (error) {
        window.showNotification("Error Google: " + error.message);
        console.error(error);
    }
};

window.doRegister = async () => {
    const name = document.getElementById('regName').value;
    const phone = document.getElementById('regPhone').value.trim();
    const email = document.getElementById('regEmail').value;
    const password = document.getElementById('regPassword').value;
    const country = document.getElementById('regCountry').value;
    const planElegido = document.getElementById('regPlanDemo').value;

    if (!name || !email || !country || !phone || !planElegido) return window.showNotification("Llena todos los campos");
    if (!window.isGoogleSignup && !password) return window.showNotification("Falta la contraseña");
    if (!phone.startsWith('+')) return window.showNotification("⚠️ El teléfono DEBE incluir el código de país (Ej: +51...)");

    const btn = document.querySelector('#registerForm .btn-primary');
    const orig = btn.innerText;
    btn.innerText = "Creando... ⏳";
    btn.disabled = true;

    try {
        let user = window.tempGoogleUser;
        // Solo creamos credencial con contraseña si NO viene de Google
        if (!window.isGoogleSignup) {
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            user = userCredential.user;
        }

        const idToken = await user.getIdToken();

        const response = await fetch('https://bot.panelagc.com/api/completar-registro', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                idToken: idToken,
                name: name,
                phone: phone,
                country: country,
                planDemo: planElegido
            })
        });

        if (!response.ok) throw new Error("Error del servidor al asignar perfil.");

        window.isGoogleSignup = false;
        window.showNotification("¡Cuenta creada con éxito! Disfruta tu prueba gratuita.");
        window.location.reload(); // Recarga limpia para que Firebase atrape la sesión

    } catch (e) {
        window.showNotification("Error Reg: " + e.message);
    } finally {
        btn.innerText = orig;
        btn.disabled = false;
    }
};

window.doLogin = async () => {
    const email = document.getElementById('loginEmail').value, password = document.getElementById('loginPassword').value;
    if (!email || !password) return window.showNotification("Ingresa tus datos");

    const btn = document.querySelector('#loginForm .btn-primary');
    const orig = btn.innerHTML; // Cambiamos innerText por innerHTML
    btn.innerHTML = "Iniciando... <i class='bx bx-loader-alt bx-spin'></i>"; // Usamos el spinner
    btn.disabled = true;

    try {
        await signInWithEmailAndPassword(auth, email, password);
    } catch (e) {
        window.showNotification("Error Login: " + e.message);
        btn.innerHTML = orig;
        btn.disabled = false;
    }
};

window.doResetPassword = async () => {
    const email = document.getElementById('resetEmail').value; if (!email) return window.showNotification("Ingresa tu correo");
    try { await sendPasswordResetEmail(auth, email); window.showNotification("Link enviado a tu correo"); window.showLogin(); } catch (e) { window.showNotification("Error Reset: " + e.message); }
};
/* --- BOTÓN NUCLEAR: FORZAR ACTUALIZACIÓN Y LIMPIAR CACHÉ --- */
window.forceAppUpdate = async () => {
    // 1. Mostrar estado de carga
    window.showNotification("🧹 Limpiando caché profundo...");
    const btn = document.getElementById('btnForceUpdate');
    if (btn) {
        const origHtml = btn.innerHTML;
        btn.innerHTML = "<i class='bx bx-loader-alt bx-spin'></i> <span>Limpiando...</span>";
        btn.style.pointerEvents = 'none';
    }

    try {
        // 2. Aniquilar a los Service Workers (Los culpables de guardar el caché en PWA)
        if ('serviceWorker' in navigator) {
            const registrations = await navigator.serviceWorker.getRegistrations();
            for (let registration of registrations) {
                await registration.unregister();
            }
        }

        // 3. Vaciar la API de Caché del navegador (Imágenes, CSS, JS viejos)
        if ('caches' in window) {
            const cacheNames = await caches.keys();
            for (let cacheName of cacheNames) {
                await caches.delete(cacheName);
            }
        }

        // 4. Forzar recarga bruta engañando al navegador con una marca de tiempo
        setTimeout(() => {
            window.location.href = window.location.pathname + '?v=' + new Date().getTime();
        }, 800);

    } catch (error) {
        console.error("Error al limpiar caché:", error);
        // Plan B de emergencia si falla la limpieza profunda
        window.location.href = window.location.pathname + '?v=' + new Date().getTime();
    }
};
let _demoExpirationIntervalId = null;
window._demoExpiryModalOpen = false;

function stopDemoExpirationWatcher() {
    if (_demoExpirationIntervalId) {
        clearInterval(_demoExpirationIntervalId);
        _demoExpirationIntervalId = null;
    }
}

window.checkDemoExpirationAndBlock = async () => {
    if (window._demoExpiryModalOpen) return true;
    if (!currentUser || !currentUser.uid || !currentUserData) return false;
    if (window.isUserAdmin(currentUserData, currentUser)) return false;

    const planActualNorm = (currentUserData.plan_actual || 'demo').toLowerCase();
    const isVisualDemo = window.isDemoMode === true;
    if (!isVisualDemo && (planActualNorm !== 'demo' || currentUserData.active !== true || !currentUserData.activeUntil)) {
        return false;
    }
    if (!currentUserData.activeUntil) return false;

    const expDate = new Date(currentUserData.activeUntil);
    if (Number.isNaN(expDate.getTime()) || new Date() <= expDate) {
        return false;
    }

    window._demoExpiryModalOpen = true;
    stopDemoExpirationWatcher();

    const uidToDisable = currentUser.uid;
    const planLabel = (currentUserData.plan_actual || 'DEMO').toUpperCase();
    currentUserData.active = false;
    currentUserData.activeUntil = null;

    if (!isVisualDemo) {
        try {
            await updateDoc(doc(db, "users", uidToDisable), { active: false, activeUntil: null });
        } catch (errExp) {
            console.warn("No se pudo actualizar expiración de demo en Firestore:", errExp);
        }
    }

    Swal.fire({
        icon: 'warning',
        title: '⏳ ¡Tu Demo de 3 horas ha expirado!',
        text: `Esperamos que te haya encantado el Plan ${planLabel}. ¡Adquiérelo ahora para seguir dominando el mercado!`,
        confirmButtonText: '<i class="bx bxl-whatsapp"></i> Adquirir Plan Oficial',
        showCancelButton: true,
        cancelButtonText: 'Volver al login',
        allowOutsideClick: false,
        allowEscapeKey: false,
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    }).then(async (result) => {
        if (result.isConfirmed) {
            window.open(`https://wa.me/51961341323?text=Hola,%20mi%20demo%20ha%20terminado.%20Deseo%20comprar%20el%20Plan%20${planLabel}%20del%20Panel%20A.G.C.`, '_blank');
        }
        await window.doLogout();
        window._demoExpiryModalOpen = false;
    });

    return true;
};

function startDemoExpirationWatcher() {
    stopDemoExpirationWatcher();
    _demoExpirationIntervalId = setInterval(() => {
        window.checkDemoExpirationAndBlock();
    }, 60000);

    if (!window._demoVisibilityBound) {
        window._demoVisibilityBound = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                window.checkDemoExpirationAndBlock();
            }
        });
    }
}

window.doLogout = async () => {
    stopDemoExpirationWatcher();
    _activeImapEngineTab = 'imapTabEnlace';
    window.isDemoMode = false;
    window._demoExpiryModalOpen = false;
    window.isGoogleSignup = false;
    window.tempGoogleUser = null;
    window._botConfigFormInitialized = false;
    window._tempAgentLearnedRules = [];
    _lastKnownPendingOrdersCount = null;
    localStorage.removeItem('agc_owner_uid');
    localStorage.removeItem('agc_user_role');
    localStorage.removeItem('agc_is_admin');
    sessionStorage.removeItem('agc_user_role');
    sessionStorage.removeItem('agc_is_admin');
    sessionStorage.removeItem('agc_user_data');
    if (document.getElementById('aiFloatingBtn')) document.getElementById('aiFloatingBtn').style.display = 'none';
    clients = [];
    currentUser = null;
    currentUserData = null;
    const tb = document.getElementById('tableBody');
    if (tb) tb.innerHTML = '';
    if (typeof window.setPendingOrdersBellBadgeState === 'function') {
        window.setPendingOrdersBellBadgeState(false, 0);
    }
    try {
        await signOut(auth);
        window.showNotification("Sesión cerrada");
    } catch (e) {
        console.error(e);
    }
    showView('authView');
    window.showLogin();
};

onAuthStateChanged(auth, async (user) => {
    // 🛑 Candado de Tienda, Portal y Planes (Evita que el Login se superponga)
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('planes') || urlParams.get('tienda') || urlParams.get('portal') || urlParams.get('store') || urlParams.get('consulta') || urlParams.get('codigos')) {
        if (document.getElementById('authView')) document.getElementById('authView').style.display = 'none';

        // Ejecutar las vistas correspondientes si existen
        if (typeof window.checkPlanesView === 'function') window.checkPlanesView();
        if (typeof window.checkClientPortal === 'function') window.checkClientPortal();
        if (typeof window.checkExternalQueryPortal === 'function') window.checkExternalQueryPortal();
        if (typeof window.checkPublicCodesView === 'function') window.checkPublicCodesView();
        return;
    }

    if (user) {
        currentUser = user;
        const userEmail = (user.email || '').trim().toLowerCase();
        const isMasterAdminEmail = (userEmail === 'admin@akaza.com' || userEmail.startsWith('admin@'));
        localStorage.setItem('agc_owner_uid', user.uid);

        // 🔥 MEJORA VISUAL: Ocultar login y dar feedback INMEDIATO
        document.getElementById('loginForm').style.display = 'none';
        if (document.getElementById('authSubtitle')) {
            document.getElementById('authSubtitle').innerHTML = "Cargando tu panel... <i class='bx bx-loader-alt bx-spin'></i>";
        }

        try {
            const docSnap = await getDoc(doc(db, "users", user.uid));
            if (docSnap.exists()) {
                currentUserData = docSnap.data();
                currentUserData.uid = user.uid;
                globalCurrency = currentUserData.currency || "S/";

                // 👑 VALIDACIÓN Y ASIGNACIÓN DE PRIVILEGIOS TOTALES DE ADMINISTRADOR
                const isAdmin = isMasterAdminEmail || window.isUserAdmin(currentUserData, user);
                if (isAdmin) {
                    currentUserData.role = 'admin';
                    currentUserData.plan_actual = 'elite';
                    currentUserData.active = true;
                    currentUserData.activeUntil = null;
                    currentUserData.suspendedUntil = null;
                    currentUserData.limite_clientes = 9999;
                    window.isDemoMode = false;

                    // Si en la base de datos Firestore aún figuraba como demo o sin rol admin, lo reparamos de inmediato
                    const dbRole = String(docSnap.data().role || docSnap.data().rol || '').toLowerCase();
                    const dbPlan = String(docSnap.data().plan_actual || '').toLowerCase();
                    if (isMasterAdminEmail && (dbRole !== 'admin' || dbPlan === 'demo' || !docSnap.data().active)) {
                        updateDoc(doc(db, "users", user.uid), {
                            role: 'admin',
                            plan_actual: 'elite',
                            active: true,
                            activeUntil: null,
                            suspendedUntil: null,
                            limite_clientes: 9999
                        }).catch(console.warn);
                    }

                    // Persistencia local para seguridad, sesión y navegación
                    localStorage.setItem('agc_owner_uid', user.uid);
                    localStorage.setItem('agc_user_role', 'admin');
                    localStorage.setItem('agc_is_admin', 'true');
                    sessionStorage.setItem('agc_user_role', 'admin');
                    sessionStorage.setItem('agc_is_admin', 'true');

                    if (document.getElementById('brandName')) document.getElementById('brandName').innerText = currentUserData.name || 'Panel Global A.G.C.';
                    if (document.getElementById('brandNameSidebar')) document.getElementById('brandNameSidebar').innerText = currentUserData.name || 'Panel Global A.G.C.';
                    if (document.getElementById('mobileBrandName')) document.getElementById('mobileBrandName').innerText = currentUserData.name || 'Panel Global A.G.C.';

                    const loginBtn = document.querySelector('#loginForm .btn-primary');
                    if (loginBtn) { loginBtn.innerText = "Ingresar"; loginBtn.disabled = false; }

                    showView('adminView');
                    await loadAdminData();
                    window.requestNotificationPermission();
                    return; // 🛑 Salida limpia e inmediata para evitar carga de cliente/dashboard
                } else {
                    const normalizedRole = String(currentUserData.role || currentUserData.rol || 'user').trim().toLowerCase();
                    currentUserData.role = normalizedRole;
                }

                // Persistencia local para seguridad, sesión y navegación
                localStorage.setItem('agc_owner_uid', user.uid);
                localStorage.setItem('agc_user_role', currentUserData.role);
                localStorage.setItem('agc_is_admin', isAdmin ? 'true' : 'false');
                sessionStorage.setItem('agc_user_role', currentUserData.role);
                sessionStorage.setItem('agc_is_admin', isAdmin ? 'true' : 'false');

                if (document.getElementById('brandName')) document.getElementById('brandName').innerText = currentUserData.name || 'Mi Panel';

                // --- 1. LÓGICA DE LA INSIGNIA ORIGINAL (MÓVIL / CABECERA) ---
                const activeUserPlan = (currentUserData.plan_actual || 'demo').toLowerCase();

                const planBadge = document.getElementById('userPlanBadge');
                if (planBadge && !isAdmin) {
                    const planActual = activeUserPlan;
                    planBadge.removeAttribute('style');
                    planBadge.style.display = 'inline-block';

                    if (planActual === 'vip') {
                        planBadge.className = 'badge-vip-platinum';
                        planBadge.innerText = 'Plan VIP';
                    } else {
                        planBadge.className = 'plan-badge';
                        planBadge.innerText = `Plan ${planActual}`;
                        if (planActual === 'pro' || planActual === 'elite') {
                            planBadge.style.color = '#FFD700'; planBadge.style.backgroundColor = 'rgba(255, 215, 0, 0.1)';
                        } else if (planActual === 'basico') {
                            planBadge.style.color = 'var(--mac-green)'; planBadge.style.backgroundColor = 'rgba(52, 199, 89, 0.1)';
                        } else {
                            planBadge.style.color = 'var(--mac-text-secondary)'; planBadge.style.backgroundColor = 'rgba(152, 152, 157, 0.1)';
                        }
                    }
                } else if (planBadge) {
                    planBadge.style.display = 'none';
                }

                // --- 2. LÓGICA DE LA BARRA LATERAL EN PC Y CELULAR ---
                if (document.getElementById('brandNameSidebar')) document.getElementById('brandNameSidebar').innerText = currentUserData.name || 'Mi Panel';
                if (document.getElementById('mobileBrandName')) document.getElementById('mobileBrandName').innerText = currentUserData.name || 'Mi Panel';

                const planBadgeSide = document.getElementById('userPlanBadgeSidebar');
                if (planBadgeSide && !isAdmin) {
                    const planActual = activeUserPlan;
                    planBadgeSide.innerText = planActual === 'vip' ? 'Plan VIP' : `Plan ${planActual}`;

                    if (planActual === 'vip') {
                        // INSIGNIA PLATINO METÁLICA EXCLUSIVA PLAN VIP
                        planBadgeSide.className = 'badge-vip-platinum';
                        planBadgeSide.removeAttribute('style');
                        planBadgeSide.style.display = 'inline-block';
                    } else if (planActual === 'pro' || planActual === 'elite') {
                        // AQUÍ SE ACTIVA LA ANIMACIÓN ESTILO PASS ROYALE
                        planBadgeSide.className = 'badge-pro-animated';
                        planBadgeSide.removeAttribute('style');
                        planBadgeSide.style.display = 'inline-block';
                    } else {
                        // Plan normal: Diseño limpio sin animación
                        planBadgeSide.className = '';
                        planBadgeSide.style.color = 'var(--mac-text-secondary)';
                        planBadgeSide.style.backgroundColor = 'rgba(152, 152, 157, 0.1)';
                        planBadgeSide.style.border = 'none';
                        planBadgeSide.style.boxShadow = 'none';
                        planBadgeSide.style.padding = '4px 10px';
                        planBadgeSide.style.borderRadius = '8px';
                        planBadgeSide.style.fontSize = '11px';
                        planBadgeSide.style.fontWeight = 'bold';
                        planBadgeSide.style.textTransform = 'uppercase';
                        planBadgeSide.style.display = 'inline-block';
                    }
                } else if (planBadgeSide) {
                    planBadgeSide.style.display = 'none';
                }

                // Inyección del logo
                if (currentUserData.logoUrl) {
                    if (document.getElementById('brandLogoSidebar')) { document.getElementById('brandLogoSidebar').src = currentUserData.logoUrl; document.getElementById('brandLogoSidebar').style.display = 'block'; }
                    if (document.getElementById('mobileBrandLogo')) { document.getElementById('mobileBrandLogo').src = currentUserData.logoUrl; document.getElementById('mobileBrandLogo').style.display = 'block'; }
                }

                if (document.getElementById('clientCost')) document.getElementById('clientCost').placeholder = `Costo Proveedor (${globalCurrency})`;
                if (document.getElementById('clientPrice')) document.getElementById('clientPrice').placeholder = `Precio de Venta (${globalCurrency})`;

                // 🔥 MEJORA DE RENDIMIENTO Y AUTO-BLOQUEO (NUNCA APLICA AL ADMIN)
                const now = new Date(); let needsUpdate = false;
                const planActualNorm = (currentUserData.plan_actual || 'demo').toLowerCase();
                if (!isAdmin && currentUserData.active === true && currentUserData.activeUntil) {
                    if (planActualNorm === 'demo') {
                        const demoExpired = await window.checkDemoExpirationAndBlock();
                        if (demoExpired) return; // Detiene la carga del Dashboard
                        startDemoExpirationWatcher();
                    } else {
                        // Usuario con plan basico, pro o elite que tenía un activeUntil residual de demo: limpiar sin cerrar sesión
                        stopDemoExpirationWatcher();
                        currentUserData.activeUntil = null;
                        updateDoc(doc(db, "users", user.uid), { activeUntil: null }).catch(console.warn);
                    }
                } else {
                    stopDemoExpirationWatcher();
                    if (!isAdmin && currentUserData.active === false && currentUserData.suspendedUntil) {
                        if (now > new Date(currentUserData.suspendedUntil)) { currentUserData.active = true; currentUserData.suspendedUntil = null; needsUpdate = true; }
                    }
                }

                if (needsUpdate) {
                    updateDoc(doc(db, "users", user.uid), { active: currentUserData.active, activeUntil: currentUserData.activeUntil || null, suspendedUntil: currentUserData.suspendedUntil || null });
                }

                const loginBtn = document.querySelector('#loginForm .btn-primary');
                if (loginBtn) { loginBtn.innerText = "Ingresar"; loginBtn.disabled = false; }

                // Carga de vistas según rol validado
                if (isAdmin) {
                    showView('adminView');
                    loadAdminData();
                    window.requestNotificationPermission();
                } else {
                    if (currentUserData.active === true) {
                        showView('appView');
                        if (document.getElementById('userGreeting')) document.getElementById('userGreeting').innerText = `Gestión de clientes`;
                        loadUserClients();
                        if (typeof window.updatePendingOrdersBellBadge === 'function') {
                            window.updatePendingOrdersBellBadge();
                        }
                        window.checkNewNews();
                        window.requestNotificationPermission();
                        window.renderInventory();
                        window.syncUserServices();
                        setTimeout(() => window.checkUrlRouting(), 300);

                        // --- LANZADOR DEL TUTORIAL ---
                        if (!currentUserData.tutorialVisto && window.innerWidth > 768) {
                            setTimeout(() => window.startTutorial(), 1500);
                        }
                    } else {
                        // NUEVO: Solo desloguea si no viene del botón de Google
                        if (!window.isGoogleSignup) {
                            await signOut(auth);
                            showView('authView');
                            window.showLogin();
                        }
                    }
                } // <--- AÑADE ESTA LLAVE AQUÍ PARA CERRAR EL BLOQUE ANTERIOR
            } else if (isMasterAdminEmail) {
                // 🛡️ Autocreación segura de documento para la cuenta maestra si no existía en 'users'
                const adminDocData = {
                    email: user.email,
                    name: 'Administrador A.G.C.',
                    role: 'admin',
                    plan_actual: 'elite',
                    active: true,
                    currency: 'S/',
                    limite_clientes: 9999,
                    createdAt: new Date().toISOString(),
                    activeUntil: null,
                    suspendedUntil: null
                };
                await setDoc(doc(db, "users", user.uid), adminDocData);
                currentUserData = { uid: user.uid, ...adminDocData };
                window.isDemoMode = false;

                localStorage.setItem('agc_owner_uid', user.uid);
                localStorage.setItem('agc_user_role', 'admin');
                localStorage.setItem('agc_is_admin', 'true');
                sessionStorage.setItem('agc_user_role', 'admin');
                sessionStorage.setItem('agc_is_admin', 'true');

                showView('adminView');
                loadAdminData();
                window.requestNotificationPermission();
                return;
            } else {
                localStorage.removeItem('agc_user_role');
                localStorage.removeItem('agc_is_admin');
                sessionStorage.removeItem('agc_user_role');
                sessionStorage.removeItem('agc_is_admin');
                await signOut(auth);
                showView('authView');
                window.showLogin();
            }
        } catch (e) {
            console.error(e);
            if (currentUserData && document.body.classList.contains('logged-in')) {
                console.warn("Micro-corte de red detectado al despertar la pestaña; manteniendo sesión activa.");
            } else {
                window.showNotification("ERROR DB: " + e.message);
                showView('authView');
                window.showLogin();
            }
        }
    } else {
        currentUser = null; currentUserData = null;
        showView('authView');
        window.showLogin();
        if (document.getElementById('authSubtitle')) document.getElementById('authSubtitle').innerText = 'Área de Gestión y Control';
    }
});

window.syncMobileNavActive = (sectionId) => {
    const sidebarMap = {
        homeSection: '.sidebar-item[onclick*="homeSection"]',
        storeModal: '.sidebar-item[onclick*="storeModal"]',
        inventoryModal: '.sidebar-item[onclick*="inventoryModal"]',
        pedidosModal: '.sidebar-item[onclick*="pedidosModal"]',
        financeSection: '.sidebar-item[onclick*="financeSection"]',
        accessManagerSection: '.sidebar-item[onclick*="accessManagerSection"]',
        profileSection: '.sidebar-item[onclick*="profileSection"]'
    };
    const bottomMap = {
        homeSection: 'navClientes',
        pedidosModal: 'navPedidos',
        inventoryModal: 'navInventario',
        storeModal: 'navTiendita',
        financeSection: 'navFinanzas'
    };

    document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
    const sbTarget = sidebarMap[sectionId] ? document.querySelector(sidebarMap[sectionId]) : null;
    if (sbTarget) sbTarget.classList.add('active');

    document.querySelectorAll('.bottom-nav .nav-item').forEach(el => el.classList.remove('active'));
    const bnId = bottomMap[sectionId];
    if (bnId) {
        const bnEl = document.getElementById(bnId);
        if (bnEl) bnEl.classList.add('active');
    }
};

window.closeMobileMenu = () => {
    const sidebar = document.getElementById('mainSidebar');
    const overlay = document.getElementById('mobileSidebarOverlay');
    if (sidebar) sidebar.classList.remove('mobile-open');
    if (overlay) {
        overlay.classList.remove('active');
        setTimeout(() => {
            if (!overlay.classList.contains('active')) overlay.style.display = 'none';
        }, 250);
    }
};

window.goMobileHome = () => {
    window.closeMobileMenu();
    window.closeModals(true);
    const mainContainer = document.querySelector('.dashboard-main');
    if (mainContainer) mainContainer.scrollTop = 0;
    window.scrollTo(0, 0);
};

window.navigateMobileSection = (sectionId, menuElement) => {
    if (window.innerWidth <= 768) {
        window.closeMobileMenu();
    }
    if (sectionId === 'homeSection') {
        window.switchDashboardSection('homeSection', menuElement);
        return;
    }

    if (sectionId === 'storeModal' && typeof window.openStoreModal === 'function') {
        window.openStoreModal();
        const plan = (currentUserData?.plan_actual || 'demo').toLowerCase();
        if (!window.isUserAdmin() && plan !== 'basico' && plan !== 'pro' && plan !== 'vip' && plan !== 'elite') {
            return;
        }
    } else if (sectionId === 'inventoryModal' && typeof window.openInventoryModal === 'function') {
        window.openInventoryModal();
    } else if (sectionId === 'pedidosModal' && typeof window.openPedidosModal === 'function') {
        window.openPedidosModal();
    } else if (sectionId === 'financeSection' && typeof window.loadFinanceData === 'function') {
        window.loadFinanceData();
    } else if (sectionId === 'accessManagerSection') {
        if (typeof window.initImapEnginePanel === 'function') window.initImapEnginePanel();
    } else if (sectionId === 'profileSection' && typeof window.openProfileModal === 'function') {
        window.openProfileModal();
    }

    window.switchDashboardSection(sectionId, menuElement);
};

window.updateMobileClientFormButton = (expanded) => {
    const btn = document.getElementById('mobileToggleClientFormBtn');
    if (!btn) return;
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    btn.classList.toggle('is-open', expanded);
    btn.innerHTML = expanded
        ? "<i class='bx bx-chevron-up'></i> Ocultar Formulario"
        : "<i class='bx bx-user-plus'></i> + Nuevo Cliente";
};

window.openClientFormMobile = (scroll = true) => {
    const form = document.getElementById('clientForm');
    if (!form) return;
    form.classList.add('mobile-form-expanded');
    window.updateMobileClientFormButton(true);
    if (scroll) {
        setTimeout(() => {
            form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
    }
};

window.closeClientFormMobile = () => {
    const form = document.getElementById('clientForm');
    if (!form) return;
    form.classList.remove('mobile-form-expanded');
    window.updateMobileClientFormButton(false);
};

window.toggleClientFormMobile = (forceOpen) => {
    const form = document.getElementById('clientForm');
    if (!form) return;
    const shouldOpen = typeof forceOpen === 'boolean'
        ? forceOpen
        : !form.classList.contains('mobile-form-expanded');
    if (shouldOpen) window.openClientFormMobile(true);
    else window.closeClientFormMobile();
};

/* --- CONTROLADOR UNIFICADO DE MODALES Y SECCIONES (PC Y MÓVIL) --- */
window.closeModals = (resetTab = false) => {
    // Siempre cerrar únicamente los modales flotantes emergentes
    document.querySelectorAll('.modal-overlay:not(.dashboard-section)').forEach(m => {
        m.style.display = 'none';
    });
    document.body.style.overflow = 'auto';

    // Solo regresar al inicio cuando se solicita explícitamente resetTab === true
    if (resetTab === true) {
        document.querySelectorAll('.dashboard-section').forEach(sec => {
            sec.classList.remove('active-section');
            sec.style.setProperty('display', 'none', 'important');
        });
        const home = document.getElementById('homeSection');
        if (home) {
            home.classList.add('active-section');
            home.style.setProperty('display', 'block', 'important');
        }

        window.syncMobileNavActive('homeSection');
        if (window.location.hash && window.location.hash !== '#') {
            history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        const mainContainer = document.querySelector('.dashboard-main');
        if (mainContainer) mainContainer.scrollTop = 0;
        window.scrollTo(0, 0);
    }
};

window.switchDashboardSection = (sectionId, menuElement) => {
    if (!sectionId) return;
    document.body.style.overflow = 'auto';

    // 1. Cerrar modales flotantes sin reiniciar sección
    document.querySelectorAll('.modal-overlay:not(.dashboard-section)').forEach(m => {
        m.style.display = 'none';
    });

    // 2. Ocultar todas las secciones y activar solo la seleccionada
    document.querySelectorAll('.dashboard-section').forEach(sec => {
        sec.classList.remove('active-section');
        sec.style.setProperty('display', 'none', 'important');
    });

    const targetSection = document.getElementById(sectionId);
    if (targetSection) {
        targetSection.classList.add('active-section');
        targetSection.style.setProperty('display', 'block', 'important');
    }

    // 3. Sincronizar historial sin disparar regresos accidentales
    if (sectionId !== 'homeSection') {
        if (window.location.hash !== '#' + sectionId) {
            history.pushState({ section: sectionId }, '', '#' + sectionId);
        }
    } else if (window.location.hash) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    // 4. Sincronizar sidebar y bottom-nav
    window.syncMobileNavActive(sectionId);
    if (menuElement) {
        document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
        menuElement.classList.add('active');
    }

    // 5. En celular: cerrar el menú lateral automáticamente
    if (window.innerWidth <= 768) {
        window.closeMobileMenu();
    }

    // 6. Resetear scroll al top
    const mainContainer = document.querySelector('.dashboard-main');
    if (mainContainer) mainContainer.scrollTop = 0;
    window.scrollTo(0, 0);

    // 6.1 Gestor de Accesos: cargar Motor de Códigos IMAP (enlace, credenciales y reglas) en PC y móvil
    if (sectionId === 'accessManagerSection' && typeof window.initImapEnginePanel === 'function') {
        window.initImapEnginePanel();
    }

    // 7. Sincronizar indicador de pedidos pendientes si hay sesión activa
    if (currentUser && typeof window.updatePendingOrdersBellBadge === 'function') {
        window.updatePendingOrdersBellBadge();
    }
};

/* --- CONFIGURACIÓN DE WHATSAPP Y PAGOS (CENTRO DE PLANTILLAS AUTO-WA) --- */
const defaultWaRecordatorio = "¡Hola, *{nombre}*! Tu servicio de *{plataforma}* vence el *{fecha}*. Para renovar, usa estos datos:\n\n{pago}";
const defaultWaEntrega = `🎉 *¡Gracias por tu compra!*\n\nAquí tienes los datos de tu nueva cuenta de *{plataforma}*:\n\n📧 *Correo:* {correo}\n🔑 *Clave:* {pass}\n📌 *PIN:* {pin}\n\n📅 *Vence el:* {fecha}\n\n⚠️ *Reglas:* {reglas}\n\n¡Que disfrutes el contenido! 🍿`;
const defaultWaRenovacion = `🎉 *¡Renovación Exitosa, {nombre}!*\n\nTu servicio de *{plataforma}* ha sido renovado correctamente.\n📅 Nueva fecha de vencimiento: *{fecha}*\n\n🌐 *Tu Portal:* {link}\n🔑 *Código Web:* {codigo}\n\n¡Gracias por seguir confiando en nosotros! 🚀`;
const defaultPortal = "¡Hola, *{nombre}*! 👋\n\nPuedes consultar el estado de tu servicio de *{plataforma}* y tus datos de acceso en tiempo real desde tu portal web personal:\n\n🌐 *Link del Portal:* {link}\n📱 *WhatsApp:* {numero}\n🔑 *Código Web:* {codigo}\n\n_Guarda este mensaje para ingresar a consultar tus accesos cuando quieras._";

let activeWaTemplateTab = 'recordatorio';

window.switchWaTemplateTab = (tipo) => {
    activeWaTemplateTab = tipo;

    // 1. Actualizar botones de Segmented Control / Píldoras
    document.querySelectorAll('.wa-tpl-tab').forEach(btn => {
        const isCurrent = btn.getAttribute('data-type') === tipo;
        btn.classList.toggle('active', isCurrent);
        btn.style.background = isCurrent ? 'var(--mac-surface)' : 'transparent';
        btn.style.borderColor = isCurrent ? 'var(--mac-blue)' : 'transparent';
        btn.style.color = isCurrent ? 'var(--mac-text-main)' : 'var(--mac-text-secondary)';
        btn.style.fontWeight = isCurrent ? '700' : '600';
        btn.style.boxShadow = isCurrent ? '0 2px 8px rgba(0, 122, 255, 0.15)' : 'none';
    });

    // 2. Mostrar solo el textarea activo
    const mapTextareas = {
        'recordatorio': { id: 'editWaMessage', label: '📅 Plantilla de Recordatorio de Cobro:', vars: ['{nombre}', '{plataforma}', '{fecha}', '{precio}', '{moneda}', '{pago}', '{link}', '{portal}', '{tienda}', '{marca}', '{numero}', '{codigo}'] },
        'entrega': { id: 'editWaDeliveryMessage', label: '🍿 Plantilla de Entrega de Venta:', vars: ['{nombre}', '{plataforma}', '{correo}', '{pass}', '{profile}', '{pin}', '{fecha}', '{reglas}', '{bloqueCuentas}', '{link}', '{portal}', '{tienda}', '{marca}'] },
        'renovacion': { id: 'editWaRenewMessage', label: '🔄 Plantilla de Renovación Exitosa:', vars: ['{nombre}', '{plataforma}', '{fecha}', '{precio}', '{moneda}', '{link}', '{portal}', '{tienda}', '{marca}', '{numero}', '{codigo}'] },
        'portal': { id: 'editWaPortalMessage', label: '🌐 Plantilla de Link Portal Web:', vars: ['{nombre}', '{plataforma}', '{fecha}', '{link}', '{portal}', '{tienda}', '{marca}', '{numero}', '{codigo}'] }
    };

    Object.entries(mapTextareas).forEach(([key, cfg]) => {
        const el = document.getElementById(cfg.id);
        if (el) el.style.display = (key === tipo) ? 'block' : 'none';
    });

    const lbl = document.getElementById('waActiveTemplateLabel');
    if (lbl && mapTextareas[tipo]) lbl.innerText = mapTextareas[tipo].label;

    // 3. Renderizar chips clicables de Variables Disponibles
    const varsContainer = document.getElementById('waDynamicVarsContainer');
    if (varsContainer) {
        const allVars = ['{nombre}', '{plataforma}', '{fecha}', '{precio}', '{moneda}', '{pago}', '{correo}', '{pass}', '{profile}', '{pin}', '{reglas}', '{bloqueCuentas}', '{link}', '{portal}', '{tienda}', '{marca}', '{numero}', '{codigo}'];
        const recommended = mapTextareas[tipo]?.vars || allVars;
        // Mostrar primero las recomendadas de la pestaña y luego el resto
        const orderedVars = [...recommended, ...allVars.filter(v => !recommended.includes(v))];

        varsContainer.innerHTML = orderedVars.map(v => {
            const isRec = recommended.includes(v);
            const bg = isRec ? 'rgba(0, 122, 255, 0.12)' : 'var(--mac-surface)';
            const border = isRec ? 'rgba(0, 122, 255, 0.35)' : 'var(--mac-border)';
            const color = isRec ? 'var(--mac-blue)' : 'var(--mac-text-secondary)';
            return `<button type="button" onclick="window.insertWaVariable('${v}')"
                style="background: ${bg}; border: 1px solid ${border}; color: ${color}; font-size: 11.5px; font-weight: 700; font-family: monospace; padding: 4px 8px; border-radius: 6px; cursor: pointer; width: auto; margin: 0; transition: all 0.15s;">
                ${v}
            </button>`;
        }).join('');
    }
};

window.insertWaVariable = (variable) => {
    const mapIds = {
        'recordatorio': 'editWaMessage',
        'entrega': 'editWaDeliveryMessage',
        'renovacion': 'editWaRenewMessage',
        'portal': 'editWaPortalMessage'
    };
    const activeId = mapIds[activeWaTemplateTab] || 'editWaMessage';
    const textarea = document.getElementById(activeId);
    if (!textarea) return;

    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const before = textarea.value.substring(0, start);
    const after = textarea.value.substring(end);
    textarea.value = before + variable + after;
    textarea.focus();
    const newPos = start + variable.length;
    textarea.setSelectionRange(newPos, newPos);
};

window.restoreDefaultWaTemplate = () => {
    const defaults = {
        'recordatorio': { id: 'editWaMessage', text: defaultWaRecordatorio },
        'entrega': { id: 'editWaDeliveryMessage', text: defaultWaEntrega },
        'renovacion': { id: 'editWaRenewMessage', text: defaultWaRenovacion },
        'portal': { id: 'editWaPortalMessage', text: defaultPortal }
    };
    const current = defaults[activeWaTemplateTab];
    if (current) {
        const el = document.getElementById(current.id);
        if (el) el.value = current.text;
        window.showNotification("🔄 Plantilla restaurada al texto predeterminado.");
    }
};

window.openWaModal = () => {
    const elMsg = document.getElementById('editWaMessage');
    const elDel = document.getElementById('editWaDeliveryMessage');
    const elRen = document.getElementById('editWaRenewMessage');
    const elPor = document.getElementById('editWaPortalMessage');

    if (elMsg) elMsg.value = currentUserData.waTemplate || defaultWaRecordatorio;
    if (elDel) elDel.value = currentUserData.waDeliveryMessage || defaultWaEntrega;
    if (elRen) elRen.value = currentUserData.waRenewMessage || defaultWaRenovacion;
    if (elPor) elPor.value = currentUserData.waPortalMessage || defaultPortal;

    window.switchWaTemplateTab('recordatorio');
    document.getElementById('waModal').style.display = 'flex';
};

window.saveWaMessage = async () => {
    const btn = document.querySelector('#waModal .btn-primary');
    if (btn) { btn.innerText = "Guardando..."; btn.disabled = true; }
    try {
        const valRecordatorio = (document.getElementById('editWaMessage')?.value || '').trim() || defaultWaRecordatorio;
        const valEntrega = (document.getElementById('editWaDeliveryMessage')?.value || '').trim() || defaultWaEntrega;
        const valRenovacion = (document.getElementById('editWaRenewMessage')?.value || '').trim() || defaultWaRenovacion;
        const valPortal = (document.getElementById('editWaPortalMessage')?.value || '').trim() || defaultPortal;

        await updateDoc(doc(db, "users", currentUser.uid), {
            waTemplate: valRecordatorio,
            waDeliveryMessage: valEntrega,
            waRenewMessage: valRenovacion,
            waPortalMessage: valPortal
        });

        currentUserData.waTemplate = valRecordatorio;
        currentUserData.waDeliveryMessage = valEntrega;
        currentUserData.waRenewMessage = valRenovacion;
        currentUserData.waPortalMessage = valPortal;

        window.playAgcSound('save');
        window.showNotification("✅ Configuración de WhatsApp guardada.");
        window.closeModals();
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        if (btn) { btn.innerText = "Guardar Configuración"; btn.disabled = false; }
    }
};
// 🔥 NUEVO SISTEMA DE MEMORIA TEMPORAL PARA MÉTODOS DE PAGO
let tempPaymentMethods = [];

// --- MANEJO DE PESTAÑAS DENTRO DEL PERFIL ---
window.switchProfileTab = (tabId, element) => {
    document.querySelectorAll('.profile-tab-content').forEach(tab => tab.style.display = 'none');
    document.getElementById(tabId).style.display = 'block';
    document.querySelectorAll('.profile-tab-btn').forEach(btn => btn.classList.remove('active'));
    element.classList.add('active');
};

window.openUpgradeWa = () => {
    const adminPhone = "51961341323";
    const msg = encodeURIComponent("¡Hola! Quiero subir al Plan PRO o Plan VIP para desbloquear el Bot de WhatsApp, Campañas Masivas y Estados automáticos.");
    window.open(`https://wa.me/${adminPhone}?text=${msg}`, '_blank');
};

window.openUpgradeVipWa = () => {
    const adminPhone = "51961341323";
    const msg = encodeURIComponent("¡Hola! 👑 Quiero subir al *Plan VIP Platino* (S/ 45.00 / mes) para activar el Agente de Ventas y Soporte IA 24/7 en mi WhatsApp.");
    window.open(`https://wa.me/${adminPhone}?text=${msg}`, '_blank');
};

// --- ABRIR MODAL DE PERFIL MODIFICADO PARA VERIFICAR PLAN ---
window.openProfileModal = () => {
    // 1. Carga los datos de texto del perfil
    if (document.getElementById('editProfileName')) document.getElementById('editProfileName').value = currentUserData.name || '';
    const editCountryEl = document.getElementById('editProfileCountry');
    if (editCountryEl) {
        const rawCountry = String(currentUserData.country || '').trim();
        const hasOption = rawCountry && Array.from(editCountryEl.options).some(opt => opt.value === rawCountry);
        const safeCountry = hasOption ? rawCountry : 'Perú';
        editCountryEl.value = safeCountry;
        if (!currentUserData.country) currentUserData.country = safeCountry;
    }
    if (document.getElementById('editProfilePhone')) document.getElementById('editProfilePhone').value = currentUserData.phone || '';
    if (document.getElementById('editProfileAlias')) {
        document.getElementById('editProfileAlias').value = currentUserData.storeAlias || '';
        window.updateAliasPreviewUI(currentUserData.storeAlias || '');
    }
    if (document.getElementById('editReferencesLink')) document.getElementById('editReferencesLink').value = currentUserData.referencesLink || '';

    // Bloquear/Desbloquear Pasarelas según el plan
    const planActual = (currentUserData.plan_actual || 'demo').toLowerCase();
    const hasProFeatures = window.isUserAdmin() || planActual === 'pro' || planActual === 'vip' || planActual === 'elite';
    const btnPasarelas = document.getElementById('btnTabPasarelas');
    if (btnPasarelas) {
        btnPasarelas.style.display = hasProFeatures ? 'inline-block' : 'none';
    }

    // --- Cargar Pasarelas Antiguas ---
    if (document.getElementById('mpAccessTokenInput')) {
        document.getElementById('mpAccessTokenInput').value = currentUserData.mpAccessToken ? `APP_USR-***${currentUserData.mpAccessToken.slice(-5)}` : '';
    }
    if (document.getElementById('binanceApiKeyInput')) {
        document.getElementById('binanceApiKeyInput').value = currentUserData.binanceApiKey ? `***${currentUserData.binanceApiKey.slice(-5)}` : '';
    }
    if (document.getElementById('binanceSecretKeyInput')) {
        document.getElementById('binanceSecretKeyInput').value = currentUserData.binanceSecretKey ? `***${currentUserData.binanceSecretKey.slice(-5)}` : '';
    }

    // --- NUEVO: Cargar Pasarelas de Binance Pay ---
    if (document.getElementById('binancePayIdInput')) {
        document.getElementById('binancePayIdInput').value = currentUserData.binancePayId || '';
    }
    if (document.getElementById('binanceAliasInput')) {
        document.getElementById('binanceAliasInput').value = currentUserData.binanceAlias || '';
    }
    if (document.getElementById('binanceExchangeRateInput')) {
        document.getElementById('binanceExchangeRateInput').value = currentUserData.binanceExchangeRate || '';
    }
    // 2. Carga los chips de servicios y pagos
    if (typeof window.renderCustomServicesChips === 'function') window.renderCustomServicesChips();
    tempPaymentMethods = (currentUserData.paymentMethods || []).map(m => ({ ...m, isEditing: false }));
    window.renderPaymentMethodsList();

    // 3. VERIFICADOR DE PLAN PARA LA PESTAÑA DEL BOT
    if (hasProFeatures) {
        document.getElementById('botBasicWarning').style.display = 'none';
        document.getElementById('botProContent').style.display = 'block';
    } else {
        document.getElementById('botBasicWarning').style.display = 'block';
        document.getElementById('botProContent').style.display = 'none';
    }

    if (typeof window.renderBotSlots === 'function') {
        window.renderBotSlots();
    }
    if (typeof window.updateSoundToggleUI === 'function') {
        window.updateSoundToggleUI();
    }

    // 4. Reiniciar a la primera pestaña siempre que se abre
    const primeraPestana = document.querySelector('.profile-tab-btn');
    if (primeraPestana) window.switchProfileTab('tabPerfilMarca', primeraPestana);
};

// --- FUNCIÓN HÍBRIDA: ENVIAR CAMPAÑA MASIVA ---
window.sendMassCampaign = async () => {
    const msg = document.getElementById('campaignMessage').value.trim();
    const imgUrl = document.getElementById('campaignImage').value.trim();
    const dbFilter = document.getElementById('campaignDbClients').value;
    const externalRaw = document.getElementById('campaignExternal').value.trim();
    const platFilter = document.getElementById('campaignPlatformFilter').value;

    if (!msg) return window.showNotification("⚠️ Escribe un mensaje para tu campaña.");

    // 1. Recopilar clientes de la BD (Si lo seleccionó)
    let finalRecipients = [];
    const today = new Date(); today.setHours(0, 0, 0, 0);

    if (dbFilter === 'list_clientes' || dbFilter === 'list_soporte') {
        const listKey = dbFilter === 'list_soporte' ? 'soporte' : 'clientes';
        const taggedList = Array.isArray(currentUserData?.contactLists?.[listKey])
            ? currentUserData.contactLists[listKey]
            : [];
        taggedList.forEach(entry => {
            if (!entry) return;
            const entryPhone = String(entry.phone || '').trim();
            const entryJid = String(entry.jid || '').trim();
            if (entryPhone || entryJid) {
                finalRecipients.push({
                    phone: entryPhone,
                    jid: entryJid,
                    name: entry.name || 'amigo'
                });
            }
        });
    } else if (dbFilter !== 'none') {
        clients.forEach(c => {
            const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
            const diffDays = Math.ceil((exp - today) / 86400000);

            let apply = false;
            if (dbFilter === 'all') apply = true;
            if (dbFilter === 'expired' && diffDays < 0) apply = true;
            if (dbFilter === 'active' && diffDays >= 0) apply = true;

            if (platFilter && platFilter !== "" && (!c.platform || !c.platform.toLowerCase().includes(platFilter.toLowerCase()))) {
                apply = false;
            }

            if (apply && c.phone) {
                finalRecipients.push({ phone: c.phone, name: c.name || "amigo" });
            }
        });
    }

    // 2. Recopilar números externos
    if (externalRaw) {
        const extArray = externalRaw.split(',').map(n => n.trim()).filter(n => n !== '');
        extArray.forEach(num => {
            // Aseguramos que tenga el +
            let cleanNum = num.replace(/[^\d+]/g, '');
            if (cleanNum) {
                if (!cleanNum.startsWith('+')) cleanNum = '+' + cleanNum;
                finalRecipients.push({ phone: cleanNum, name: "amigo" });
            }
        });
    }

    // 3. Quitar duplicados por teléfono o JID (@lid / @s.whatsapp.net)
    const uniqueRecipients = [];
    const seenKeys = new Set();
    finalRecipients.forEach(r => {
        const digits = String(r.phone || '').replace(/\D/g, '');
        const dedupKey = digits.length >= 7 ? `tel:${digits.slice(-9)}` : (r.jid ? `jid:${String(r.jid).toLowerCase()}` : '');
        if (dedupKey && !seenKeys.has(dedupKey)) {
            seenKeys.add(dedupKey);
            uniqueRecipients.push(r);
        }
    });

    if (uniqueRecipients.length === 0) return window.showNotification("⚠️ No se encontraron destinatarios válidos.");

    // 4. Confirmación antes de disparar
    const confirm = await Swal.fire({
        title: 'Lanzar Campaña',
        text: `Se enviará tu promoción a ${uniqueRecipients.length} contacto(s) en modo Anti-Ban (uno por uno con pausas largas). ¿Continuar?`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, enviar ahora',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#007AFF',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    if (confirm.isConfirmed) {
        window.showNotification("🚀 Campaña enviada a la cola lenta de tu servidor.");

        try {
            await fetch('https://bot.panelagc.com/api/campana-masiva', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    distribuidorId: currentUser.uid,
                    clientes: uniqueRecipients,
                    imageUrl: imgUrl,
                    mensajeBase: msg
                })
            });
            // Limpiar campos
            document.getElementById('campaignMessage').value = '';
            document.getElementById('campaignImage').value = '';
            document.getElementById('campaignExternal').value = '';
            document.getElementById('campaignDbClients').value = 'none';
            document.getElementById('campaignPlatformFilter').value = '';
        } catch (e) {
            console.error("Error en campaña:", e);
        }
    }
};
// --- GENERADOR VISUAL DE LOS 10 SLOTS (5 ESTADOS + 5 GRUPOS) + AGENTE IA 24/7 ---
const DEFAULT_AGENT_STEPS = "1. Saludar y responder con precio claro en la moneda de la tienda.\n2. Indicar si hay entrega inmediata o si es a pedido.\n3. Compartir medios de pago o link de la tienda/portal.\n4. Pedir comprobante de pago (y correo si requiere invitación).";

window._tempAgentLearnedRules = [];
window._botConfigFormInitialized = false;

const escapeAgentHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

window.renderAgentLearnedRules = () => {
    const listEl = document.getElementById('autoAgentRulesList');
    if (!listEl) return;

    const rules = Array.isArray(window._tempAgentLearnedRules) ? window._tempAgentLearnedRules : [];
    if (rules.length === 0) {
        listEl.innerHTML = '<span class="agent-rules-empty">Sin reglas ni excepciones adicionales registradas.</span>';
        return;
    }

    listEl.innerHTML = rules.map((rule, idx) => `
        <div class="agent-rule-chip">
            <span class="agent-rule-chip-text">• ${escapeAgentHtml(rule)}</span>
            <button type="button" class="agent-rule-remove-btn" title="Quitar regla" aria-label="Quitar regla" onclick="window.removeAgentLearnedRule(${idx})">
                <i class='bx bx-x'></i>
            </button>
        </div>
    `).join('');
};

window.addAgentLearnedRule = () => {
    const inputEl = document.getElementById('autoAgentRulesInput');
    if (!inputEl) return;

    const cleanRule = inputEl.value.trim();
    if (!cleanRule) {
        window.showNotification("⚠️ Escribe una regla o excepción antes de agregarla.");
        inputEl.focus();
        return;
    }

    if (!Array.isArray(window._tempAgentLearnedRules)) {
        window._tempAgentLearnedRules = [];
    }

    const exists = window._tempAgentLearnedRules.some(r => String(r).trim().toLowerCase() === cleanRule.toLowerCase());
    if (exists) {
        window.showNotification("ℹ️ Esa regla ya está en la lista.");
        inputEl.value = '';
        return;
    }

    window._tempAgentLearnedRules.push(cleanRule);
    window._botConfigFormInitialized = true;
    inputEl.value = '';
    window.renderAgentLearnedRules();
};

window.removeAgentLearnedRule = (index) => {
    if (!Array.isArray(window._tempAgentLearnedRules)) return;
    if (index < 0 || index >= window._tempAgentLearnedRules.length) return;
    window._tempAgentLearnedRules.splice(index, 1);
    window._botConfigFormInitialized = true;
    window.renderAgentLearnedRules();
};

window.renderBotSlots = () => {
    const config = (currentUserData && currentUserData.botConfig) ? currentUserData.botConfig : {};

    // 1. Cargar configuración del Agente de Ventas y Soporte IA (24/7)
    const agentActiveEl = document.getElementById('autoAgentActive');
    const agentModeEl = document.getElementById('autoAgentMode');
    const agentToneEl = document.getElementById('autoAgentTone');
    const agentStepsEl = document.getElementById('autoAgentSteps');
    const agentInstructionsEl = document.getElementById('autoAgentInstructions');
    const agentRuleInputEl = document.getElementById('autoAgentRulesInput');

    const planActualBot = String(currentUserData?.plan_actual || 'demo').toLowerCase();
    const canUseAiAgent = window.isUserAdmin() || planActualBot === 'vip' || planActualBot === 'elite' || Boolean(config.agenteActivo);
    const vipLockNoticeEl = document.getElementById('agentVipLockNotice');
    if (vipLockNoticeEl) {
        vipLockNoticeEl.style.display = canUseAiAgent ? 'none' : 'flex';
    }

    if (agentActiveEl) {
        agentActiveEl.checked = canUseAiAgent ? Boolean(config.agenteActivo) : false;
        agentActiveEl.disabled = !canUseAiAgent;
    }
    [agentModeEl, agentToneEl, agentStepsEl, agentInstructionsEl, agentRuleInputEl].forEach(el => {
        if (el) el.disabled = !canUseAiAgent;
    });
    if (agentModeEl) {
        const savedMode = String(config.agenteModo || 'mixto').toLowerCase();
        agentModeEl.value = ['mixto', 'stock', 'pedido'].includes(savedMode) ? savedMode : 'mixto';
    }
    if (agentToneEl) {
        const savedTone = String(config.agenteTono || 'cercano').toLowerCase();
        agentToneEl.value = ['cercano', 'vendedor', 'formal'].includes(savedTone) ? savedTone : 'cercano';
    }
    if (agentStepsEl) {
        agentStepsEl.value = (typeof config.agenteSteps === 'string' && config.agenteSteps.trim() !== '')
            ? config.agenteSteps
            : DEFAULT_AGENT_STEPS;
    }
    if (agentInstructionsEl) {
        agentInstructionsEl.value = typeof config.agenteInstrucciones === 'string' ? config.agenteInstrucciones : '';
    }
    if (agentRuleInputEl) {
        agentRuleInputEl.value = '';
    }

    window._tempAgentLearnedRules = Array.isArray(config.agenteReglasAprendidas)
        ? config.agenteReglasAprendidas.map(r => String(r || '').trim()).filter(Boolean)
        : [];
    window.renderAgentLearnedRules();
    window._botConfigFormInitialized = true;

    // 2. Cargar Slots de Estados y Difusión en Grupos
    const contEstados = document.getElementById('statusSlotsContainer');
    const contGrupos = document.getElementById('groupSlotsContainer');
    if (!contEstados || !contGrupos) return;

    contEstados.innerHTML = '';
    contGrupos.innerHTML = '';

    const estados = config.estados || [];
    const grupos = config.gruposMensajes || [];

    // Pintar 5 Cajas de Estados en formato Tarjeta
    for (let i = 0; i < 5; i++) {
        const est = estados[i] || { texto: '', imgUrl: '' };
        contEstados.innerHTML += `
            <div style="background: rgba(255,255,255,0.02); padding: 15px; border-radius: 12px; border: 1px solid var(--mac-border); display: flex; flex-direction: column; gap: 8px; box-shadow: inset 0 2px 4px rgba(0,0,0,0.05);">
                <span style="font-size: 12px; font-weight: 800; color: var(--mac-blue); display: flex; align-items: center; gap: 5px;"><i class='bx bx-image'></i> Estado ${i + 1}</span>
                <input type="text" id="slotTxt_${i}" placeholder="Texto del estado..." value="${escapeAgentHtml(est.texto)}" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; box-sizing: border-box;">
                <input type="url" id="slotImg_${i}" placeholder="URL Imagen (Opcional)" value="${escapeAgentHtml(est.imgUrl)}" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; box-sizing: border-box;">
            </div>
        `;
    }

    // Pintar 5 Cajas de Grupos en formato Tarjeta
    for (let i = 0; i < 5; i++) {
        const grp = grupos[i] || { texto: '', imgUrl: '' };
        contGrupos.innerHTML += `
            <div style="background: rgba(255,255,255,0.02); padding: 15px; border-radius: 12px; border: 1px solid var(--mac-border); display: flex; flex-direction: column; gap: 8px; box-shadow: inset 0 2px 4px rgba(0,0,0,0.05);">
                <span style="font-size: 12px; font-weight: 800; color: var(--mac-orange); display: flex; align-items: center; gap: 5px;"><i class='bx bx-message-square-dots'></i> Mensaje ${i + 1}</span>
                <textarea id="grpTxt_${i}" rows="3" placeholder="Mensaje (Spintax permitido)..." style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; resize: none; box-sizing: border-box;">${escapeAgentHtml(grp.texto)}</textarea>
                <input type="url" id="grpImg_${i}" placeholder="URL Imagen (Opcional)" value="${escapeAgentHtml(grp.imgUrl)}" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; box-sizing: border-box;">
            </div>
        `;
    }

    // Cargar Checkboxes y Selects guardados
    const autoStatusActiveEl = document.getElementById('autoStatusActive');
    const autoStatusIntervalEl = document.getElementById('autoStatusInterval');
    const autoGroupActiveEl = document.getElementById('autoGroupActive');
    const autoGroupIntervalEl = document.getElementById('autoGroupInterval');
    if (autoStatusActiveEl) autoStatusActiveEl.checked = config.estadosActivos || false;
    if (autoStatusIntervalEl) autoStatusIntervalEl.value = config.estadosIntervaloHoras || 24;
    if (autoGroupActiveEl) autoGroupActiveEl.checked = config.gruposActivos || false;
    if (autoGroupIntervalEl) autoGroupIntervalEl.value = config.gruposIntervaloHoras || 2;
};

// --- EXTRAER GRUPOS DEL BOT ---
window.fetchWhatsAppGroups = async () => {
    const container = document.getElementById('waGroupsList');
    container.innerHTML = '<p style="text-align:center; font-size:12px; color:var(--mac-blue);">⏳ Conectando con tu WhatsApp para leer grupos...</p>';

    try {
        const response = await fetch(`https://bot.panelagc.com/api/obtener-grupos/${currentUser.uid}`);
        const data = await response.json();

        if (data.status === 'ok') {
            if (data.grupos.length === 0) {
                container.innerHTML = '<p style="font-size:12px; color:var(--mac-orange); text-align:center;">No perteneces a ningún grupo o el bot aún está cargando mensajes.</p>';
                return;
            }

            // Leemos los seleccionados en Firebase
            const savedGroups = (currentUserData.botConfig && currentUserData.botConfig.gruposTarget) ? currentUserData.botConfig.gruposTarget : [];

            container.innerHTML = '';
            data.grupos.forEach(g => {
                const isChecked = savedGroups.includes(g.id) ? 'checked' : '';
                container.innerHTML += `
                    <label style="display:flex; align-items:center; gap:8px; padding: 6px 0; border-bottom: 1px solid var(--mac-border); font-size: 13px; color: var(--mac-text-main); cursor: pointer;">
                        <input type="checkbox" class="wa-group-checkbox" value="${g.id}" ${isChecked}>
                        <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${g.name}</span>
                    </label>
                `;
            });
            window.showNotification(`✅ Se encontraron ${data.grupos.length} grupos.`);
        } else {
            container.innerHTML = `<p style="color:var(--mac-red); font-size:12px; text-align:center;">❌ Error: ${data.message}</p>`;
        }
    } catch (e) {
        container.innerHTML = `<p style="color:var(--mac-red); font-size:12px; text-align:center;">❌ No se pudo contactar al servidor.</p>`;
    }
};
window.renderPaymentMethodsList = () => {
    const container = document.getElementById('paymentMethodsContainer');
    if (!container) return;
    container.innerHTML = '';

    tempPaymentMethods.forEach((m, idx) => {
        if (m.isEditing) {
            // MODO EDICIÓN: Muestra el formulario para llenar los datos
            const div = document.createElement('div');
            div.style.cssText = "background: var(--mac-bg); border: 1px solid var(--mac-blue); border-radius: 12px; padding: 15px; margin-bottom: 10px; box-shadow: 0 4px 12px rgba(0,122,255,0.1);";

            // Permite previsualizar la foto temporal si acaba de subir una
            let imgPreview = m.qrUrl ? `<img src="${m.qrUrl}" style="width: 40px; height: 40px; border-radius: 8px; object-fit: cover; border: 1px solid var(--mac-border); flex-shrink: 0;">` : '';

            div.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                    <span style="font-size: 13px; font-weight: bold; color: var(--mac-blue);">${!m.bank ? 'Nuevo Método de Pago' : 'Editando Método'}</span>
                </div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
                    <div>
                        <label style="font-size: 11px; color: var(--mac-text-secondary);">Tipo (Banco/Billetera):</label>
                        <input type="text" id="pmBank_${idx}" placeholder="Ej: Yape, Plin..." value="${m.bank || ''}" autocomplete="off" data-lpignore="true" style="width: 100%; padding: 8px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 12px; box-sizing: border-box;">
                    </div>
                    <div>
                        <label style="font-size: 11px; color: var(--mac-text-secondary);">Número / Celular:</label>
                        <input type="text" id="pmNumber_${idx}" placeholder="Ej: 999 888 777" value="${m.number || ''}" autocomplete="off" data-lpignore="true" style="width: 100%; padding: 8px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 12px; box-sizing: border-box;">
                    </div>
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="font-size: 11px; color: var(--mac-text-secondary);">Nombre del Titular:</label>
                    <input type="text" id="pmHolder_${idx}" placeholder="Ej: Juan Pérez" value="${m.holder || ''}" autocomplete="off" data-lpignore="true" style="width: 100%; padding: 8px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 12px; box-sizing: border-box;">
                </div>
                <div style="display: flex; gap: 10px; align-items: center; margin-bottom: 15px;">
                    <div style="flex: 1;">
                        <label style="font-size: 11px; color: var(--mac-text-secondary);">QR de Pago (Opcional):</label>
                        <input type="file" accept="image/*" id="pmQrFile_${idx}" style="width: 100%; padding: 6px; font-size: 11px; background: var(--mac-surface); border: 1px solid var(--mac-border); border-radius: 6px; box-sizing: border-box; color: var(--mac-text-main);">
                    </div>
                    ${imgPreview}
                </div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                    <button type="button" class="btn-primary" style="width: 100%; margin: 0; padding: 10px; font-size: 12px; white-space: nowrap;" onclick="window.confirmPaymentMethod(${idx})"><i class='bx bx-check'></i> Confirmar</button>
                    <button type="button" class="btn-secondary" style="width: 100%; margin: 0; padding: 10px; font-size: 12px; white-space: nowrap;" onclick="window.cancelPaymentMethod(${idx})">Cancelar</button>
                </div>
            `;
            container.appendChild(div);
        } else {
            // MODO RESUMEN: Muestra la tarjetita compacta y elegante
            const div = document.createElement('div');
            div.style.cssText = "background: var(--mac-surface); border: 1px solid var(--mac-border); border-radius: 10px; padding: 12px 15px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;";

            const iconHtml = (m.qrUrl || m.fileObj)
                ? `<div style="width: 35px; height: 35px; background: rgba(0, 122, 255, 0.1); border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 18px; color: var(--mac-blue); border: 1px solid var(--mac-blue);"><i class='bx bx-qr-scan'></i></div>`
                : `<div style="width: 35px; height: 35px; background: var(--mac-bg); border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 18px; color: var(--mac-text-secondary); border: 1px solid var(--mac-border);"><i class='bx bxs-bank'></i></div>`;

            div.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px;">
                    ${iconHtml}
                    <div>
                        <strong style="color: var(--mac-text-main); font-size: 14px; display: block;">${m.bank}</strong>
                        <span style="color: var(--mac-text-secondary); font-size: 12px;">${m.number} ${m.holder ? '- ' + m.holder : ''}</span>
                    </div>
                </div>
                <div style="display: flex; gap: 5px;">
                    <button type="button" class="action-btn" style="padding: 6px; font-size: 14px; color: var(--mac-blue); border: 1px solid var(--mac-blue); background: transparent;" onclick="window.editPaymentMethod(${idx})"><i class='bx bx-edit'></i></button>
                    <button type="button" class="action-btn btn-del" style="padding: 6px; font-size: 14px;" onclick="window.deletePaymentMethod(${idx})"><i class='bx bx-trash'></i></button>
                </div>
            `;
            container.appendChild(div);
        }
    });
};

window.addPaymentMethod = () => {
    if (tempPaymentMethods.length >= 5) return window.showNotification("⚠️ Solo puedes tener hasta 5 métodos.");
    // Crea un formulario en blanco al final
    tempPaymentMethods.push({ bank: '', number: '', holder: '', qrUrl: '', isEditing: true });
    window.renderPaymentMethodsList();
};

window.editPaymentMethod = (idx) => {
    tempPaymentMethods[idx].isEditing = true;
    window.renderPaymentMethodsList();
};

window.cancelPaymentMethod = (idx) => {
    const m = tempPaymentMethods[idx];
    if (!m.bank && !m.number) {
        // Era uno nuevo y lo canceló, lo borramos de la lista
        tempPaymentMethods.splice(idx, 1);
    } else {
        // Lo estaba editando pero se arrepintió, vuelve a modo resumen
        m.isEditing = false;
    }
    window.renderPaymentMethodsList();
};

window.deletePaymentMethod = (idx) => {
    tempPaymentMethods.splice(idx, 1);
    window.renderPaymentMethodsList();
};

window.confirmPaymentMethod = (idx) => {
    const bank = document.getElementById(`pmBank_${idx}`).value.trim();
    const number = document.getElementById(`pmNumber_${idx}`).value.trim();
    const holder = document.getElementById(`pmHolder_${idx}`).value.trim();
    const fileInput = document.getElementById(`pmQrFile_${idx}`);

    if (!bank || !number) {
        return window.showNotification("⚠️ Ingresa al menos el Banco y el Número.");
    }

    const m = tempPaymentMethods[idx];
    m.bank = bank;
    m.number = number;
    m.holder = holder;

    // Si acaba de subir una foto, la guardamos temporalmente en memoria
    if (fileInput && fileInput.files.length > 0) {
        m.fileObj = fileInput.files[0];
        // Creamos una URL temporal para que la vea de inmediato si vuelve a editar
        m.qrUrl = URL.createObjectURL(m.fileObj);
    }

    m.isEditing = false;
    window.renderPaymentMethodsList();
};

window.saveProfile = async (triggerBtn = null) => {
    const phone = document.getElementById('editProfilePhone')?.value?.trim() || (currentUserData?.phone || '');
    const name = document.getElementById('editProfileName')?.value?.trim() || (currentUserData?.name || '');
    const country = document.getElementById('editProfileCountry')?.value || (currentUserData?.country || 'Perú');

    // --- NUEVO: Capturar datos de Pasarelas de Pago ---
    const mpAccessToken = document.getElementById('mpAccessTokenInput') ? document.getElementById('mpAccessTokenInput').value.trim() : '';
    const binanceApiKey = document.getElementById('binanceApiKeyInput') ? document.getElementById('binanceApiKeyInput').value.trim() : '';
    const binanceSecretKey = document.getElementById('binanceSecretKeyInput') ? document.getElementById('binanceSecretKeyInput').value.trim() : '';
    const binancePayId = document.getElementById('binancePayIdInput') ? document.getElementById('binancePayIdInput').value.trim() : '';
    const binanceAlias = document.getElementById('binanceAliasInput') ? document.getElementById('binanceAliasInput').value.trim() : '';
    const binanceExchangeRate = document.getElementById('binanceExchangeRateInput') ? parseFloat(document.getElementById('binanceExchangeRateInput').value) || null : null;

    if (!phone.startsWith('+')) return window.showNotification("⚠️ El teléfono DEBE incluir el código de país");

    const btn = (triggerBtn && triggerBtn.tagName === 'BUTTON')
        ? triggerBtn
        : (document.querySelector('#tabPerfilMarca button[onclick*="saveProfile"]') || document.querySelector('#profileSection .btn-primary'));
    const originalBtnHtml = btn ? btn.innerHTML : '';
    if (btn) { btn.innerText = "Guardando... ⏳"; btn.disabled = true; }

    try {
        const aliasEl = document.getElementById('editProfileAlias');
        const rawAlias = aliasEl ? aliasEl.value : (currentUserData.storeAlias || '');
        const finalAlias = window.normalizeStoreAlias(rawAlias);

        // Validar unicidad del alias en Firestore si no está vacío
        if (finalAlias) {
            const qAlias = query(collection(db, "users"), where("storeAlias", "==", finalAlias));
            const snapAlias = await getDocs(qAlias);
            const takenByOther = snapAlias.docs.some(d => d.id !== currentUser.uid);
            if (takenByOther) {
                window.showNotification("⚠️ Ese alias personalizado ya está en uso por otra tienda. Elige otro.");
                return;
            }
        }

        let logoUrl = currentUserData.logoUrl || null;
        const fileInput = document.getElementById('editLogoUpload');
        if (fileInput && fileInput.files.length > 0) {
            const file = fileInput.files[0];
            const storageRef = ref(storage, `logos/${currentUser.uid}`);
            await uploadBytes(storageRef, file);
            logoUrl = await getDownloadURL(storageRef);
        }

        let bannerUrl = currentUserData.bannerUrl || null;
        const bannerInput = document.getElementById('editBannerUpload');
        if (bannerInput && bannerInput.files.length > 0) {
            const fileBanner = bannerInput.files[0];
            const storageRefBanner = ref(storage, `banners/${currentUser.uid}`);
            await uploadBytes(storageRefBanner, fileBanner);
            bannerUrl = await getDownloadURL(storageRefBanner);
        }

        // Procesar métodos de pago manuales (sin campos undefined)
        let finalPaymentMethods = [];
        for (let i = 0; i < tempPaymentMethods.length; i++) {
            let m = tempPaymentMethods[i];

            if (m.isEditing) {
                m.bank = document.getElementById(`pmBank_${i}`)?.value?.trim() || '';
                m.number = document.getElementById(`pmNumber_${i}`)?.value?.trim() || '';
                m.holder = document.getElementById(`pmHolder_${i}`)?.value?.trim() || '';
                const fInput = document.getElementById(`pmQrFile_${i}`);
                if (fInput && fInput.files.length > 0) m.fileObj = fInput.files[0];
            }

            if (!m.bank && !m.number) continue;

            let finalQrUrl = m.qrUrl || '';

            if (m.fileObj) {
                const storageRefQR = ref(storage, `qrs/${currentUser.uid}_qr_${Date.now()}_${i}`);
                await uploadBytes(storageRefQR, m.fileObj);
                finalQrUrl = await getDownloadURL(storageRefQR);
            }

            finalPaymentMethods.push({
                bank: String(m.bank || ''),
                number: String(m.number || ''),
                holder: String(m.holder || ''),
                qrUrl: String(finalQrUrl || '')
            });
        }

        // Guardado defensivo de botConfig (preserva valores previos si el tab del bot no se ha renderizado)
        const prevBotConfig = currentUserData.botConfig || {};
        let estadosArray = [];
        let gruposArray = [];
        for (let i = 0; i < 5; i++) {
            const slotTxtEl = document.getElementById(`slotTxt_${i}`);
            const slotImgEl = document.getElementById(`slotImg_${i}`);
            const prevEstado = Array.isArray(prevBotConfig.estados) && prevBotConfig.estados[i] ? prevBotConfig.estados[i] : {};
            estadosArray.push({
                texto: slotTxtEl ? slotTxtEl.value.trim() : String(prevEstado.texto || ''),
                imgUrl: slotImgEl ? slotImgEl.value.trim() : String(prevEstado.imgUrl || '')
            });

            const grpTxtEl = document.getElementById(`grpTxt_${i}`);
            const grpImgEl = document.getElementById(`grpImg_${i}`);
            const prevGrupo = Array.isArray(prevBotConfig.gruposMensajes) && prevBotConfig.gruposMensajes[i] ? prevBotConfig.gruposMensajes[i] : {};
            gruposArray.push({
                texto: grpTxtEl ? grpTxtEl.value.trim() : String(prevGrupo.texto || ''),
                imgUrl: grpImgEl ? grpImgEl.value.trim() : String(prevGrupo.imgUrl || '')
            });
        }

        const groupCheckboxes = document.querySelectorAll('.wa-group-checkbox');
        const selectedGroups = groupCheckboxes.length > 0
            ? Array.from(groupCheckboxes).filter(cb => cb.checked).map(cb => cb.value)
            : (Array.isArray(prevBotConfig.gruposTarget) ? prevBotConfig.gruposTarget : []);

        const autoStatusEl = document.getElementById('autoStatusActive');
        const autoStatusIntEl = document.getElementById('autoStatusInterval');
        const autoGroupEl = document.getElementById('autoGroupActive');
        const autoGroupIntEl = document.getElementById('autoGroupInterval');

        const autoAgentActiveEl = document.getElementById('autoAgentActive');
        const autoAgentModeEl = document.getElementById('autoAgentMode');
        const autoAgentToneEl = document.getElementById('autoAgentTone');
        const autoAgentStepsEl = document.getElementById('autoAgentSteps');
        const autoAgentInstructionsEl = document.getElementById('autoAgentInstructions');
        const autoAgentRulesInputEl = document.getElementById('autoAgentRulesInput');

        const isBotFormReady = Boolean(window._botConfigFormInitialized);

        // Si escribió una regla en el input y presionó Guardar directamente, la sumamos sin perderla
        if (isBotFormReady && autoAgentRulesInputEl && autoAgentRulesInputEl.value.trim() !== '') {
            const pendingRule = autoAgentRulesInputEl.value.trim();
            if (!Array.isArray(window._tempAgentLearnedRules)) window._tempAgentLearnedRules = [];
            const alreadyInList = window._tempAgentLearnedRules.some(r => String(r).trim().toLowerCase() === pendingRule.toLowerCase());
            if (!alreadyInList) window._tempAgentLearnedRules.push(pendingRule);
            autoAgentRulesInputEl.value = '';
            window.renderAgentLearnedRules();
        }

        const prevLearnedRules = Array.isArray(prevBotConfig.agenteReglasAprendidas)
            ? prevBotConfig.agenteReglasAprendidas.map(r => String(r || '').trim()).filter(Boolean)
            : [];

        const finalAgentMode = (isBotFormReady && autoAgentModeEl)
            ? (['mixto', 'stock', 'pedido'].includes(autoAgentModeEl.value) ? autoAgentModeEl.value : 'mixto')
            : (['mixto', 'stock', 'pedido'].includes(prevBotConfig.agenteModo) ? prevBotConfig.agenteModo : 'mixto');

        const finalAgentTone = (isBotFormReady && autoAgentToneEl)
            ? (['cercano', 'vendedor', 'formal'].includes(autoAgentToneEl.value) ? autoAgentToneEl.value : 'cercano')
            : (['cercano', 'vendedor', 'formal'].includes(prevBotConfig.agenteTono) ? prevBotConfig.agenteTono : 'cercano');

        const finalAgentSteps = (isBotFormReady && autoAgentStepsEl)
            ? (autoAgentStepsEl.value.trim() || DEFAULT_AGENT_STEPS)
            : ((typeof prevBotConfig.agenteSteps === 'string' && prevBotConfig.agenteSteps.trim() !== '') ? prevBotConfig.agenteSteps : DEFAULT_AGENT_STEPS);

        const finalAgentInstructions = (isBotFormReady && autoAgentInstructionsEl)
            ? autoAgentInstructionsEl.value.trim()
            : (typeof prevBotConfig.agenteInstrucciones === 'string' ? prevBotConfig.agenteInstrucciones : '');

        const finalLearnedRules = isBotFormReady && Array.isArray(window._tempAgentLearnedRules)
            ? window._tempAgentLearnedRules.map(r => String(r || '').trim()).filter(Boolean)
            : prevLearnedRules;

        const planForAgentSave = String(currentUserData?.plan_actual || 'demo').toLowerCase();
        const allowSaveAgentActive = window.isUserAdmin() || planForAgentSave === 'vip' || planForAgentSave === 'elite' || Boolean(prevBotConfig.agenteActivo);

        const botConfig = {
            ...prevBotConfig,
            estadosActivos: (isBotFormReady && autoStatusEl) ? autoStatusEl.checked : Boolean(prevBotConfig.estadosActivos),
            estadosIntervaloHoras: (isBotFormReady && autoStatusIntEl) ? (parseInt(autoStatusIntEl.value) || 24) : (prevBotConfig.estadosIntervaloHoras || 24),
            estados: estadosArray,
            estadosLastRun: prevBotConfig.estadosLastRun || null,
            estadosCurrentIndex: prevBotConfig.estadosCurrentIndex || 0,

            gruposActivos: (isBotFormReady && autoGroupEl) ? autoGroupEl.checked : Boolean(prevBotConfig.gruposActivos),
            gruposIntervaloHoras: (isBotFormReady && autoGroupIntEl) ? (parseInt(autoGroupIntEl.value) || 2) : (prevBotConfig.gruposIntervaloHoras || 2),
            gruposMensajes: gruposArray,
            gruposTarget: selectedGroups,
            gruposLastRun: prevBotConfig.gruposLastRun || null,
            gruposCurrentIndex: prevBotConfig.gruposCurrentIndex || 0,

            agenteActivo: allowSaveAgentActive ? ((isBotFormReady && autoAgentActiveEl) ? autoAgentActiveEl.checked : Boolean(prevBotConfig.agenteActivo)) : false,
            agenteModo: finalAgentMode,
            agenteTono: finalAgentTone,
            agenteSteps: finalAgentSteps,
            agenteInstrucciones: finalAgentInstructions,
            agenteReglasAprendidas: finalLearnedRules
        };

        const formattedWaPayment = window.formatPaymentMethodsForWa(finalPaymentMethods);

        // --- OBJETO DE ACTUALIZACIÓN CON PASARELAS ---
        let updateData = {
            name: name,
            country: country,
            currency: getCurrencyForCountry(country),
            phone: phone,
            logoUrl: logoUrl,
            bannerUrl: bannerUrl,
            storeAlias: finalAlias,
            paymentMethods: finalPaymentMethods,
            waPaymentInfo: formattedWaPayment,
            botConfig: botConfig,
            binancePayId: binancePayId,
            binanceAlias: binanceAlias,
            binanceExchangeRate: binanceExchangeRate
        };

        // Solo guardamos si el usuario escribió algo, o si quiso borrarlas
        if (document.getElementById('mpAccessTokenInput')) {
            if (!mpAccessToken.includes('***')) updateData.mpAccessToken = mpAccessToken;
        }
        if (document.getElementById('binanceApiKeyInput')) {
            if (!binanceApiKey.includes('***')) updateData.binanceApiKey = binanceApiKey;
        }
        if (document.getElementById('binanceSecretKeyInput')) {
            if (!binanceSecretKey.includes('***')) updateData.binanceSecretKey = binanceSecretKey;
        }

        let binanceQrUrl = currentUserData.binanceQrUrl || null;
        const binanceQrInput = document.getElementById('binanceQrUpload');
        if (binanceQrInput && binanceQrInput.files.length > 0) {
            const fileQr = binanceQrInput.files[0];
            const storageRefQr = ref(storage, `qrs/${currentUser.uid}_binance_qr`);
            await uploadBytes(storageRefQr, fileQr);
            binanceQrUrl = await getDownloadURL(storageRefQr);
            updateData.binanceQrUrl = binanceQrUrl;
            currentUserData.binanceQrUrl = binanceQrUrl;
        }

        await updateDoc(doc(db, "users", currentUser.uid), updateData);

        // Actualizar la memoria global inmediatamente
        currentUserData.botConfig = botConfig;
        currentUserData.storeAlias = finalAlias;
        currentUserData.name = name;
        currentUserData.country = country;
        currentUserData.phone = phone;
        currentUserData.logoUrl = logoUrl;
        currentUserData.bannerUrl = bannerUrl;
        currentUserData.paymentMethods = finalPaymentMethods;
        currentUserData.waPaymentInfo = formattedWaPayment;
        currentUserData.binancePayId = binancePayId;
        currentUserData.binanceAlias = binanceAlias;
        currentUserData.binanceExchangeRate = binanceExchangeRate;

        if (updateData.mpAccessToken !== undefined) currentUserData.mpAccessToken = updateData.mpAccessToken;
        if (updateData.binanceApiKey !== undefined) currentUserData.binanceApiKey = updateData.binanceApiKey;
        if (updateData.binanceSecretKey !== undefined) currentUserData.binanceSecretKey = updateData.binanceSecretKey;

        globalCurrency = getCurrencyForCountry(country);
        currentUserData.currency = globalCurrency;

        // Reflejar alias normalizado y sincronizar links dinámicos en tiempo real
        if (aliasEl) aliasEl.value = finalAlias;
        window.updateAliasPreviewUI(finalAlias);
        window.syncDynamicLinksUI();

        // Actualización DOM
        const brandSidebar = document.getElementById('brandNameSidebar');
        if (brandSidebar) brandSidebar.innerText = name || 'Mi Panel';

        const mobileBrand = document.getElementById('mobileBrandName');
        if (mobileBrand) mobileBrand.innerText = name || 'Mi Panel';

        const logoSidebar = document.getElementById('brandLogoSidebar');
        if (logoSidebar && logoUrl) { logoSidebar.src = logoUrl; logoSidebar.style.display = 'block'; }

        const mobileLogo = document.getElementById('mobileBrandLogo');
        if (mobileLogo && logoUrl) { mobileLogo.src = logoUrl; mobileLogo.style.display = 'block'; }

        const costInput = document.getElementById('clientCost');
        if (costInput) costInput.placeholder = `Costo Proveedor (${globalCurrency})`;

        const priceInput = document.getElementById('clientPrice');
        if (priceInput) priceInput.placeholder = `Precio de Venta (${globalCurrency})`;

        window.playAgcSound('save');
        window.showNotification("✅ Perfil, alias y enlaces actualizados correctamente.");
        window.closeModals();

        if (document.getElementById('tableBody')) window.renderTable();
        if (document.getElementById('statsPanel')) window.toggleStats(true);

    } catch (e) {
        console.error("Error en saveProfile:", e);
        window.showNotification("Error al guardar perfil: " + e.message);
    } finally {
        if (btn) {
            if (originalBtnHtml) btn.innerHTML = originalBtnHtml;
            else btn.innerText = "Guardar Perfil";
            btn.disabled = false;
        }
    }
};

// --- NUEVO: GUARDAR PASARELAS DE PAGO (PRO) ---
window.saveGateways = async () => {
    let mpAccessToken = "";
    let binanceApiKey = "";
    let binanceSecretKey = "";
    let binancePayId = "";
    let binanceAlias = "";
    let binanceExchangeRate = null;

    // Atrapamos las cajas HTML
    const cajaMp = document.getElementById('mpAccessTokenInput');
    const cajaBinApi = document.getElementById('binanceApiKeyInput');
    const cajaBinSec = document.getElementById('binanceSecretKeyInput');
    const cajaBinPayId = document.getElementById('binancePayIdInput');
    const cajaBinAlias = document.getElementById('binanceAliasInput');
    const cajaBinRate = document.getElementById('binanceExchangeRateInput');

    // Extraemos sus valores
    if (cajaMp) mpAccessToken = cajaMp.value.trim();
    if (cajaBinApi) binanceApiKey = cajaBinApi.value.trim();
    if (cajaBinSec) binanceSecretKey = cajaBinSec.value.trim();
    if (cajaBinPayId) binancePayId = cajaBinPayId.value.trim();
    if (cajaBinAlias) binanceAlias = cajaBinAlias.value.trim();
    if (cajaBinRate) binanceExchangeRate = parseFloat(cajaBinRate.value) || null;

    const btn = document.querySelector('#tabPasarelas .btn-primary');
    const origText = btn ? btn.innerHTML : 'Guardar Pasarelas';

    if (btn) {
        btn.innerHTML = "Guardando... ⏳";
        btn.disabled = true;
    }

    try {
        // Empaquetamos los nuevos datos primero
        let updateData = {
            binancePayId: binancePayId,
            binanceAlias: binanceAlias,
            binanceExchangeRate: binanceExchangeRate
        };

        // Solo guardamos claves si hay texto y NO son asteriscos
        if (mpAccessToken && !mpAccessToken.includes('***')) updateData.mpAccessToken = mpAccessToken;
        if (binanceApiKey && !binanceApiKey.includes('***')) updateData.binanceApiKey = binanceApiKey;
        if (binanceSecretKey && !binanceSecretKey.includes('***')) updateData.binanceSecretKey = binanceSecretKey;

        // Si vació las cajas de claves, borramos de la BD
        if (mpAccessToken === '') updateData.mpAccessToken = null;
        if (binanceApiKey === '') updateData.binanceApiKey = null;
        if (binanceSecretKey === '') updateData.binanceSecretKey = null;

        // Actualizamos Firebase
        if (Object.keys(updateData).length > 0) {
            await updateDoc(doc(db, "users", currentUser.uid), updateData);

            // Actualizamos la memoria local de la página
            if (updateData.mpAccessToken !== undefined) currentUserData.mpAccessToken = updateData.mpAccessToken;
            if (updateData.binanceApiKey !== undefined) currentUserData.binanceApiKey = updateData.binanceApiKey;
            if (updateData.binanceSecretKey !== undefined) currentUserData.binanceSecretKey = updateData.binanceSecretKey;

            currentUserData.binancePayId = updateData.binancePayId;
            currentUserData.binanceAlias = updateData.binanceAlias;
            currentUserData.binanceExchangeRate = updateData.binanceExchangeRate;
        }

        window.showNotification("✅ Pasarelas de pago guardadas exitosamente.");
    } catch (e) {
        window.showNotification("Error al guardar pasarelas: " + e.message);
        console.error(e);
    } finally {
        if (btn) {
            btn.innerHTML = origText;
            btn.disabled = false;
        }
    }
};

window.openSuggestionModal = () => { document.getElementById('suggestionText').value = ''; document.getElementById('suggestionModal').style.display = 'flex'; };
window.sendSuggestion = async () => { const text = document.getElementById('suggestionText').value; if (!text) return window.showNotification("Escribe algo primero."); const btn = document.querySelector('#suggestionModal .btn-primary'); btn.innerText = "Enviando..."; btn.disabled = true; try { await addDoc(collection(db, "suggestions"), { userId: currentUser.uid, userName: currentUserData.name, text: text, date: new Date().toISOString(), approved: false }); window.showNotification("¡Gracias! 🚀"); window.closeModals(); } catch (e) { window.showNotification("Error: " + e.message); } finally { btn.innerText = "Enviar Idea 🚀"; btn.disabled = false; } };

window.openAccountModal = () => {
    const checked = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(cb => cb.value);
    if (checked.length === 0) return window.showNotification("⚠️ Primero selecciona las plataformas en el menú desplegable.");

    // Creamos/Mantenemos las pestañas según las plataformas elegidas
    const newMultiAccData = {};
    checked.forEach(plat => { newMultiAccData[plat] = multiAccData[plat] || window.getDefaultAccData(); });
    multiAccData = newMultiAccData;

    window.renderAccTabs(checked, 'accountModal');
    document.getElementById('accountModal').style.display = 'flex';
};

// 🪄 Creador de Pestañas
window.renderAccTabs = (platforms, modalType) => {
    const containerId = modalType === 'accountModal' ? 'accTabsContainer' : 'viewAccTabsContainer';
    const container = document.getElementById(containerId);
    if (!container) return;
    container.style.display = platforms.length > 1 ? 'flex' : 'none';
    container.innerHTML = '';

    platforms.forEach((plat, index) => {
        const tab = document.createElement('div');
        tab.className = `chrome-tab ${index === 0 ? 'active' : ''}`;
        tab.textContent = plat;
        tab.dataset.platform = plat;
        tab.onclick = () => window.switchAccTab(plat, modalType);
        container.appendChild(tab);
    });

    if (platforms.length > 0) window.switchAccTab(platforms[0], modalType);
    if (modalType === 'accountModal') {
        const btnDelPlat = document.getElementById('btnRemovePlatformTab');
        if (btnDelPlat) btnDelPlat.style.display = platforms.length > 1 ? 'inline-flex' : 'none';
    }
};

// 🪄 Cambiador de Pestañas
window.switchAccTab = (platform, modalType) => {
    currentActiveTab = platform;
    const containerId = modalType === 'accountModal' ? 'accTabsContainer' : 'viewAccTabsContainer';
    document.querySelectorAll(`#${containerId} .chrome-tab`).forEach(t => {
        const tabPlat = t.dataset.platform || t.textContent;
        t.classList.toggle('active', tabPlat === platform);
    });

    const data = multiAccData[platform] || window.getDefaultAccData();

    if (modalType === 'accountModal') {
        document.getElementById('accEmail').value = data.email || '';
        document.getElementById('accPassword').value = data.password || '';
        window.resetSecretInputMask('accPassword');
        document.getElementById('accProfile').value = data.profile || '';
        document.getElementById('accPin').value = data.pin || '';
        document.getElementById('accSaleType').value = data.saleType || 'Perfil';
        document.getElementById('accUnits').value = data.units || 1;
        if (document.getElementById('accMonths')) document.getElementById('accMonths').value = data.months || 1;
        document.getElementById('accDeviceName').value = data.deviceName || '';
        document.getElementById('accDeviceType').value = data.deviceType || '';
    } else {
        document.getElementById('viewAccSaleType').innerText = data.saleType || 'Perfil';
        document.getElementById('viewAccEmail').innerText = data.email || '-';
        document.getElementById('viewAccPassword').innerText = data.password || '-';
        document.getElementById('viewAccProfile').innerText = data.profile || '-';
        document.getElementById('viewAccPin').innerText = data.pin || '-';
        if (document.getElementById('viewAccMonths')) document.getElementById('viewAccMonths').innerText = data.months || '1';

        let deviceText = 'Sin configurar';
        if (data.deviceType) {
            let iconHtml = data.deviceType === 'TV' ? "<i class='bx bx-tv'></i>" : (data.deviceType === 'PC' ? "<i class='bx bx-laptop'></i>" : "<i class='bx bx-mobile-alt'></i>");
            deviceText = `${iconHtml} ${data.deviceType} ${data.deviceName ? '(' + data.deviceName + ')' : ''}`;
        }
        document.getElementById('viewAccDevice').innerHTML = deviceText;
        document.getElementById('viewAccUnits').innerText = data.units || '1';
    }
};

// 🪄 Auto-guardado al escribir en cada pestaña
window.updateActiveTab = (field, value) => {
    if (currentActiveTab && multiAccData[currentActiveTab]) multiAccData[currentActiveTab][field] = value;
};

window.confirmAccountData = () => {
    window.closeModals();
    const totalUnits = Object.values(multiAccData).reduce((sum, acc) => sum + (parseInt(acc.units) || 1), 0);
    const btn = document.getElementById('btnAccountData');
    btn.innerText = `✅ Datos Ingresados (${totalUnits} ud)`;
    btn.style.backgroundColor = "var(--mac-green)"; btn.style.color = "white";
};
window.removeCurrentPlatformFromCombo = () => {
    if (!currentActiveTab) return;
    const platToRemove = currentActiveTab;

    // 1. Quitar de multiAccData
    delete multiAccData[platToRemove];

    // 2. Desmarcar el checkbox en el formulario principal
    document.querySelectorAll('#checkboxDropdown input').forEach(cb => {
        if (cb.value === platToRemove) cb.checked = false;
    });

    // 3. Actualizar el texto del selector de plataformas
    const remaining = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value);
    const selectEl = document.getElementById('selectText');
    if (selectEl) {
        selectEl.textContent = remaining.length ? remaining.join(', ') : 'Plataforma(s)...';
        selectEl.classList.toggle('has-selection', remaining.length > 0);
    }

    // 4. Redibujar las pestañas del modal
    window.renderAccTabs(remaining, 'accountModal');
    window.showNotification(`🗑️ ${platToRemove} quitada del combo. Recuerda presionar Guardar.`);
};
function getBasePlatformName(raw) {
    let str = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!str) return '';
    // Elimina sufijos finales de perfiles duplicados como " (2)", " (3)", "(#2)" y normaliza espacios
    str = str.replace(/(?:\s*\(\s*#?\d+\s*\))+\s*$/g, '').replace(/\s+/g, ' ').trim();
    return str;
}
window.getBasePlatformName = getBasePlatformName;

function hasDuplicatePlatformSuffix(raw) {
    const clean = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return false;
    return getBasePlatformName(clean).toLowerCase() !== clean.toLowerCase();
}

function getPlatformUsageRule(rulesDB, platName, fallbackText = "Uso personal en el perfil asignado.") {
    const dbObj = (rulesDB && typeof rulesDB === 'object') ? rulesDB : {};
    const rawClean = String(platName ?? '').replace(/\s+/g, ' ').trim();
    if (!rawClean) return fallbackText;

    if (dbObj[rawClean] && String(dbObj[rawClean]).trim()) {
        return String(dbObj[rawClean]).trim();
    }

    const rawLower = rawClean.toLowerCase();
    const basePlat = getBasePlatformName(rawClean);
    const baseLower = basePlat.toLowerCase();
    const keys = Object.keys(dbObj);

    const exactKey = keys.find(k => String(k).replace(/\s+/g, ' ').trim().toLowerCase() === rawLower);
    if (exactKey && String(dbObj[exactKey]).trim()) {
        return String(dbObj[exactKey]).trim();
    }

    if (baseLower) {
        const baseKey = keys.find(k => getBasePlatformName(k).toLowerCase() === baseLower);
        if (baseKey && String(dbObj[baseKey]).trim()) {
            return String(dbObj[baseKey]).trim();
        }
        if (typeof window.platformsMatchForBinding === 'function') {
            const synKey = keys.find(k => window.platformsMatchForBinding(getBasePlatformName(k), basePlat));
            if (synKey && String(dbObj[synKey]).trim()) {
                return String(dbObj[synKey]).trim();
            }
        }
    }

    return fallbackText;
}
window.getPlatformUsageRule = getPlatformUsageRule;

function buildUniqueClientPlatformTabs(clientObj, rawPlatformStr = '') {
    const multiObj = (clientObj?.multiAccounts && typeof clientObj.multiAccounts === 'object' && !Array.isArray(clientObj.multiAccounts))
        ? clientObj.multiAccounts
        : null;
    const multiKeys = multiObj ? Object.keys(multiObj).map(k => String(k).replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
    const rawTokens = String(rawPlatformStr || clientObj?.platform || '')
        .split(',')
        .map(p => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean);

    if (multiKeys.length > 0) {
        const tabs = [...multiKeys];
        const existingSet = new Set(tabs.map(t => t.toLowerCase()));
        const baseCountInMulti = {};
        tabs.forEach(t => {
            const b = getBasePlatformName(t).toLowerCase();
            if (b) baseCountInMulti[b] = (baseCountInMulti[b] || 0) + 1;
        });

        const seenRawByBase = {};
        rawTokens.forEach(tok => {
            const tokLower = tok.toLowerCase();
            if (existingSet.has(tokLower)) {
                const b = getBasePlatformName(tok).toLowerCase();
                if (b) seenRawByBase[b] = (seenRawByBase[b] || 0) + 1;
                return;
            }
            const baseName = getBasePlatformName(tok) || tok;
            const baseLower = baseName.toLowerCase();
            seenRawByBase[baseLower] = (seenRawByBase[baseLower] || 0) + 1;
            if (seenRawByBase[baseLower] <= (baseCountInMulti[baseLower] || 0)) {
                return;
            }
            let candidate = tok;
            if (existingSet.has(candidate.toLowerCase())) {
                let sIdx = 2;
                while (existingSet.has(`${baseName} (${sIdx})`.toLowerCase())) sIdx++;
                candidate = `${baseName} (${sIdx})`;
            }
            tabs.push(candidate);
            existingSet.add(candidate.toLowerCase());
            baseCountInMulti[baseLower] = (baseCountInMulti[baseLower] || 0) + 1;
        });
        return tabs;
    }

    const dedupedTabs = [];
    const usedLower = new Set();
    rawTokens.forEach(tok => {
        const baseName = getBasePlatformName(tok) || tok;
        let candidate = tok;
        if (usedLower.has(candidate.toLowerCase())) {
            let sIdx = 2;
            while (usedLower.has(`${baseName} (${sIdx})`.toLowerCase())) sIdx++;
            candidate = `${baseName} (${sIdx})`;
        }
        dedupedTabs.push(candidate);
        usedLower.add(candidate.toLowerCase());
    });
    return dedupedTabs;
}

function mergeMultiAccountsPreservingDuplicates(existingMulti = {}, incomingMulti = {}) {
    const merged = {};
    Object.entries(existingMulti || {}).forEach(([k, v]) => {
        const cleanK = String(k || '').replace(/\s+/g, ' ').trim();
        if (cleanK) merged[cleanK] = JSON.parse(JSON.stringify(v || {}));
    });

    const usedLower = new Set(Object.keys(merged).map(k => k.toLowerCase()));
    Object.entries(incomingMulti || {}).forEach(([k, v]) => {
        const cleanK = String(k || '').replace(/\s+/g, ' ').trim();
        if (!cleanK) return;
        const baseName = getBasePlatformName(cleanK) || cleanK;
        let targetKey = cleanK;
        if (usedLower.has(targetKey.toLowerCase())) {
            let sIdx = 2;
            while (usedLower.has(`${baseName} (${sIdx})`.toLowerCase())) sIdx++;
            targetKey = `${baseName} (${sIdx})`;
        }
        merged[targetKey] = JSON.parse(JSON.stringify(v || {}));
        usedLower.add(targetKey.toLowerCase());
    });
    return merged;
}

window.viewAccountData = (id) => {
    const c = clients.find(x => x.id === id);
    if (!c) return;

    // Soporta clientes con pestañas duplicadas tipo "HBO Max" + "HBO Max (2)" y clientes legacy
    const activePlatforms = buildUniqueClientPlatformTabs(c, c.platform);
    multiAccData = {};
    if (c.multiAccounts && typeof c.multiAccounts === 'object' && Object.keys(c.multiAccounts).length > 0) {
        activePlatforms.forEach(p => {
            const basePlat = getBasePlatformName(p);
            multiAccData[p] = c.multiAccounts[p]
                || (p === activePlatforms[0] ? c.multiAccounts[basePlat] : null)
                || { email: c.accountEmail, password: c.accountPassword, profile: c.accountProfile, pin: c.accountPin, saleType: c.accountSaleType, units: c.accountUnits, deviceName: c.accountDeviceName, deviceType: c.accountDeviceType };
        });
    } else {
        activePlatforms.forEach(p => {
            multiAccData[p] = { email: c.accountEmail, password: c.accountPassword, profile: c.accountProfile, pin: c.accountPin, saleType: c.accountSaleType, units: c.accountUnits, deviceName: c.accountDeviceName, deviceType: c.accountDeviceType };
        });
    }

    const platformsKeys = Object.keys(multiAccData);
    window.renderAccTabs(platformsKeys, 'viewModal');

    document.getElementById('viewAccProvider').innerText = c.providerName || 'Sin especificar';
    document.getElementById('viewAccPortalCode').innerText = c.portalCode || 'Sin Código';
    document.getElementById('viewAccountModal').style.display = 'flex';
};

window.openManageModal = (id, name, isActive, planActual) => {
    currentManageUserId = id;
    document.getElementById('manageUserName').innerText = name;
    document.getElementById('manageAction').value = isActive ? "true" : "false";

    const p = (planActual || 'demo').toLowerCase();
    const durationSelect = document.getElementById('manageDuration');

    // Si es plan básico, ocultar opciones temporales. Si es PRO, permitirlas.
    if (p === 'basico') {
        durationSelect.style.display = 'none';
        durationSelect.value = 'permanent';
    } else {
        durationSelect.style.display = 'block';
        durationSelect.value = 'permanent';
    }

    window.toggleDurationFields();
    document.getElementById('adminManageModal').style.display = 'flex';
};
window.toggleDurationFields = () => { document.getElementById('temporaryFields').style.display = document.getElementById('manageDuration').value === 'temporary' ? 'flex' : 'none'; };
window.toggleTempType = () => { document.getElementById('manageDays').style.display = document.getElementById('manageTempType').value === 'days' ? 'block' : 'none'; };
window.saveManageStatus = async () => {
    const action = document.getElementById('manageAction').value === "true";
    const duration = document.getElementById('manageDuration').value;
    let activeUntil = null, suspendedUntil = null;

    if (duration === 'temporary') {
        const targetDate = new Date();
        if (document.getElementById('manageTempType').value === '3hours') {
            targetDate.setHours(targetDate.getHours() + 3);
        } else {
            targetDate.setDate(targetDate.getDate() + 30);
        }
        if (action === true) activeUntil = targetDate.toISOString();
        else suspendedUntil = targetDate.toISOString();
    }

    const btn = document.querySelector('#adminManageModal .btn-primary');
    btn.innerText = "Guardando..."; btn.disabled = true;

    try {
        await updateDoc(doc(db, "users", currentManageUserId), { active: action, activeUntil: activeUntil, suspendedUntil: suspendedUntil });
        window.showNotification("Configuración aplicada.");
        window.closeModals();
        loadAdminData();
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        btn.innerText = "Guardar y Aplicar"; btn.disabled = false;
    }
};
/* --- SISTEMA DE GESTIÓN DE PLANES (ADMIN) --- */
let currentPlanUserId = null;

window.openPlanModal = (id, name, planActual) => {
    currentPlanUserId = id;
    document.getElementById('planUserName').innerText = name;
    document.getElementById('newPlanSelect').value = planActual || 'demo';
    document.getElementById('planModal').style.display = 'flex';
};

window.savePlan = async () => {
    const btn = document.querySelector('#planModal .btn-primary');
    const originalText = btn.innerText;
    btn.innerText = "Guardando... ⏳";
    btn.disabled = true;

    const nuevoPlan = document.getElementById('newPlanSelect').value;

    // Asignación matemática de límites según tu modelo de negocio
    let limite = 20;
    let dias = 3;

    if (nuevoPlan === 'basico') {
        limite = 100;
        dias = 30;
    } else if (nuevoPlan === 'pro' || nuevoPlan === 'vip' || nuevoPlan === 'elite') {
        limite = 9999; // Ilimitado
        dias = 30;
    }

    // Calculamos la nueva fecha de vencimiento
    const fechaActual = new Date();
    const fechaVencimiento = new Date();
    fechaVencimiento.setDate(fechaActual.getDate() + dias);

    try {
        const planUpdateData = {
            plan_actual: nuevoPlan,
            limite_clientes: limite,
            vencimiento_plan: fechaVencimiento.toISOString()
        };
        if (nuevoPlan === 'basico' || nuevoPlan === 'pro' || nuevoPlan === 'vip' || nuevoPlan === 'elite') {
            planUpdateData.active = true;
            planUpdateData.activeUntil = null;
        }
        await updateDoc(doc(db, "users", currentPlanUserId), planUpdateData);

        window.showNotification(`Plan ${nuevoPlan.toUpperCase()} activado con éxito 💎`);
        window.closeModals();
        loadAdminData(); // Recarga la tabla para ver el cambio instantáneo
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        btn.innerText = originalText;
        btn.disabled = false;
    }
};
/* --- CARGA DEL PANEL GLOBAL (ADMIN) --- */
let adminUsersCache = []; // Memoria caché para no recargar de Firebase

window.toggleAdminPlanFilter = () => {
    const status = document.getElementById('adminFilterStatus').value;
    document.getElementById('adminFilterPlan').style.display = status === 'active' ? 'block' : 'none';
    window.renderAdminUsers();
};

window.renderAdminUsers = () => {
    const tbody = document.getElementById('adminTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const statusFilter = document.getElementById('adminFilterStatus')?.value || 'all';
    const planFilter = document.getElementById('adminFilterPlan')?.value || 'all';

    let count = 0;
    adminUsersCache.forEach((data) => {
        const isActive = data.active !== false; // Activo por defecto salvo false explícito
        // Filtrado por estado
        if (statusFilter === 'active' && !isActive) return;
        if (statusFilter === 'inactive' && isActive) return;

        // Filtrado por plan
        const userPlan = (data.plan_actual || 'demo').toLowerCase();
        if (statusFilter === 'active' && planFilter !== 'all' && userPlan !== planFilter) return;

        count++;
        const id = data.id;
        const statusHtml = isActive ? `<span class="status active">Activado</span>` : `<span class="status expired">Suspendido</span>`;
        let expText = "";
        if (isActive && data.activeUntil) {
            expText = `<br><span style="font-size:11px; color:var(--mac-text-secondary);">Vence: ${new Date(data.activeUntil).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>`;
        } else if (!isActive && data.suspendedUntil) {
            expText = `<br><span style="font-size:11px; color:var(--mac-text-secondary);">Hasta: ${new Date(data.suspendedUntil).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>`;
        }

        const planDisplay = userPlan.toUpperCase();
        const planColor = (planDisplay === 'PRO' || planDisplay === 'ELITE') ? 'var(--mac-blue)' : (planDisplay === 'BASICO' ? 'var(--mac-green)' : 'var(--mac-text-secondary)');
        const planBadgeCellHtml = userPlan === 'vip'
            ? `<span class="badge-vip-platinum">VIP</span>`
            : `<strong style="color: ${planColor};">${planDisplay}</strong>`;
        const safeName = (data.name || 'Usuario').replace(/'/g, "\\'");
        const displayName = data.name || 'Sin nombre';
        const displayEmail = data.email || '-';
        const displayPhone = data.phone || '-';
        const displayCountry = data.country || '-';

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="Nombre"><strong>${displayName}</strong></td>
            <td data-label="País">${displayCountry}</td>
            <td data-label="Correo">${displayEmail}</td>
            <td data-label="Teléfono">${displayPhone}</td>
            <td data-label="Plan">${planBadgeCellHtml}</td>
            <td data-label="Estado">${statusHtml}${expText}</td>
            <td data-label="Acción" class="actions-cell" style="display: flex; gap: 5px;">
                <button class="action-btn" style="border: 1px solid var(--mac-border); background: transparent;" onclick="window.openManageModal('${id}', '${safeName}', ${isActive}, '${data.plan_actual || 'demo'}')">⚙️ Estado</button>
                <button class="action-btn" style="border: 1px solid var(--mac-blue); color: var(--mac-blue); background: transparent;" onclick="window.openPlanModal('${id}', '${safeName}', '${data.plan_actual || 'demo'}')">💎 Plan</button>
            </td>`;
        tbody.appendChild(tr);
    });

    if (count === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 25px; color: var(--mac-text-secondary);">No hay distribuidores que coincidan con los filtros seleccionados.</td></tr>`;
    }
};

async function loadAdminData() {
    const tbody = document.getElementById('adminTableBody');
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 25px; color: var(--mac-text-secondary);"><i class='bx bx-loader-alt bx-spin' style="font-size:22px; vertical-align:middle; margin-right:8px;"></i> Cargando distribuidores...</td></tr>`;
    }

    // 1. Cargar Usuarios de forma independiente y segura
    try {
        const qUsers = await getDocs(collection(db, "users"));
        adminUsersCache = [];
        const currentUid = currentUser?.uid || localStorage.getItem('agc_owner_uid');
        qUsers.forEach((d) => {
            const uData = d.data() || {};
            const uEmail = String(uData.email || '').trim().toLowerCase();
            // Descartar al administrador maestro o usuario admin actual
            if (d.id === currentUid || uEmail === 'admin@akaza.com' || (uData.role === 'admin' && !uData.plan_actual)) {
                return;
            }
            adminUsersCache.push({ id: d.id, ...uData });
        });
        window.toggleAdminPlanFilter();
    } catch (errUsers) {
        console.error("Error al cargar usuarios de Firestore:", errUsers);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 20px; color: var(--mac-red, #ff3b30);">Error al cargar distribuidores: ${errUsers.message}</td></tr>`;
        }
    }

    // 2. Cargar Sugerencias de forma aislada
    try {
        const sBody = document.getElementById('adminSuggestionsBody');
        if (sBody) {
            const qSuggestions = await getDocs(collection(db, "suggestions"));
            sBody.innerHTML = '';
            let arrS = [];
            qSuggestions.forEach(d => arrS.push({ id: d.id, ...d.data() }));
            arrS.sort((a, b) => new Date(b.date) - new Date(a.date));

            arrS.forEach(s => {
                const tr = document.createElement('tr');
                tr.innerHTML = `<td>${new Date(s.date).toLocaleDateString('es-ES')}</td><td><strong>${s.userName || 'Anónimo'}</strong></td><td style="color:var(--mac-text-secondary);">${s.text || ''}</td><td>${s.approved ? '<span style="color:var(--mac-green);font-weight:bold;">✅ Aprobada</span>' : '<span style="color:var(--mac-orange);font-weight:bold;">⏳ Pendiente</span>'}</td><td class="actions-cell">${s.approved ? '' : `<button class="action-btn btn-wa" onclick="window.approveSuggestion('${s.id}')">✔️ Aprobar</button>`} <button class="action-btn btn-del" onclick="window.deleteSuggestion('${s.id}')">🗑️</button></td>`;
                sBody.appendChild(tr);
            });
        }
    } catch (errSug) {
        console.warn("Error al cargar sugerencias:", errSug);
    }

    // 3. Cargar Noticias de forma aislada
    try {
        const nBody = document.getElementById('adminNewsBody');
        if (nBody) {
            const qNews = await getDocs(collection(db, "news"));
            nBody.innerHTML = '';
            let arrN = [];
            qNews.forEach(d => arrN.push({ id: d.id, ...d.data() }));

            arrN.sort((a, b) => {
                if (a.isPinned && !b.isPinned) return -1;
                if (!a.isPinned && b.isPinned) return 1;
                return new Date(b.fechaIso) - new Date(a.fechaIso);
            });

            arrN.forEach(n => {
                const dateStr = n.fechaIso ? new Date(n.fechaIso).toLocaleDateString('es-ES') : '-';
                const imgHtml = n.img ? `<a href="${n.img}" target="_blank" style="color:var(--mac-blue); font-size:12px;">Ver Foto</a>` : '<span style="font-size:12px; color:var(--mac-text-secondary);">Sin foto</span>';

                const titleSafe = n.titulo ? n.titulo.replace(/'/g, "\\'").replace(/"/g, '&quot;') : '';
                const descSafe = n.desc ? n.desc.replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/\n/g, '\\n') : '';

                const pinnedIcon = n.isPinned ? '<i class="bx bxs-pin" style="color: var(--mac-orange); margin-right: 5px;" title="Noticia Fijada"></i>' : '';
                const pinBtnColor = n.isPinned ? 'var(--mac-orange)' : 'var(--mac-text-secondary)';

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${dateStr}</td>
                    <td>${pinnedIcon}<strong>${n.titulo || ''}</strong></td>
                    <td>${imgHtml}</td>
                    <td class="actions-cell" style="display: flex; gap: 5px;">
                        <button class="action-btn" style="border: 1px solid ${pinBtnColor}; color: ${pinBtnColor}; background: transparent;" onclick="window.togglePinNews('${n.id}', ${!!n.isPinned})" title="Fijar / Desfijar"><i class='bx bx-pin'></i></button>
                        <button class="action-btn" style="border: 1px solid var(--mac-blue); color: var(--mac-blue); background: transparent;" onclick="window.startEditNews('${n.id}', '${titleSafe}', '${descSafe}', '${n.img || ''}')"><i class='bx bx-edit-alt'></i></button>
                        <button class="action-btn btn-del" onclick="window.deleteNews('${n.id}')"><i class='bx bx-trash'></i></button>
                    </td>`;
                nBody.appendChild(tr);
            });
        }
    } catch (errNews) {
        console.warn("Error al cargar noticias:", errNews);
    }
}
window.loadAdminData = loadAdminData;

/* --- FUNCIONES DE ADMINISTRAR NOTICIAS --- */
window.startEditNews = (id, title, desc, img) => {
    editingNewsId = id;
    editingNewsOldImg = img;

    document.getElementById('newsInputTitle').value = title;
    document.getElementById('newsInputDesc').value = desc;

    const btnSubmit = document.getElementById('btnSubmitNews');
    if (btnSubmit) btnSubmit.innerHTML = "<i class='bx bx-save'></i> Guardar Cambios";

    const btnCancel = document.getElementById('btnCancelEditNews');
    if (btnCancel) btnCancel.style.display = 'block';

    document.getElementById('newsInputTitle').scrollIntoView({ behavior: 'smooth' });
};

window.cancelEditNews = () => {
    editingNewsId = null;
    editingNewsOldImg = null;

    document.getElementById('newsInputTitle').value = '';
    document.getElementById('newsInputDesc').value = '';
    document.getElementById('newsInputImg').value = '';

    const btnSubmit = document.getElementById('btnSubmitNews');
    if (btnSubmit) btnSubmit.innerHTML = "<i class='bx bx-send'></i> Publicar Noticia a Todos";

    const btnCancel = document.getElementById('btnCancelEditNews');
    if (btnCancel) btnCancel.style.display = 'none';
};

window.saveNews = async () => {
    const title = document.getElementById('newsInputTitle').value;
    const desc = document.getElementById('newsInputDesc').value;
    const fileInput = document.getElementById('newsInputImg');

    if (!title || !desc) return window.showNotification("Falta título o descripción");

    const btn = document.getElementById('btnSubmitNews') || document.querySelector('#adminView .btn-primary');
    const origText = btn.innerHTML;
    btn.innerText = "Procesando... ⏳";
    btn.disabled = true;

    try {
        let imgUrl = editingNewsOldImg || ""; // Si editamos, usamos la antigua por defecto

        // Si el admin sube una nueva imagen, la reemplazamos
        if (fileInput.files.length > 0) {
            const file = fileInput.files[0];
            const storageRef = ref(storage, `news/${Date.now()}_${file.name}`);
            await uploadBytes(storageRef, file);
            imgUrl = await getDownloadURL(storageRef);
        }

        if (editingNewsId) {
            // MODO EDICIÓN
            await updateDoc(doc(db, "news", editingNewsId), {
                titulo: title,
                desc: desc,
                img: imgUrl
            });
            window.showNotification("Noticia actualizada con éxito ✏️");
            window.cancelEditNews();
        } else {
            // MODO CREACIÓN
            await addDoc(collection(db, "news"), {
                titulo: title,
                desc: desc,
                img: imgUrl,
                fechaIso: new Date().toISOString(),
                isPinned: false
            });

            // 🔥 EL GATILLO DEL MEGÁFONO (Avisa al bot para que haga sonar los celulares)
            fetch('https://bot.panelagc.com/api/notificar-noticia', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    titulo: '📢 Nueva Noticia A.G.C.',
                    cuerpo: title
                })
            }).catch(e => console.error("Error al notificar al bot:", e));

            window.showNotification("Noticia publicada con éxito 📢");
            document.getElementById('newsInputTitle').value = '';
            document.getElementById('newsInputDesc').value = '';
            fileInput.value = '';
        }

        loadAdminData(); // Recarga la tabla
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        // Restaurar estado del botón si hubo error o si fue creación
        if (!editingNewsId) {
            btn.innerHTML = "<i class='bx bx-send'></i> Publicar Noticia a Todos";
        }
        btn.disabled = false;
    }
};

window.deleteNews = async (id) => {
    // ... tu código de deleteNews se queda igual ...
    if (confirm("¿Seguro que deseas eliminar esta noticia de todos los paneles?")) {
        await deleteDoc(doc(db, "news", id));
        window.showNotification("Noticia eliminada");
        loadAdminData();
    }
};
window.togglePinNews = async (id, currentStatus) => {
    try {
        await updateDoc(doc(db, "news", id), {
            isPinned: !currentStatus
        });
        window.showNotification(currentStatus ? "Noticia desfijada" : "Noticia fijada 📌");
        loadAdminData(); // Recarga la tabla
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};
window.approveSuggestion = async (id) => { await updateDoc(doc(db, "suggestions", id), { approved: true }); window.showNotification("Idea aprobada."); loadAdminData(); };
window.deleteSuggestion = async (id) => { if (confirm("¿Eliminar sugerencia?")) { await deleteDoc(doc(db, "suggestions", id)); loadAdminData(); } };

let allClientsLoaded = false;
window._loadingAllClients = false;

window.normalizeProfileNumber = (p) => {
    if (p === undefined || p === null) return '';
    return String(p).match(/\d+/)?.[0] || String(p).trim().toLowerCase();
};

window.setDefaultYear2026 = (resetValue = false) => {
    const expInput = document.getElementById('expirationDate');
    if (!expInput) return;

    const getDefault2026Date = () => {
        const now = new Date();
        now.setDate(now.getDate() + 30);
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        return `2026-${mm}-${dd}`;
    };

    const enforceYear2026 = () => {
        if (!expInput.value) return;
        const parts = expInput.value.split('-');
        if (parts.length === 3 && parseInt(parts[0]) < 2000) {
            expInput.value = `2026-${parts[1]}-${parts[2]}`;
        }
    };

    if (!expInput.dataset.year2026Bound) {
        expInput.dataset.year2026Bound = 'true';
        expInput.addEventListener('focus', () => {
            if (!expInput.value) {
                expInput.value = getDefault2026Date();
            } else {
                enforceYear2026();
            }
        });
        expInput.addEventListener('click', () => {
            if (!expInput.value) {
                expInput.value = getDefault2026Date();
            }
        });
        expInput.addEventListener('change', enforceYear2026);
        expInput.addEventListener('blur', enforceYear2026);
    }

    if (resetValue && !editingClientId) {
        expInput.value = getDefault2026Date();
    } else if (expInput.value) {
        enforceYear2026();
    }
};
setTimeout(() => window.setDefaultYear2026(true), 300);

window.ensureAllClientsLoaded = async () => {
    if (allClientsLoaded || window._loadingAllClients || !currentUser?.uid) return;
    window._loadingAllClients = true;
    try {
        const lmc = document.getElementById('loadMoreContainer');
        if (lmc) lmc.style.display = 'none';

        const qAll = query(collection(db, "clients"), where("userId", "==", currentUser.uid));
        const snapAll = await getDocs(qAll);

        const clientMap = new Map();
        clients.forEach(c => { if (c && c.id) clientMap.set(c.id, c); });
        snapAll.forEach(d => {
            clientMap.set(d.id, { id: d.id, ...d.data() });
        });

        clients = Array.from(clientMap.values());
        allClientsLoaded = true;
        window.renderTable();
    } catch (e) {
        console.error("Error cargando todos los clientes para búsqueda:", e);
    } finally {
        window._loadingAllClients = false;
    }
};

async function loadUserClients() {
    document.getElementById('tableLoader').style.display = 'block';
    document.getElementById('mainTable').style.display = 'none';
    if (document.getElementById('loadMoreContainer')) document.getElementById('loadMoreContainer').style.display = 'none';
    clients = [];
    allClientsLoaded = true;

    try {
        // Sin limit(30): carga todos tus clientes para ordenarlos correctamente desde el inicio
        const q = query(collection(db, "clients"), where("userId", "==", currentUser.uid));
        const snapshot = await getDocs(q);

        snapshot.forEach((d) => { clients.push({ id: d.id, ...d.data() }); });
        window.renderTable();
        document.getElementById('tableLoader').style.display = 'none';
        document.getElementById('mainTable').style.display = 'table';
        if (typeof window.updatePendingOrdersBellBadge === 'function') {
            window.updatePendingOrdersBellBadge();
        }
    } catch (e) {
        window.showNotification("Error leyendo clientes: " + e.message);
        console.error(e);
    }
}

window.loadMoreClients = async () => {
    if (!lastVisibleDoc) return;
    const btn = document.querySelector('#loadMoreContainer button');
    btn.innerText = "Cargando..."; btn.disabled = true;

    try {
        const q = query(collection(db, "clients"), where("userId", "==", currentUser.uid), startAfter(lastVisibleDoc), limit(30));
        const snapshot = await getDocs(q);

        if (!snapshot.empty) {
            lastVisibleDoc = snapshot.docs[snapshot.docs.length - 1];
            snapshot.forEach((d) => {
                if (!clients.some(c => c.id === d.id)) {
                    clients.push({ id: d.id, ...d.data() });
                }
            });
            window.renderTable();
        }

        if (snapshot.docs.length < 30 && document.getElementById('loadMoreContainer')) {
            document.getElementById('loadMoreContainer').style.display = 'none';
            allClientsLoaded = true;
        }
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        btn.innerText = "⬇️ Cargar más clientes"; btn.disabled = false;
    }
};

const resetAccountButton = () => {
    multiAccData = {}; currentActiveTab = '';
    const btn = document.getElementById('btnAccountData');
    btn.innerText = "🔑 Ingresar Datos de Cuenta"; btn.style.backgroundColor = "var(--mac-gray)"; btn.style.color = "var(--mac-text-main)";
};
/* --- GUARDAR CLIENTE (CON HERENCIA DE COLOR INTELIGENTE) --- */
/* --- GUARDAR CLIENTE (CON LÍMITES, HERENCIA DE COLOR Y MATRIZ) --- */
window.saveClientData = async () => {
    const checked = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(cb => cb.value);
    const phone = document.getElementById('phone').value.trim();

    if (!checked.length) return window.showNotification("Selecciona plataforma");
    if (!phone.startsWith('+')) return window.showNotification("⚠️ El teléfono DEBE empezar con +");

    const cost = parseFloat(document.getElementById('clientCost').value) || 0;
    const price = parseFloat(document.getElementById('clientPrice').value) || 0;

    const btn = document.querySelector('#actionButtonsContainer .btn-primary');
    const origBtnText = btn.innerText;
    btn.innerText = "Verificando... ⏳";
    btn.disabled = true;

    try {
        const isNewClient = !editingClientId;
        // 🔒 EL CANDADO DE LÍMITES
        if (!editingClientId) {
            const plan = (currentUserData.plan_actual || 'demo').toLowerCase();
            const limitePermitido = currentUserData.limite_clientes || 20;

            const qCount = query(collection(db, "clients"), where("userId", "==", currentUser.uid));
            const snapshot = await getCountFromServer(qCount);
            const totalClientes = snapshot.data().count;

            if (!window.isUserAdmin() && totalClientes >= limitePermitido && plan !== 'pro' && plan !== 'vip' && plan !== 'elite') {
                Swal.fire({
                    icon: 'warning',
                    title: '¡Límite Alcanzado!',
                    text: `Tu plan ${plan.toUpperCase()} te permite gestionar hasta ${limitePermitido} perfiles.`,
                    confirmButtonText: '💎 Mejorar Plan',
                    confirmButtonColor: '#007AFF',
                    showCancelButton: true,
                    cancelButtonText: 'Cancelar',
                    background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                    color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
                }).then((result) => {
                    if (result.isConfirmed) {
                        window.mostrarPlanesSuscripcion();
                    }
                });
                btn.innerText = origBtnText;
                btn.disabled = false;
                return;
            }
        }

        // 🔥 LIMPIEZA: Dejar en multiAccData SOLO las plataformas marcadas actualmente
        const cleanedMultiAccData = {};
        checked.forEach(plat => {
            cleanedMultiAccData[plat] = multiAccData[plat] || window.getDefaultAccData();
        });
        multiAccData = cleanedMultiAccData;

        // Sacamos la data principal de la primera plataforma seleccionada
        let primaryData = multiAccData[checked[0]] || window.getDefaultAccData();

        // 🛠️ VINCULACIÓN DINÁMICA INTELIGENTE + DETECCIÓN DE PERFILES OCUPADOS EN MATRICES
        const { masterMap: liveMasterMap, masterList: liveMasterList, activeClients: freshActiveClients } = await fetchMasterAccountsAndActiveClients();

        Object.entries(multiAccData).forEach(([platName, acc], idxPlat) => {
            if (!acc) return;
            const basePlatForTab = getBasePlatformName(acc.platform || platName);
            let resolvedMat = (acc.masterAccountId && liveMasterMap[acc.masterAccountId]) ? liveMasterMap[acc.masterAccountId] : null;
            if (!resolvedMat && idxPlat === 0 && typeof variablesEnlaceMatriz !== 'undefined' && variablesEnlaceMatriz.masterId && !editingClientId && liveMasterMap[variablesEnlaceMatriz.masterId]) {
                const candMat = liveMasterMap[variablesEnlaceMatriz.masterId];
                if (accountsSharePlatformForInventory(candMat.platform, basePlatForTab)) {
                    resolvedMat = candMat;
                }
            }
            if (!resolvedMat && acc.email) {
                const accEmailNorm = normalizeEmailForInventorySync(acc.email);
                resolvedMat = liveMasterList.find(m =>
                    !m.isInvite
                    && normalizeEmailForInventorySync(m.email) === accEmailNorm
                    && accountsSharePlatformForInventory(m.platform, basePlatForTab)
                ) || null;
            }
            if (resolvedMat) {
                acc.masterAccountId = resolvedMat.id;
            }
        });

        let finalLinkedMasterId = primaryData.masterAccountId || null;
        if (!finalLinkedMasterId && typeof variablesEnlaceMatriz !== 'undefined' && variablesEnlaceMatriz.masterId && !editingClientId) {
            finalLinkedMasterId = variablesEnlaceMatriz.masterId;
        }

        let unirAlExistente = false;
        let clienteExistente = null;
        if (!editingClientId) {
            const cleanPhoneCheck = phone.replace(/[^\d]/g, '');
            clienteExistente = clients.find(c => !c.archived && (c.phone ? c.phone.replace(/[^\d]/g, '') : '') === cleanPhoneCheck) || null;

            if (clienteExistente) {
                const decision = await Swal.fire({
                    title: 'Cliente ya registrado',
                    html: `Este número ya tiene <b>${clienteExistente.platform}</b> (vence el <b>${clienteExistente.date}</b>).<br><br>¿Cómo deseas guardar esta nueva plataforma?`,
                    icon: 'question',
                    showDenyButton: true,
                    showCancelButton: true,
                    confirmButtonText: '📅 Registro aparte (Otra fecha)',
                    denyButtonText: '🔗 Unir al combo existente',
                    cancelButtonText: 'Cancelar',
                    confirmButtonColor: '#007AFF',
                    denyButtonColor: '#34C759',
                    background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                    color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
                });

                if (decision.isDismissed) {
                    btn.innerText = origBtnText;
                    btn.disabled = false;
                    return;
                }
                unirAlExistente = decision.isDenied;
            }
        }

        const selfClientIdForConflict = editingClientId || null;
        const saveConflicts = [];
        const workingSaveClients = freshActiveClients.filter(cl => !selfClientIdForConflict || String(cl.id) !== String(selfClientIdForConflict));
        const clientFormName = document.getElementById('clientName')?.value?.trim() || 'Cliente actual';

        Object.entries(multiAccData).forEach(([platName, acc], tabIdx) => {
            if (!acc || !acc.masterAccountId) return;
            const matObj = liveMasterMap[acc.masterAccountId];
            if (!matObj) return;
            const isFullAcc = acc.saleType === 'Cuenta Completa' || acc.saleType === 'Completa';
            const conflict = findMatrixSeatOrProfileConflict({
                masterId: acc.masterAccountId,
                masterData: matObj,
                requestedProfile: acc.profile,
                isFullSale: isFullAcc,
                excludeClientId: null,
                activeClients: workingSaveClients
            });
            if (conflict.isConflict) saveConflicts.push(conflict);

            // Registrar esta pestaña en la lista simulada para evitar que una segunda pestaña (ej. "HBO Max (2)") pise el mismo perfil
            workingSaveClients.push({
                id: `__saving_tab_${tabIdx}`,
                name: `${clientFormName} (${platName})`,
                phone,
                date: document.getElementById('expirationDate')?.value || '',
                archived: false,
                multiAccounts: {
                    [platName]: { ...acc }
                }
            });
        });

        if (saveConflicts.length > 0) {
            const evictRes = await window.confirmAndEvictOccupiedMatrixConflicts(saveConflicts);
            if (!evictRes.confirmed) {
                btn.innerText = origBtnText;
                btn.disabled = false;
                return;
            }
        }

        let generatedPortalCode = Math.random().toString(36).substring(2, 6).toUpperCase();

        // 🔥 MAGIA: Buscar si el teléfono ya tiene un código asignado en tu base de clientes
        const cleanPhoneToSave = phone.replace(/[^\d]/g, '');
        const existingClientWithPhone = clients.find(c => (c.phone ? c.phone.replace(/[^\d]/g, '') : '') === cleanPhoneToSave);

        if (existingClientWithPhone && existingClientWithPhone.portalCode) {
            generatedPortalCode = existingClientWithPhone.portalCode; // Recicla el código de su compra anterior
        }

        const data = {
            userId: currentUser.uid,
            name: document.getElementById('clientName').value,
            platform: checked.join(', '),
            phone: phone,
            date: document.getElementById('expirationDate').value,
            cost: cost,
            providerName: document.getElementById('clientProviderName').value,
            price: price,
            multiAccounts: multiAccData, // GUARDADO MULTI-PESTAÑA
            // Legacy fallbacks para que no se rompan las demás vistas
            accountSaleType: primaryData.saleType,
            accountEmail: primaryData.email,
            accountPassword: primaryData.password,
            accountProfile: primaryData.profile,
            accountPin: primaryData.pin,
            accountUnits: primaryData.units || 1,
            accountMonths: primaryData.months || 1,
            linkedMasterId: finalLinkedMasterId,
            accountDeviceName: primaryData.deviceName,
            accountDeviceType: primaryData.deviceType,
            portalCode: generatedPortalCode,
            notes: window.currentClientNote,
            archived: false
        };

        if (editingClientId) {
            const clienteAEditar = clients.find(c => c.id === editingClientId);
            data.color = clienteAEditar?.color || macPalette[Math.floor(Math.random() * macPalette.length)];
            if (clienteAEditar?.portalCode) {
                data.portalCode = clienteAEditar.portalCode;
            }

            await updateDoc(doc(db, "clients", editingClientId), data);
            const idx = clients.findIndex(c => c.id === editingClientId);
            if (idx !== -1) {
                clients[idx] = { id: editingClientId, ...data };
            }
            window.showNotification("Actualizado");
        }
        else {
            if (clienteExistente && unirAlExistente) {
                const baseExistingMulti = (clienteExistente.multiAccounts && Object.keys(clienteExistente.multiAccounts).length > 0)
                    ? clienteExistente.multiAccounts
                    : (() => {
                        const legacyMap = {};
                        buildUniqueClientPlatformTabs(clienteExistente, clienteExistente.platform).forEach(p => {
                            legacyMap[p] = {
                                ...window.getDefaultAccData(),
                                email: clienteExistente.accountEmail || '',
                                password: clienteExistente.accountPassword || '',
                                profile: clienteExistente.accountProfile || '',
                                pin: clienteExistente.accountPin || '',
                                saleType: clienteExistente.accountSaleType || 'Perfil',
                                units: clienteExistente.accountUnits || 1,
                                months: clienteExistente.accountMonths || 1,
                                masterAccountId: clienteExistente.linkedMasterId || null,
                                date: clienteExistente.date || ''
                            };
                        });
                        return legacyMap;
                    })();
                const multiAccsCombinadas = mergeMultiAccountsPreservingDuplicates(baseExistingMulti, multiAccData);
                const plataformasCombinadas = Object.keys(multiAccsCombinadas).join(', ');

                const updateData = {
                    platform: plataformasCombinadas,
                    multiAccounts: multiAccsCombinadas,
                    date: document.getElementById('expirationDate').value,
                    price: (clienteExistente.price || 0) + price,
                    cost: (clienteExistente.cost || 0) + cost
                };

                await updateDoc(doc(db, "clients", clienteExistente.id), updateData);
                const idx = clients.findIndex(c => c.id === clienteExistente.id);
                if (idx !== -1) clients[idx] = { ...clients[idx], ...updateData };
                window.showNotification("✨ Plataformas unidas al combo existente");
            } else {
                // Registro aparte con su propia fecha y precio (mantiene mismo color y código de portal)
                data.color = clienteExistente?.color || macPalette[Math.floor(Math.random() * macPalette.length)];
                const docRef = await addDoc(collection(db, "clients"), data);
                clients.unshift({ id: docRef.id, ...data });
                window.showNotification("✅ Servicio registrado aparte");
            }
        }

        // 🗑️ MAGIA AUTOMÁTICA: Eliminamos del stock lo que haya coincidido (Cero Stock Fantasma)
        let stock = [...(currentUserData.inventory || [])];
        const initialStockLen = stock.length;

        Object.entries(multiAccData).forEach(([platName, acc]) => {
            if (!acc) return;
            const isAccCompleta = acc.saleType === 'Cuenta Completa' || acc.saleType === 'Completa';
            stock = filterOutOccupiedMatrixSlotsFromStock(stock, {
                platform: getBasePlatformName(acc.platform || platName || ''),
                email: acc.email || '',
                occupiedSlotsOrAll: isAccCompleta ? 'all' : acc.profile,
                masterId: acc.masterAccountId || null,
                inventoryId: acc.inventoryId || null
            });
        });

        if (stock.length !== initialStockLen) {
            await updateDoc(doc(db, "users", currentUser.uid), { inventory: stock });
            currentUserData.inventory = stock;
            if (typeof window.renderInventory === 'function') window.renderInventory();
        }
        if (document.getElementById('matricesSection')?.classList.contains('active-section') && typeof window.renderMasterAccounts === 'function') {
            window.renderMasterAccounts();
        }

        // Limpiamos el puente de enlace de la Matriz para el siguiente registro
        if (typeof variablesEnlaceMatriz !== 'undefined') {
            variablesEnlaceMatriz = { masterId: null, profileNum: null };
        }
        window.currentClientNote = '';
        editingClientId = null;
        document.getElementById('clientForm').reset();
        window.setDefaultYear2026(true);
        resetAccountButton();
        document.getElementById('selectText').textContent = 'Plataforma(s)...';
        document.getElementById('selectText').classList.remove('has-selection');
        document.getElementById('actionButtonsContainer').innerHTML = `<button type="button" class="btn-primary" onclick="window.saveClientData()">Agregar Cliente</button>`;
        window.closeClientFormMobile?.();
        window.renderTable();
        window.playAgcSound('save');

        if (isNewClient && !unirAlExistente) {
            window.upsertSellerContactListEntry(currentUser.uid, 'clientes', {
                phone,
                name: data.name || 'Cliente',
                source: 'registro_panel'
            }).catch(() => { });
        }

        if (isNewClient) {
            window.promptStoreReference(checked[0]);
        }

    } catch (e) {
        window.showNotification("Error al guardar: " + e.message);
    } finally {
        btn.innerText = origBtnText;
        btn.disabled = false;
    }
    // 💡 NOTIFICACIÓN ÚNICA EN LA VIDA PARA EDUCAR AL USUARIO SOBRE EL PORTAL
    const tipKey = 'portalTipSeen_' + currentUser.uid;
    if (!localStorage.getItem(tipKey)) {
        localStorage.setItem(tipKey, 'true'); // Guardar que ya se le mostró

        Swal.fire({
            title: '🌐 ¡Nueva Opción Profesional!',
            html: `
                <p style="font-size: 14px; color: var(--mac-text-main); margin-bottom: 12px;">
                    ¡Cliente guardado exitosamente! 🎉
                </p>
                <p style="font-size: 13px; color: var(--mac-text-secondary); line-height: 1.5; margin-bottom: 15px;">
                    Ahora puedes enviarle su <b>Portal Web de Cliente</b> en vez de mandarle textos largos. Tu cliente podrá ver sus credenciales y vencimiento en tiempo real con su <b>Código Web</b>.
                </p>
                <div style="background: rgba(94, 92, 230, 0.1); border: 1px solid #5e5ce6; padding: 12px; border-radius: 12px; text-align: left; font-size: 12px; color: var(--mac-text-main);">
                    💡 <b>¿Cómo usarlo?</b><br>
                    Presiona el botón de <b>WhatsApp (WA)</b> en la tabla y elige la opción <b>"Enlace del Portal + Código Web"</b> para enviárselo en 1 solo clic.
                </div>
                <p style="font-size: 11px; color: var(--mac-text-secondary); margin-top: 15px; font-style: italic;">
                    *(Esta ventana informativa solo aparecerá esta vez)*
                </p>
            `,
            icon: 'info',
            confirmButtonText: '¡Entendido, excelente!',
            confirmButtonColor: '#5e5ce6',
            background: 'var(--mac-surface, #1c1c1e)',
            color: 'var(--mac-text-main, #ffffff)'
        });
    }
};

window.deleteClient = async (id) => {
    Swal.fire({
        title: '¿Borrar cliente?',
        text: "Los datos de este cliente se perderán.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#FF3B30',
        cancelButtonColor: 'var(--mac-gray)',
        confirmButtonText: 'Sí, borrar',
        cancelButtonText: '<span style="color:var(--mac-text-main)">Cancelar</span>',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    }).then(async (result) => {
        if (result.isConfirmed) {
            await deleteDoc(doc(db, "clients", id));
            window.playAgcSound('sweep');
            loadUserClients();
            window.showNotification("🗑️ Cliente borrado");
        }
    });
};
window.renewClient = async (id) => {
    const c = clients.find(x => x.id === id);
    if (!c) return;

    let [year, month, day] = c.date.split('-');
    let fechaAntigua = new Date(year, month - 1, day);
    const antiguaFechaBonita = fechaAntigua.toLocaleDateString('es-ES');

    // Variables globales temporales para que el modal sepa qué estamos haciendo
    window.currentRenewType = 'mes'; // Por defecto seleccionamos 'mes a mes'
    window.currentRenewBaseDate = fechaAntigua;

    // 1. Función para actualizar los números en tiempo real al escribir
    window.updateRenewDates = () => {
        let meses = parseInt(document.getElementById('swal-renew-months').value) || 1;

        // Cálculo Mes a Mes (De fecha a fecha)
        let dMes = new Date(window.currentRenewBaseDate);
        dMes.setMonth(dMes.getMonth() + meses);
        document.getElementById('date-mes').innerText = dMes.toLocaleDateString('es-ES');

        // Cálculo 30 Días Exactos
        let d30 = new Date(window.currentRenewBaseDate);
        d30.setDate(d30.getDate() + (30 * meses));
        document.getElementById('date-30d').innerText = d30.toLocaleDateString('es-ES');
    };

    // 2. Función para iluminar la tarjeta que el usuario seleccione
    window.selectRenewOpt = (type) => {
        window.currentRenewType = type;
        const cardMes = document.getElementById('optMesAMes');
        const card30d = document.getElementById('opt30Dias');

        if (type === 'mes') {
            cardMes.style.border = '2px solid var(--mac-blue)';
            cardMes.style.background = 'rgba(0, 122, 255, 0.15)';

            card30d.style.border = '1px solid var(--mac-border)';
            card30d.style.background = 'var(--mac-bg)';
        } else {
            card30d.style.border = '2px solid var(--mac-blue)';
            card30d.style.background = 'rgba(0, 122, 255, 0.15)';

            cardMes.style.border = '1px solid var(--mac-border)';
            cardMes.style.background = 'var(--mac-bg)';
        }
    };

    // Calculamos los valores iniciales (1 mes)
    let initMes = new Date(fechaAntigua); initMes.setMonth(initMes.getMonth() + 1);
    let init30d = new Date(fechaAntigua); init30d.setDate(init30d.getDate() + 30);

    const { value: confirmacion } = await Swal.fire({
        title: '🔄 Renovar Servicio',
        html: `
            <p style="color: var(--mac-text-secondary); font-size: 14px; margin-bottom: 15px;">
                Vencimiento actual: <strong style="color: var(--mac-text-main);">${antiguaFechaBonita}</strong>
            </p>
            
            <!-- Selector de cantidad de meses -->
            <div style="display:flex; align-items:center; justify-content:center; gap: 10px; margin-bottom: 20px;">
                <label style="font-size: 14px; font-weight: bold; color: var(--mac-text-main);">Renovar por:</label>
                <!-- Limitado a 2 dígitos máximo -->
                <input type="number" id="swal-renew-months" value="1" min="1" max="99" oninput="window.updateRenewDates()" style="width: 60px; text-align: center; font-size: 18px; font-weight: bold; padding: 8px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-blue); outline: none;">
                <label style="font-size: 14px; font-weight: bold; color: var(--mac-text-main);">mes(es)</label>
            </div>

            <p style="font-size: 11px; color: var(--mac-text-secondary); font-weight: bold; text-transform: uppercase; margin-bottom: 10px;">Selecciona la modalidad de cálculo:</p>

            <!-- Tarjetas Interactivas -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <!-- Tarjeta 1: Fecha a Fecha -->
                <div id="optMesAMes" onclick="window.selectRenewOpt('mes')" style="cursor: pointer; background: rgba(0, 122, 255, 0.15); padding: 15px 10px; border-radius: 12px; border: 2px solid var(--mac-blue); transition: 0.2s; display: flex; flex-direction: column; align-items: center;">
                    <span style="font-size: 12px; font-weight: bold; color: var(--mac-text-main); margin-bottom: 5px;">📆 Fecha a Fecha</span>
                    <span style="font-size: 10px; color: var(--mac-text-secondary);">(Ej: 22/8 al 22/9)</span>
                    <strong id="date-mes" style="font-size: 16px; color: var(--mac-blue); margin-top: 8px;">${initMes.toLocaleDateString('es-ES')}</strong>
                </div>

                <!-- Tarjeta 2: 30 Días Exactos -->
                <div id="opt30Dias" onclick="window.selectRenewOpt('30d')" style="cursor: pointer; background: var(--mac-bg); padding: 15px 10px; border-radius: 12px; border: 1px solid var(--mac-border); transition: 0.2s; display: flex; flex-direction: column; align-items: center;">
                    <span style="font-size: 12px; font-weight: bold; color: var(--mac-text-main); margin-bottom: 5px;">🔢 30 Días Exactos</span>
                    <span style="font-size: 10px; color: var(--mac-text-secondary);">(Multiplica por 30)</span>
                    <strong id="date-30d" style="font-size: 16px; color: var(--mac-blue); margin-top: 8px;">${init30d.toLocaleDateString('es-ES')}</strong>
                </div>
            </div>
        `,
        showCancelButton: true,
        confirmButtonColor: 'var(--mac-blue)',
        cancelButtonColor: 'var(--mac-gray)',
        confirmButtonText: 'Confirmar Renovación',
        cancelButtonText: '<span style="color:var(--mac-text-main)">Cancelar</span>',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
        preConfirm: () => {
            // Evaluamos la selección al presionar Confirmar
            const meses = parseInt(document.getElementById('swal-renew-months').value) || 1;
            let finalDate = new Date(window.currentRenewBaseDate);

            if (window.currentRenewType === 'mes') {
                finalDate.setMonth(finalDate.getMonth() + meses);
            } else {
                finalDate.setDate(finalDate.getDate() + (30 * meses));
            }
            return finalDate;
        }
    });

    if (confirmacion) {
        let fechaNueva = confirmacion; // Recibimos la fecha exacta calculada
        const strFirebase = `${fechaNueva.getFullYear()}-${String(fechaNueva.getMonth() + 1).padStart(2, '0')}-${String(fechaNueva.getDate()).padStart(2, '0')}`;
        const bonitaNueva = fechaNueva.toLocaleDateString('es-ES');

        aplicarRenovacionFirebase(id, strFirebase, bonitaNueva, c);
    }
};
// Función auxiliar para guardar la fecha que el cliente seleccionó y avisar al BOT
const aplicarRenovacionFirebase = async (id, strFirebase, nuevaFechaBonita, c) => {
    try {
        const nuevasRenovaciones = (c.renovations || 0) + 1;
        await updateDoc(doc(db, "clients", id), {
            date: strFirebase,
            renovations: nuevasRenovaciones
        });
        window.playAgcSound('renew');
        window.showNotification("Servicio renovado ✅");
        loadUserClients();

        const plan = (currentUserData.plan_actual || 'demo').toLowerCase();
        if (plan === 'pro' || plan === 'vip' || plan === 'elite') {

            // 👈 AHORA SÍ CONSTRUIMOS TU MENSAJE PERSONALIZADO DE RENOVACIÓN
            let baseMsg = currentUserData.waRenewMessage || defaultWaRenovacion;
            let uCount = c.accountUnits || 1;
            let precioCalculado = (parseFloat(c.price) || 0) * uCount;
            let moneda = currentUserData.currency || globalCurrency || "S/";

            let finalMsg = window.applyWaVariables(baseMsg, {
                nombre: c.name,
                plataforma: c.platform,
                fecha: nuevaFechaBonita,
                precio: precioCalculado.toFixed(2),
                moneda: moneda,
                numero: c.phone,
                codigo: c.portalCode || 'N/A'
            });

            const datosRenovacion = {
                distribuidorId: currentUser.uid,
                numeroCliente: c.phone,
                plataforma: c.platform,
                nuevaFecha: nuevaFechaBonita,
                mensajeRenovacion: finalMsg // 👈 SE LO PASAMOS AL BOT
            };
            fetch('https://bot.panelagc.com/api/confirmar-renovacion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datosRenovacion) });
        }
    } catch (error) {
        window.showNotification("Error: " + error.message);
    }
};

window.startEdit = async (id) => {
    editingClientId = id;
    let c = clients.find(x => x.id === id);
    if (!c) {
        try {
            const docSnap = await getDoc(doc(db, "clients", id));
            if (docSnap.exists()) {
                c = { id: docSnap.id, ...docSnap.data() };
                if (!clients.some(x => x.id === c.id)) clients.unshift(c);
            }
        } catch (err) {
            console.error("Error buscando cliente en Firestore:", err);
        }
    }
    if (!c) return window.showNotification("Cliente no encontrado.");

    window.currentClientNote = c.notes || '';
    document.getElementById('clientName').value = c.name || '';
    document.getElementById('phone').value = c.phone || '';
    document.getElementById('expirationDate').value = c.date || '';
    document.getElementById('clientCost').value = c.cost !== undefined && c.cost !== null ? c.cost : '';
    document.getElementById('clientPrice').value = c.price !== undefined && c.price !== null ? c.price : '';
    if (document.getElementById('clientProviderName')) {
        document.getElementById('clientProviderName').value = c.providerName || '';
    }

    // 🔥 RECONSTRUIR multiAccData DESDE LA BASE DE DATOS
    if (c.multiAccounts && Object.keys(c.multiAccounts).length > 0) {
        multiAccData = c.multiAccounts;
    } else {
        // Soporte para clientes antiguos que no tenían pestañas
        const platforms = (c.platform || '').split(', ').filter(Boolean);
        multiAccData = {};
        platforms.forEach(p => {
            multiAccData[p] = {
                email: c.accountEmail || '',
                password: c.accountPassword || '',
                profile: c.accountProfile || '',
                pin: c.accountPin || '',
                saleType: c.accountSaleType || 'Perfil',
                units: c.accountUnits || 1,
                months: c.accountMonths || 1,
                deviceName: c.accountDeviceName || '',
                deviceType: c.accountDeviceType || ''
            };
        });
    }

    if (typeof variablesEnlaceMatriz !== 'undefined') {
        variablesEnlaceMatriz.masterId = c.linkedMasterId || null;
        variablesEnlaceMatriz.profileNum = c.accountProfile || null;
        variablesEnlaceMatriz.originalEmail = c.accountEmail || '';
        variablesEnlaceMatriz.originalPass = c.accountPassword || '';
    }

    const totalUnits = Object.values(multiAccData).reduce((sum, acc) => sum + (parseInt(acc.units) || 1), 0);
    const btn = document.getElementById('btnAccountData');
    if (btn) {
        btn.innerText = `✅ Datos de Cuenta (${totalUnits} ud)`;
        btn.style.backgroundColor = "var(--mac-green)";
        btn.style.color = "white";
    }

    const cbs = document.querySelectorAll('#checkboxDropdown input');
    cbs.forEach(cb => cb.checked = false);
    (c.platform || '').split(', ').forEach(p => { cbs.forEach(cb => { if (cb.value === p) cb.checked = true; }); });
    document.getElementById('selectText').textContent = c.platform || 'Plataforma(s)...';
    document.getElementById('selectText').classList.add('has-selection');
    document.getElementById('actionButtonsContainer').innerHTML = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;"><button type="button" class="btn-primary" onclick="window.saveClientData()">Guardar</button><button type="button" class="btn-secondary" onclick="window.cancelEdit()">Cancelar</button></div>`;
    window.openClientFormMobile?.(true);
    document.getElementById('clientForm').scrollIntoView({ behavior: 'smooth' });
};

window.cancelEdit = () => {
    window.currentClientNote = '';
    editingClientId = null;
    document.getElementById('clientForm').reset();
    window.setDefaultYear2026(true);
    resetAccountButton();
    if (typeof variablesEnlaceMatriz !== 'undefined') { variablesEnlaceMatriz = { masterId: null, profileNum: null }; }
    document.getElementById('selectText').textContent = 'Plataforma(s)...';
    document.getElementById('selectText').classList.remove('has-selection');
    document.getElementById('actionButtonsContainer').innerHTML = `<button type="button" class="btn-primary" onclick="window.saveClientData()">Agregar Cliente</button>`;
    window.closeClientFormMobile?.();
};
/* --- RENDERIZAR TABLA (NOMBRES DE COLORES) --- */
function clientMatchesAssignedEmail(clientObj, searchLower) {
    if (!clientObj || !searchLower) return false;
    if (String(clientObj.accountEmail || '').toLowerCase().includes(searchLower)) {
        return true;
    }
    const multi = clientObj.multiAccounts;
    if (multi && typeof multi === 'object') {
        const list = Array.isArray(multi) ? multi : Object.values(multi);
        return list.some(acc => acc && String(acc.email || '').toLowerCase().includes(searchLower));
    }
    return false;
}

window.renderTable = () => {
    const tbody = document.getElementById('tableBody'); if (!tbody) return; tbody.innerHTML = ''; const today = new Date(); today.setHours(0, 0, 0, 0);
    const search = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
    const filter = document.getElementById('filterSelect')?.value || 'all';

    // TAREA 7: Si el usuario escribe en el buscador o filtra por un estado específico, ocultar Cargar más y descargar todos los clientes de la sesión
    if (search !== '' || filter !== 'all') {
        const lmc = document.getElementById('loadMoreContainer');
        if (lmc) lmc.style.display = 'none';
        if (!allClientsLoaded && !window._loadingAllClients) {
            window.ensureAllClientsLoaded();
        }
    }

    let proc = clients.map(c => { const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0); const diff = Math.ceil((exp - today) / 86400000); return { ...c, expDate: exp, diffDays: diff, statusCat: c.archived ? 'archived' : (diff > 3 ? 'active' : (diff >= 0 ? 'warning' : 'expired')) }; }).sort((a, b) => a.diffDays - b.diffDays);

    proc.forEach(c => {
        if (filter !== 'all' && c.statusCat !== filter) return;
        if (
            search &&
            !String(c.name || '').toLowerCase().includes(search) &&
            !String(c.phone || '').toLowerCase().includes(search) &&
            !String(c.platform || '').toLowerCase().includes(search) &&
            !clientMatchesAssignedEmail(c, search)
        ) return;
        const stText = c.archived ? 'Archivado' : (c.diffDays > 0 ? `Faltan ${c.diffDays} d` : (c.diffDays === 0 ? 'Hoy' : 'Vencido'));
        const uCount = c.accountUnits || 1; const prof = ((c.price || 0) - (c.cost || 0)) * uCount; const dispUnits = uCount > 1 ? `<span style="font-size:11px;color:var(--mac-text-secondary);display:block;">(${uCount} unidades)</span>` : ''; // UI de Etiquetas, Notas y Lealtad
        let tagHtml = c.tag ? `<span style="background: ${c.tagColor}15; color: ${c.tagColor}; font-size: 10px; padding: 2px 6px; border-radius: 6px; border: 1px solid ${c.tagColor}50; display:inline-block; margin-top:4px; font-weight:bold;">${c.tag}</span>` : '';
        // 1. Creamos la "N" estilo Notion (Clickeable)
        let notionNoteHtml = c.notes ? `<div onclick="window.viewClientNote('${c.id}')" title="Ver Nota" style="display:flex; align-items:center; justify-content:center; width:24px; height:24px; background:#000; color:#fff; border-radius:6px; font-weight:900; font-family:sans-serif; font-size:12px; cursor:pointer; flex-shrink:0; box-shadow:0 2px 5px rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.2);">N</div>` : '';
        let loyatyHtml = (c.renovations > 0) ? `<span title="${c.renovations} renovaciones continuas" style="font-size: 12px; color: #FFD700; margin-left: 5px;"><i class='bx bxs-star'></i>${c.renovations}</span>` : '';
        // LOGICA DE DISPOSITIVOS CON BOXICONS
        let deviceIndicator = '';
        if (c.accountDeviceType) {
            let iconHtml = '';
            if (c.accountDeviceType === 'TV') iconHtml = "<i class='bx bx-tv'></i>";
            if (c.accountDeviceType === 'PC') iconHtml = "<i class='bx bx-laptop'></i>";
            if (c.accountDeviceType === 'Celular') iconHtml = "<i class='bx bx-mobile-alt'></i>";

            let tooltip = c.accountDeviceName ? `Dispositivo: ${c.accountDeviceName}` : 'Dispositivo Activo';
            deviceIndicator = `<span title="${tooltip}" style="cursor:help; margin-left:5px; font-size:14px;">${iconHtml}<span class="device-dot-green"></span></span>`;
        } else {
            deviceIndicator = `<span title="Sin dispositivo configurado" class="device-dot-red"></span>`;
        }
        const cCol = c.color || '#0066FF';
        const initial = (c.name || '?').trim().charAt(0).toUpperCase();
        const tr = document.createElement('tr');
        tr.innerHTML = `<td data-label="Cliente" onclick="if(window.innerWidth <= 768) window.openMobileClientModal('${c.id}')">
            <div class="client-profile" style="display: flex; align-items: center; gap: 10px;">
                <div style="width: 28px; height: 28px; border-radius: 50%; background: ${cCol}20; color: ${cCol}; font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">${initial}</div>
                <div>
                    <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 6px;">
                        <span style="color: var(--mac-text-main); font-weight: 600; font-size: 14px;">${c.name}</span>
                        ${loyatyHtml}
                        <span class="status ${c.statusCat} mobile-inline-badge" style="font-size: 10px; padding: 2px 6px; border-radius: 6px; line-height: 1;">${stText}</span>
                    </div>
                    ${tagHtml ? `<div>${tagHtml}</div>` : ''}
                </div>
            </div>
        </td>
        <td data-label="Plataformas" style="font-weight: 500;">${c.platform}${deviceIndicator}</td>
        <td data-label="Cuenta">
            <div style="display:flex; align-items:center; gap:8px;">
                ${notionNoteHtml}
                <button class="action-btn" style="color:var(--mac-text-main); font-weight:bold; border: 1px solid var(--mac-border);" onclick="window.viewAccountData('${c.id}')"><i class='bx bx-key'></i> Ver Datos</button>
            </div>
        </td>
        <td data-label="WhatsApp">${c.phone}</td>
        <td data-label="Utilidad (${globalCurrency})"><span style="color:var(--mac-green); font-weight:bold;">+${globalCurrency}${prof.toFixed(2)}</span>${dispUnits}</td>
        <td data-label="Vencimiento">${c.expDate.toLocaleDateString('es-ES')}</td>
        <td data-label="Estado"><span class="status ${c.statusCat}">${stText}</span></td>
        <td data-label="Acciones" class="actions-cell" style="overflow: visible;">
            <div style="position: relative; display: inline-block;">
                <button class="action-btn" onclick="window.toggleClientMenu(event, 'menu-${c.id}')" style="background: var(--mac-blue); color: white; border:none; padding: 8px 12px;">
                    ⚙️ Opciones <i class='bx bx-chevron-down'></i>
                </button>
                <div id="menu-${c.id}" class="settings-dropdown client-action-menu" style="top: 110%; right: 0; min-width: 150px; z-index: 999;">
                    <button class="dropdown-item" onclick="window.openWaSendModal('${c.id}')" style="color: var(--mac-green);"><i class='bx bxl-whatsapp'></i> WhatsApp</button>
                    <button class="dropdown-item" onclick="window.downloadTicket('${c.id}', event)" style="color: #AF52DE;"><i class='bx bx-receipt'></i> Recibo</button>
                    <button class="dropdown-item" onclick="window.openLinkModal('${c.id}', '${c.platform}')" style="color: #007AFF;"><i class='bx bx-link'></i> Vincular a Matriz</button>
                    ${!c.archived ? `<button class="dropdown-item" onclick="window.toggleArchiveClient('${c.id}', true)"><i class='bx bx-archive-in'></i> Archivar</button>` : ''}
                    ${c.archived ? `<button class="dropdown-item" onclick="window.unarchiveAndEdit('${c.id}')"><i class='bx bx-archive-out'></i> Reactivar Cliente</button>` : ''}
                    ${c.statusCat !== 'active' && !c.archived ? `<button class="dropdown-item" onclick="window.renewClient('${c.id}')"><i class='bx bx-refresh'></i> Renovar</button>` : ''}
                    <button class="dropdown-item" onclick="window.startEdit('${c.id}')"><i class='bx bx-edit-alt'></i> Editar</button>
                    <button class="dropdown-item text-danger" onclick="window.deleteClient('${c.id}')"><i class='bx bx-trash'></i> Borrar</button>
                </div>
            </div>
        </td>`;
        tbody.appendChild(tr);
    });
    if (document.getElementById('statsPanel')?.style?.display === 'grid') window.toggleStats(true);
};

/* --- SISTEMA MULTI-PLATAFORMA AVANZADO DE ENVÍO POR WHATSAPP --- */
/* =========================================================
   SISTEMA AVANZADO MULTI-PLATAFORMA Y PORTAL DE WHATSAPP
========================================================= */
let currentWaClientId = null;
let currentWaType = null;

window.openWaSendModal = (id) => {
    currentWaClientId = id;
    currentWaType = null;
    const c = clients.find(x => x.id === id);
    if (!c) return;

    // Reset de botones principales
    const btnR = document.getElementById('btnWaRenovacion');
    const btnD = document.getElementById('btnWaDatos');
    const btnP = document.getElementById('btnWaPortal');

    if (btnR) { btnR.style.border = '1px solid var(--mac-blue)'; btnR.style.background = 'rgba(0, 122, 255, 0.1)'; btnR.style.color = 'var(--mac-blue)'; }
    if (btnD) { btnD.style.border = '1px solid var(--mac-green)'; btnD.style.background = 'rgba(52, 199, 89, 0.1)'; btnD.style.color = 'var(--mac-green)'; }
    if (btnP) { btnP.style.border = '1px solid var(--mac-blue)'; btnP.style.background = 'rgba(94, 92, 230, 0.1)'; btnP.style.color = 'var(--mac-blue)'; }

    document.getElementById('waDataOptionsContainer').style.display = 'none';
    document.getElementById('btnConfirmWaSend').style.display = 'none';

    // 🎬 GENERACIÓN DINÁMICA DE TARJETAS POR PLATAFORMA
    const container = document.getElementById('dynamicWaPlatformsContainer');
    if (container) {
        container.innerHTML = '';

        let platformsList = c.platform
            ? c.platform.split(',').map(p => p.trim()).filter(Boolean)
            : (c.multiAccounts ? Object.keys(c.multiAccounts) : ['Servicio']);

        platformsList.forEach(platName => {
            const options = [
                { val: 'correo', label: '📧 Correo' },
                { val: 'pass', label: '🔑 Clave' },
                { val: 'perfil', label: '👤 Perfil' },
                { val: 'pin', label: '📌 PIN' },
                { val: 'fecha', label: '📅 Venc.' },
                { val: 'reglas', label: '⚠️ Reglas' }
            ];

            let cardsHtml = options.map(opt => `
                <label class="wa-chk-card" onclick="window.updateWaChkCard(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); color: var(--mac-text-main); font-weight: 500; transition: all 0.2s;">
                    <span>${opt.label}</span>
                    <input type="checkbox" class="wa-data-chk" data-platform="${platName}" value="${opt.val}" checked style="display:none;">
                    <i class='bx bx-check-circle wa-chk-icon' style="color: var(--mac-green); font-size: 16px;"></i>
                </label>
            `).join('');

            const blockHtml = `
                <div style="background: var(--mac-bg); padding: 12px; border-radius: 10px; border: 1px solid var(--mac-border);">
                    <div style="font-size: 13px; font-weight: bold; color: var(--mac-text-main); margin-bottom: 10px; text-transform: uppercase;">🎬 ${platName}</div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 11px;">
                        ${cardsHtml}
                    </div>
                </div>
            `;
            container.innerHTML += blockHtml;
        });
    }

    const btnToggle = document.getElementById('btnToggleAllWaBoxes');
    if (btnToggle) btnToggle.innerText = 'Desmarcar Todo';

    document.getElementById('waSendOptionsModal').style.display = 'flex';
};

window.closeWaSendModal = () => {
    document.getElementById('waSendOptionsModal').style.display = 'none';
    currentWaClientId = null;
};

window.selectWaType = (type) => {
    currentWaType = type;
    const btnR = document.getElementById('btnWaRenovacion');
    const btnD = document.getElementById('btnWaDatos');
    const btnP = document.getElementById('btnWaPortal');

    if (btnR) { btnR.style.background = 'rgba(0, 122, 255, 0.1)'; btnR.style.color = 'var(--mac-blue)'; btnR.style.border = '1px solid var(--mac-blue)'; }
    if (btnD) { btnD.style.background = 'rgba(52, 199, 89, 0.1)'; btnD.style.color = 'var(--mac-green)'; btnD.style.border = '1px solid var(--mac-green)'; }
    if (btnP) { btnP.style.background = 'rgba(94, 92, 230, 0.1)'; btnP.style.color = 'var(--mac-blue)'; btnP.style.border = '1px solid var(--mac-blue)'; }

    if (type === 'renovacion' && btnR) {
        btnR.style.border = '2px solid var(--mac-blue)'; btnR.style.background = 'var(--mac-blue)'; btnR.style.color = 'white';
        document.getElementById('waDataOptionsContainer').style.display = 'none';
    } else if (type === 'datos' && btnD) {
        btnD.style.border = '2px solid var(--mac-green)'; btnD.style.background = 'var(--mac-green)'; btnD.style.color = 'white';
        document.getElementById('waDataOptionsContainer').style.display = 'block';
    } else if (type === 'portal' && btnP) {
        btnP.style.border = '2px solid #5e5ce6'; btnP.style.background = '#5e5ce6'; btnP.style.color = 'white';
        document.getElementById('waDataOptionsContainer').style.display = 'none';
    }

    document.getElementById('btnConfirmWaSend').style.display = 'block';
};

window.updateWaChkCard = (labelEl) => {
    setTimeout(() => {
        const chk = labelEl.querySelector('.wa-data-chk');
        const icon = labelEl.querySelector('.wa-chk-icon');
        if (!chk || !icon) return;
        if (chk.checked) {
            labelEl.style.border = '1px solid var(--mac-green)';
            labelEl.style.background = 'rgba(52, 199, 89, 0.15)';
            labelEl.style.opacity = '1';
            icon.className = 'bx bx-check-circle wa-chk-icon';
            icon.style.color = 'var(--mac-green)';
        } else {
            labelEl.style.border = '1px solid var(--mac-border)';
            labelEl.style.background = 'var(--mac-surface)';
            labelEl.style.opacity = '0.5';
            icon.className = 'bx bx-circle wa-chk-icon';
            icon.style.color = 'var(--mac-text-secondary)';
        }
    }, 10);
};
window.toggleSwalChk = (labelEl) => {
    setTimeout(() => {
        const chk = labelEl.querySelector('input[type="checkbox"]');
        const icon = labelEl.querySelector('i');
        if (chk.checked) {
            labelEl.style.border = '1px solid var(--mac-green)';
            labelEl.style.background = 'rgba(52, 199, 89, 0.15)';
            icon.className = 'bx bx-check-circle';
            icon.style.color = 'var(--mac-green)';
        } else {
            labelEl.style.border = '1px solid var(--mac-border)';
            labelEl.style.background = 'var(--mac-surface)';
            icon.className = 'bx bx-circle';
            icon.style.color = 'var(--mac-text-secondary)';
        }
    }, 10);
};
window.toggleAllWaBoxes = () => {
    const btn = document.getElementById('btnToggleAllWaBoxes');
    const cards = document.querySelectorAll('.wa-chk-card');
    const checkboxes = document.querySelectorAll('.wa-data-chk');
    const allChecked = Array.from(checkboxes).every(c => c.checked);

    checkboxes.forEach((c, idx) => {
        c.checked = !allChecked;
        const labelEl = cards[idx];
        if (!labelEl) return;
        const icon = labelEl.querySelector('.wa-chk-icon');
        if (c.checked) {
            labelEl.style.border = '1px solid var(--mac-green)';
            labelEl.style.background = 'rgba(52, 199, 89, 0.15)';
            labelEl.style.opacity = '1';
            if (icon) { icon.className = 'bx bx-check-circle wa-chk-icon'; icon.style.color = 'var(--mac-green)'; }
        } else {
            labelEl.style.border = '1px solid var(--mac-border)';
            labelEl.style.background = 'var(--mac-surface)';
            labelEl.style.opacity = '0.5';
            if (icon) { icon.className = 'bx bx-circle wa-chk-icon'; icon.style.color = 'var(--mac-text-secondary)'; }
        }
    });
    if (btn) btn.innerText = !allChecked ? 'Desmarcar Todo' : 'Marcar Todo';
};

window.confirmSendWa = () => {
    if (!currentWaClientId) return;
    const c = clients.find(x => x.id === currentWaClientId);
    if (!c) return window.showNotification("Cliente no encontrado");

    let num = c.phone.replace(/[^\d+]/g, '');
    let finalMsg = '';

    const exp = new Date(c.date);
    exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset());
    const dateStr = exp.toLocaleDateString('es-ES');

    const uCount = c.accountUnits || 1;
    const precioCalc = ((parseFloat(c.price) || 0) * uCount).toFixed(2);
    const moneda = currentUserData.currency || globalCurrency || 'S/';

    if (currentWaType === 'renovacion') {
        let baseMsg = currentUserData.waTemplate || defaultWaRecordatorio;
        finalMsg = window.applyWaVariables(baseMsg, {
            nombre: c.name,
            plataforma: c.platform,
            fecha: dateStr,
            precio: precioCalc,
            moneda: moneda,
            pago: window.formatPaymentMethodsForWa(),
            correo: c.accountEmail || '-',
            pass: c.accountPassword || '-',
            profile: c.accountProfile || 'N/A',
            pin: c.accountPin || 'N/A',
            numero: c.phone || '',
            codigo: c.portalCode || 'N/A'
        });

    } else if (currentWaType === 'portal') {
        const basePortalMsg = currentUserData.waPortalMessage || defaultPortal;
        finalMsg = window.applyWaVariables(basePortalMsg, {
            nombre: c.name || 'Cliente',
            plataforma: c.platform || 'Streaming',
            fecha: dateStr,
            precio: precioCalc,
            moneda: moneda,
            numero: c.phone || '',
            codigo: c.portalCode || 'N/A'
        });

    } else if (currentWaType === 'datos') {
        const checkboxes = Array.from(document.querySelectorAll('.wa-data-chk:checked'));
        if (checkboxes.length === 0) return window.showNotification("⚠️ Selecciona al menos un dato.");

        let selectionsByPlatform = {};
        checkboxes.forEach(chk => {
            const plat = chk.getAttribute('data-platform');
            if (!selectionsByPlatform[plat]) selectionsByPlatform[plat] = [];
            selectionsByPlatform[plat].push(chk.value);
        });

        let platformsList = c.multiAccounts && Object.keys(c.multiAccounts).length > 0
            ? Object.keys(c.multiAccounts)
            : (c.platform ? c.platform.split(',').map(p => p.trim()) : ['Servicio']);

        finalMsg = `*Tus accesos activos (${c.name}):*\n\n`;

        platformsList.forEach((platName) => {
            if (!selectionsByPlatform[platName] || selectionsByPlatform[platName].length === 0) return;

            const selectedData = selectionsByPlatform[platName];
            let accountData = c.multiAccounts && c.multiAccounts[platName]
                ? c.multiAccounts[platName]
                : {
                    email: c.accountEmail || '-',
                    password: c.accountPassword || '-',
                    profile: c.accountProfile || '-',
                    pin: c.accountPin || '-'
                };

            finalMsg += `🎬 *${platName.toUpperCase()}*\n`;
            if (selectedData.includes('correo')) finalMsg += `📧 *Correo:* ${accountData.email || '-'}\n`;
            if (selectedData.includes('pass')) finalMsg += `🔑 *Clave:* ${accountData.password || '-'}\n`;
            if (selectedData.includes('perfil')) finalMsg += `👤 *N° Perfil:* ${accountData.profile || '-'}\n`;
            if (selectedData.includes('pin')) finalMsg += `📌 *PIN:* ${accountData.pin || '-'}\n`;
            if (selectedData.includes('fecha')) finalMsg += `📅 *Vencimiento:* ${dateStr}\n`;
            if (selectedData.includes('reglas')) {
                const rulesDB = currentUserData.platformRules || {};
                let rulesText = getPlatformUsageRule(rulesDB, platName, "Uso personal en el perfil asignado.");
                finalMsg += `⚠️ *Reglas:* ${rulesText}\n`;
            }
            finalMsg += `\n`;
        });
    }

    window.open(`https://wa.me/${num}?text=${encodeURIComponent(finalMsg)}`, '_blank');
    window.closeWaSendModal();
};
/* --- MANEJO DE MENÚS DESPLEGABLES --- */
window.toggleSettingsMenu = (e) => {
    document.getElementById('settingsDropdown').classList.toggle('show');
    e.stopPropagation();
};

window.togglePlatformDropdown = (event) => {
    document.getElementById('checkboxDropdown').classList.toggle('show');
    event.stopPropagation();
};

document.addEventListener('click', (e) => {
    // Cierra el menú de Plataformas si se hace clic fuera
    const chkDrop = document.getElementById('checkboxDropdown');
    if (chkDrop && !chkDrop.contains(e.target) && e.target.id !== 'selectBox') {
        chkDrop.classList.remove('show');
    }

    // Cierra el menú de Configuración si se hace clic fuera
    const setDrop = document.getElementById('settingsDropdown');
    if (setDrop && !setDrop.contains(e.target) && e.target.textContent !== '⚙️') {
        setDrop.classList.remove('show');
    }
});
document.addEventListener('click', (e) => { if (!document.getElementById('checkboxDropdown').contains(e.target) && e.target.id !== 'selectBox') document.getElementById('checkboxDropdown').classList.remove('show'); });
document.querySelectorAll('#checkboxDropdown input').forEach(cb => { cb.addEventListener('change', () => { const checked = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value); const el = document.getElementById('selectText'); if (checked.length) { el.textContent = checked.join(', '); el.classList.add('has-selection'); } else { el.textContent = 'Plataforma(s)...'; el.classList.remove('has-selection'); } }); });

window.toggleStats = (forceUpdate = false) => {
    const p = document.getElementById('statsPanel');
    const a = document.getElementById('analyticsSection');
    if (!p) return;

    if (!forceUpdate) {
        const isVisible = p?.style?.display === 'grid';
        if (p?.style) p.style.display = isVisible ? 'none' : 'grid';
        if (a?.style) a.style.display = isVisible ? 'none' : 'flex';
    }

    if (p?.style?.display === 'grid') {
        let act = 0, w = 0, e = 0, profit = 0, income = 0, cost = 0; const t = new Date(); t.setHours(0, 0, 0, 0);
        clients.forEach(c => {
            const x = new Date(c.date); x.setMinutes(x.getMinutes() + x.getTimezoneOffset()); x.setHours(0, 0, 0, 0);
            const d = Math.ceil((x - t) / 86400000);
            if (d >= 0) { if (d > 3) act++; else w++; const uCount = c.accountUnits || 1; profit += ((c.price || 0) - (c.cost || 0)) * uCount; income += (c.price || 0) * uCount; cost += (c.cost || 0) * uCount; } else e++;
        });
        document.getElementById('statActive').innerText = act; document.getElementById('statWarning').innerText = w; document.getElementById('statExpired').innerText = e;
        document.getElementById('statProfit').innerText = `${globalCurrency}${profit.toFixed(2)}`; document.getElementById('bdIncome').innerText = `${globalCurrency}${income.toFixed(2)}`; document.getElementById('bdCost').innerText = `${globalCurrency}${cost.toFixed(2)}`; document.getElementById('bdProfit').innerText = `${globalCurrency}${profit.toFixed(2)}`;

        // ¡Magia! Renderizamos los gráficos si la librería ya cargó
        if (typeof ApexCharts !== 'undefined') {
            setTimeout(() => {
                window.renderCharts(income, cost, profit);
            }, 100);
        }
    }
};

window.exportToExcel = () => { if (!clients.length) return window.showNotification("No hay datos"); let csv = `data:text/csv;charset=utf-8,Cliente,Plataformas,WhatsApp,Unidades,Costo Total(${globalCurrency}),Precio Total(${globalCurrency}),Vencimiento\n`; clients.forEach(c => { const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); const u = c.accountUnits || 1; csv += `"${c.name}","${c.platform}",${c.phone},${u},${(c.cost || 0) * u},${(c.price || 0) * u},${exp.toLocaleDateString('es-ES')}\n`; }); const link = document.createElement("a"); link.setAttribute("href", encodeURI(csv)); link.setAttribute("download", `Clientes_${new Date().toLocaleDateString('es-ES').replace(/\//g, '-')}.csv`); document.body.appendChild(link); link.click(); document.body.removeChild(link); }
window.copyExpiredList = () => { const t = new Date(); t.setHours(0, 0, 0, 0); let exp = []; clients.forEach(c => { const x = new Date(c.date); x.setMinutes(x.getMinutes() + x.getTimezoneOffset()); x.setHours(0, 0, 0, 0); if (x < t) exp.push(`- ${c.name} | ${c.platform} | ${c.phone}`); }); if (!exp.length) return window.showNotification("Sin vencidos"); navigator.clipboard.writeText("🚨 VENCEDORES:\n\n" + exp.join('\n')).then(() => window.showNotification("Lista copiada")); }


/* --- GENERADOR DE RECIBOS EN IMAGEN (VERSIÓN DEFINITIVA IPHONE + PC) --- */
window.downloadTicket = async (clientId, event) => {
    // Capturamos el botón correctamente
    const btn = event.currentTarget || event.target;
    const originalText = btn.innerHTML;
    btn.innerHTML = "⏳ Gen...";
    btn.disabled = true;

    try {
        const c = clients.find(x => x.id === clientId);
        if (!c) return window.showNotification("Cliente no encontrado");

        // 1. Llenar los datos de texto del ticket
        document.getElementById('ticketBrand').innerText = currentUserData.name || 'Mi Panel';
        document.getElementById('ticketClient').innerText = c.name;
        document.getElementById('ticketPlatform').innerText = c.platform;

        const exp = new Date(c.date);
        exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset());
        document.getElementById('ticketDate').innerText = exp.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' });

        const total = (c.price || 0) * (c.accountUnits || 1);
        document.getElementById('ticketPrice').innerText = `${globalCurrency}${total.toFixed(2)}`;

        // 1.5 Hack Supremo: Engañar a la caché y crear un lienzo virtual (Para el Logo)
        const ticketLogo = document.getElementById('ticketLogo');
        if (ticketLogo) {
            if (currentUserData.logoUrl) {
                await new Promise((resolve) => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    img.src = currentUserData.logoUrl + (currentUserData.logoUrl.includes('?') ? '&' : '?') + 'cb=' + new Date().getTime();

                    img.onload = () => {
                        const tempCanvas = document.createElement('canvas');
                        tempCanvas.width = img.width;
                        tempCanvas.height = img.height;
                        const ctx = tempCanvas.getContext('2d');
                        ctx.drawImage(img, 0, 0);

                        ticketLogo.src = tempCanvas.toDataURL('image/png');
                        ticketLogo.style.display = 'inline-block';
                        resolve();
                    };
                    img.onerror = () => {
                        console.error("Firebase bloqueó la lectura de la imagen.");
                        ticketLogo.style.display = 'none';
                        resolve();
                    };
                });
                await new Promise(r => setTimeout(r, 150));
            } else {
                ticketLogo.style.display = 'none';
            }
        }

        // 2. Tomar la foto
        const ticketEl = document.getElementById('ticketTemplate');
        ticketEl.style.left = '0px';

        // 🔴 CORRECCIÓN: SIN allowTaint PARA EVITAR SECURITY ERROR
        const canvas = await html2canvas(ticketEl, {
            backgroundColor: '#1c1c1e',
            scale: 2,
            useCORS: true
        });

        ticketEl.style.left = '-9999px';

        // 3. COMPARTIR EN IPHONE / DESCARGAR EN PC (Blob API)
        canvas.toBlob(async (blob) => {
            const fileName = `Recibo_${c.name.replace(/\s+/g, '_')}.png`;
            const file = new File([blob], fileName, { type: "image/png" });

            // Función interna para forzar descarga si el navegador bloquea el menú
            const forceDownload = () => {
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.download = fileName;
                link.href = url;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
                window.showNotification("✅ Recibo descargado en tu dispositivo");
            };

            // Detectamos si es celular (soporta menú de compartir nativo)
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({
                        files: [file],
                        title: 'Recibo de Compra',
                        text: 'Aquí tienes tu recibo.'
                    });
                    window.showNotification("✅ Menú de compartir abierto");
                } catch (err) {
                    console.warn("El menú de compartir fue bloqueado (posible demora por datos móviles). Forzando descarga...", err);
                    // ¡AQUÍ ESTÁ LA MAGIA! Si falla por demora en datos, fuerza la descarga directa.
                    forceDownload();
                }
            } else {
                // Modo PC o Navegadores antiguos (Descarga Directa)
                forceDownload();
            }
        }, 'image/png');

    } catch (e) {
        console.error("Error completo en Recibo:", e);
        window.showNotification("Error al generar el recibo.");
    } finally {
        // Restaurar el botón original
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
};
/* --- SISTEMA DE NOTICIAS PARA EL CLIENTE (FIREBASE) --- */
window.openNewsModal = async () => {
    // 1. Apagamos el punto rojo y guardamos el "Visto"
    const badge = document.getElementById('newsBadge');
    if (badge) badge.style.display = 'none';
    localStorage.setItem('lastSeenNews', new Date().toISOString());
    document.getElementById('newsModal').style.display = 'flex';
    const sidebar = document.getElementById('newsSidebar');
    const content = document.getElementById('newsContentArea');

    // 1. LIMPIEZA INMEDIATA (Evita que se vea el Wrapped fantasma)
    sidebar.innerHTML = '<div style="padding:20px; text-align:center; color: var(--mac-text-secondary);">⏳ Buscando novedades...</div>';
    content.innerHTML = '<div style="display:flex; height:100%; align-items:center; justify-content:center;"><p style="color: var(--mac-text-secondary); text-align: center;">⏳ Cargando información...</p></div>';

    try {
        const qNews = await getDocs(collection(db, "news"));
        let noticias = [];
        qNews.forEach(d => noticias.push({ id: d.id, ...d.data() }));

        // ORDEN INTELIGENTE PARA EL CLIENTE: 1ro Fijados, 2do por fecha
        noticias.sort((a, b) => {
            if (a.isPinned && !b.isPinned) return -1;
            if (!a.isPinned && b.isPinned) return 1;
            return new Date(b.fechaIso) - new Date(a.fechaIso);
        });

        sidebar.innerHTML = '';
        content.innerHTML = '<div style="display:flex; height:100%; align-items:center; justify-content:center;"><p style="color: var(--mac-text-secondary); text-align: center;">👈 Selecciona una noticia de la izquierda para ver los detalles.</p></div>';

        if (noticias.length === 0) {
            sidebar.innerHTML = '<div style="padding:15px; text-align:center; color:var(--mac-text-secondary);">No hay noticias nuevas por ahora.</div>';
            return;
        }

        noticias.forEach((noticia) => {
            const dateStr = new Date(noticia.fechaIso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

            // Etiqueta visual de anclado
            const pinnedLabel = noticia.isPinned ? `<span style="background:var(--mac-orange); color:white; font-size:9px; padding:2px 6px; border-radius:10px; margin-right:5px; font-weight: bold;">FIJADO <i class='bx bxs-pin'></i></span>` : '';

            const div = document.createElement('div');
            div.className = 'news-item-title';
            div.innerHTML = `<strong>${noticia.titulo}</strong><br><span style="font-size:11px; font-weight:normal; opacity: 0.8; display:flex; align-items:center; margin-top: 4px;">${pinnedLabel}${dateStr}</span>`;
            div.onclick = () => window.viewNewsDetail({ ...noticia, fecha: dateStr }, div);
            sidebar.appendChild(div);
        });
    } catch (e) {
        sidebar.innerHTML = '<div style="padding:10px; color:var(--mac-red);">Error al cargar las noticias.</div>';
        content.innerHTML = '';
        console.error(e);
    }
};

window.viewNewsDetail = (noticia, element) => {
    document.querySelectorAll('.news-item-title').forEach(el => el.classList.remove('active'));
    element.classList.add('active');

    const content = document.getElementById('newsContentArea');
    let imgHtml = noticia.img ? `<img src="${noticia.img}" class="news-content-img" alt="Noticia">` : '';
    content.innerHTML = `
        ${imgHtml}
        <h2 style="margin-top: 0; margin-bottom: 10px; font-size: 20px;">${noticia.titulo}</h2>
        <p style="font-size: 14px; line-height: 1.6; color: var(--mac-text-main); margin-bottom: 20px; white-space: pre-wrap;">${noticia.desc}</p>
    `;
};

/* =========================================================
   A.G.C. WRAPPED - ALGORITMO DE MÉTRICAS PREMIUM SIN LOGO
========================================================= */
// 1. Guardar la meta mensual en Firebase
// 1. Guardar la meta mensual en Firebase
window.setFinancialGoal = async () => {
    const { value: goal } = await Swal.fire({
        title: '🎯 Define tu Meta',
        input: 'number',
        inputLabel: '¿Cuánto de GANANCIA NETA quieres lograr este mes?',
        inputPlaceholder: 'Ej: 1500',
        inputValue: currentUserData.financialGoal || '',
        showCancelButton: true,
        confirmButtonColor: 'var(--mac-blue)',
        confirmButtonText: 'Guardar Meta',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    if (goal) {
        try {
            await updateDoc(doc(db, "users", currentUser.uid), { financialGoal: parseFloat(goal) });
            currentUserData.financialGoal = parseFloat(goal);
            window.showNotification("✅ Proyección financiera actualizada");
            window.loadFinanceData();
        } catch (e) { window.showNotification("Error: " + e.message); }
    }
};

// 2. Procesar todos los datos y dar consejos inteligentes
// --- NUEVO SISTEMA DE FILTROS FINANCIEROS (CON UI PERSONALIZADA) ---
window.currentDashboardFilter = 'proyeccion';

// 1. Abrir/Cerrar el menú
window.toggleTimeFilter = () => {
    document.getElementById('customTimeFilter').classList.toggle('open');
};

// 2. Al hacer clic en una opción
window.selectTimeFilter = (value, text, iconClass, event) => {
    event.stopPropagation(); // Evita que el clic lo cierre e inmediatamente lo abra

    // Cambiar el texto y el ícono principal
    document.getElementById('timeFilterText').innerText = text;
    document.querySelector('.time-filter-selected i:first-child').className = `bx ${iconClass}`;

    // Iluminar la opción seleccionada
    document.querySelectorAll('.time-option').forEach(opt => opt.classList.remove('active'));
    event.currentTarget.classList.add('active');

    // Cerrar el menú
    document.getElementById('customTimeFilter').classList.remove('open');

    // Ejecutar tu lógica de gráficos existente
    window.changeDashboardFilter(value);
};

// 3. Cerrar el menú si hacen clic en cualquier otra parte de la pantalla
document.addEventListener('click', (e) => {
    const filter = document.getElementById('customTimeFilter');
    if (filter && !filter.contains(e.target)) {
        filter.classList.remove('open');
    }
});

window.changeDashboardFilter = (val) => {
    window.currentDashboardFilter = val;
    window.loadFinanceData();
};

window.loadFinanceData = () => {
    let act = 0, profit = 0, income = 0, cost = 0;
    const t = new Date(); t.setHours(0, 0, 0, 0);
    let validAccountsCount = 0;
    const filter = window.currentDashboardFilter;

    // Fechas límite para filtros históricos
    const semanaInicio = new Date(t); semanaInicio.setDate(semanaInicio.getDate() - 6);
    const mesInicio = new Date(t.getFullYear(), t.getMonth(), 1);
    const anioInicio = new Date(t.getFullYear(), 0, 1);

    clients.forEach(c => {
        const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);

        // Magia: Extraer fecha de pago aproximada restando los meses contratados
        const mesesContratados = c.accountMonths || 1;
        const fechaPago = new Date(exp);
        fechaPago.setMonth(fechaPago.getMonth() - mesesContratados);

        const d = Math.ceil((exp - t) / 86400000); // Días para vencer
        let entraEnFiltro = false;

        // Evaluador de filtros
        if (filter === 'proyeccion') { if (d >= 0 && d <= 14) entraEnFiltro = true; }
        else if (filter === 'hoy') { if (fechaPago.getTime() === t.getTime()) entraEnFiltro = true; }
        else if (filter === 'semana') { if (fechaPago >= semanaInicio && fechaPago <= t) entraEnFiltro = true; }
        else if (filter === 'mes') { if (fechaPago >= mesInicio && fechaPago <= t) entraEnFiltro = true; }
        else if (filter === 'anio') { if (fechaPago >= anioInicio && fechaPago <= t) entraEnFiltro = true; }

        // Sumar a tarjetas principales SOLO si pasa el filtro
        if (entraEnFiltro) {
            const uCount = c.accountUnits || 1;
            profit += ((c.price || 0) - (c.cost || 0)) * uCount;
            income += (c.price || 0) * uCount;
            cost += (c.cost || 0) * uCount;
            validAccountsCount += uCount;
        }

        // Las cuentas activas siempre se muestran en global para no asustar al usuario
        if (d >= 0) act++;
    });

    if (document.getElementById('bdIncomeFin')) document.getElementById('bdIncomeFin').innerText = `${globalCurrency}${income.toFixed(2)}`;
    if (document.getElementById('bdCostFin')) document.getElementById('bdCostFin').innerText = `${globalCurrency}${cost.toFixed(2)}`;
    if (document.getElementById('bdProfitFin')) document.getElementById('bdProfitFin').innerText = `${globalCurrency}${profit.toFixed(2)}`;
    if (document.getElementById('chartHeaderCuentas')) document.getElementById('chartHeaderCuentas').innerText = act;
    if (document.getElementById('chartHeaderCuentasFin')) document.getElementById('chartHeaderCuentasFin').innerText = act;

    // --- LÓGICA DE METAS Y ASESOR FINANCIERO (Se mantiene igual) ---
    const goal = currentUserData.financialGoal || 0;
    const displayGoal = document.getElementById('displayFinancialGoal');
    const progressBar = document.getElementById('goalProgressBar');
    const progressText = document.getElementById('goalProgressText');
    const advisorBox = document.getElementById('financeAdvisorBox');

    if (displayGoal) displayGoal.innerText = `${globalCurrency}${goal.toFixed(2)}`;

    if (goal > 0) {
        let pct = (profit / goal) * 100;
        if (pct < 0) pct = 0;

        if (progressBar) progressBar.style.width = `${Math.min(pct, 100)}%`;
        if (progressText) progressText.innerText = `${pct.toFixed(1)}%`;

        if (profit >= goal) {
            if (advisorBox) { advisorBox.innerHTML = `<strong>¡Felicidades! 🏆</strong> Has superado tu meta mensual de ganancia. Estás obteniendo una rentabilidad del <strong>${((profit / cost) * 100).toFixed(0)}%</strong> sobre tu inversión total.`; advisorBox.style.borderLeftColor = 'var(--mac-green)'; }
        } else {
            const faltante = goal - profit;
            const avgCost = validAccountsCount > 0 ? (cost / validAccountsCount) : 0;
            const avgProfitPerAccount = validAccountsCount > 0 ? (profit / validAccountsCount) : 0;

            let adviceHTML = `Te faltan <strong>${globalCurrency}${faltante.toFixed(2)}</strong> de ganancia para lograr tu meta mensual.<br><br>`;
            if (avgProfitPerAccount > 0) {
                const accountsNeeded = Math.ceil(faltante / avgProfitPerAccount);
                const suggestedPriceFor10 = avgCost + (faltante / 10);
                adviceHTML += `💡 <strong>¿Cómo lograrlo?</strong><br>• Puedes vender <strong>${accountsNeeded} cuentas más</strong> manteniendo tu precio actual.<br>• ⚡ <strong>Vía rápida:</strong> Si prefieres llegar a la meta vendiendo <strong>solo 10 cuentas nuevas</strong>, deberías venderlas a <strong>${globalCurrency}${suggestedPriceFor10.toFixed(2)}</strong> cada una.`;
            } else if (validAccountsCount > 0) { adviceHTML += `⚠️ Actualmente estás vendiendo a un precio menor o igual a tu inversión.`; }
            else { adviceHTML += `💡 Registra tus primeras ventas (con Costo y Precio) para que la IA calcule las estrategias necesarias.`; }

            if (advisorBox) { advisorBox.innerHTML = adviceHTML; advisorBox.style.borderLeftColor = 'var(--mac-orange)'; }
        }
    } else {
        if (progressBar) progressBar.style.width = '0%';
        if (progressText) progressText.innerText = '0%';
        if (advisorBox) { advisorBox.innerHTML = `💡 Aún no has definido una meta. Haz clic en <strong>Fijar Meta</strong> para proyectar tus ganancias.`; advisorBox.style.borderLeftColor = 'var(--mac-blue)'; }
    }

    // --- NUEVO: CÁLCULOS DE RETENCIÓN, CRECIMIENTO Y RENTABILIDAD ---
    let totalActivos = 0;
    let clientesRenovados = 0;
    let ingresosMesActual = 0;
    let ingresosMesAnterior = 0;
    let margenesPlataforma = {};

    const currentMonth = t.getMonth();
    const lastMonth = currentMonth === 0 ? 11 : currentMonth - 1;
    const lastMonthYear = currentMonth === 0 ? t.getFullYear() - 1 : t.getFullYear();

    clients.forEach(c => {
        // Tasa de Retención
        if (c.statusCat !== 'expired') {
            totalActivos++;
            if (c.renovations > 0) clientesRenovados++;
        }

        const exp = new Date(c.date);
        exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset());
        const fechaPago = new Date(exp);
        fechaPago.setMonth(fechaPago.getMonth() - (c.accountMonths || 1));

        const pIncome = (c.price || 0) * (c.accountUnits || 1);
        const pCost = (c.cost || 0) * (c.accountUnits || 1);

        // Crecimiento Mensual
        if (fechaPago.getMonth() === currentMonth && fechaPago.getFullYear() === t.getFullYear()) {
            ingresosMesActual += pIncome;
        } else if (fechaPago.getMonth() === lastMonth && fechaPago.getFullYear() === lastMonthYear) {
            ingresosMesAnterior += pIncome;
        }

        // Top Margen Rentabilidad
        let platKey = c.platform || 'Otros';
        if (!margenesPlataforma[platKey]) margenesPlataforma[platKey] = { income: 0, cost: 0, profit: 0 };
        margenesPlataforma[platKey].income += pIncome;
        margenesPlataforma[platKey].profit += (pIncome - pCost);
    });

    // Pintar Retención
    const tasaRetencion = totalActivos > 0 ? (clientesRenovados / totalActivos) * 100 : 0;
    if (document.getElementById('retentionRateText')) document.getElementById('retentionRateText').innerText = `${tasaRetencion.toFixed(1)}%`;
    if (document.getElementById('retentionBar')) document.getElementById('retentionBar').style.width = `${tasaRetencion}%`;
    if (document.getElementById('retentionDetailsText')) document.getElementById('retentionDetailsText').innerText = `${clientesRenovados} de ${totalActivos} clientes activos renovaron este mes.`;

    // Pintar Crecimiento
    let tasaCrecimiento = 0;
    if (ingresosMesAnterior > 0) {
        tasaCrecimiento = ((ingresosMesActual - ingresosMesAnterior) / ingresosMesAnterior) * 100;
    } else if (ingresosMesActual > 0) {
        tasaCrecimiento = 100;
    }
    if (document.getElementById('growthRateText')) document.getElementById('growthRateText').innerText = `${tasaCrecimiento >= 0 ? '+' : ''}${tasaCrecimiento.toFixed(1)}%`;
    if (document.getElementById('growthDetailsText')) document.getElementById('growthDetailsText').innerText = `Mes actual: ${globalCurrency}${ingresosMesActual.toFixed(2)} | Mes anterior: ${globalCurrency}${ingresosMesAnterior.toFixed(2)}`;

    // Pintar Top Rentabilidad (Margen)
    let marginArray = Object.keys(margenesPlataforma).map(key => {
        let m = margenesPlataforma[key];
        let marginPct = m.income > 0 ? (m.profit / m.income) * 100 : 0;
        return { platform: key, margin: marginPct, profit: m.profit };
    }).sort((a, b) => b.margin - a.margin).slice(0, 5);

    const topMarginList = document.getElementById('topMarginStatsList');
    if (topMarginList) {
        topMarginList.innerHTML = marginArray.length === 0 ? '<p style="font-size:12px; color:var(--mac-text-secondary);">No hay datos suficientes.</p>' : '';
        marginArray.forEach(item => {
            topMarginList.innerHTML += `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.05); padding:10px; border-radius:8px;">
                    <strong style="color:var(--mac-text-main); font-size:13px;">${item.platform}</strong>
                    <div style="text-align:right;">
                        <span style="color:var(--mac-green); font-weight:bold; font-size:14px;">${item.margin.toFixed(1)}%</span><br>
                        <span style="color:var(--mac-text-secondary); font-size:11px;">Neta: ${globalCurrency}${item.profit.toFixed(2)}</span>
                    </div>
                </div>
            `;
        });
    }

    // Pintar Ingresos por Método de Pago
    const pmContainer = document.getElementById('paymentMethodsStatsList');
    if (pmContainer && currentUserData.paymentMethods && currentUserData.paymentMethods.length > 0) {
        pmContainer.innerHTML = '';
        const methods = currentUserData.paymentMethods;
        const avg = income / methods.length; // Estimado estadístico visual
        methods.forEach(m => {
            const pct = income > 0 ? ((avg / income) * 100).toFixed(1) : 0;
            pmContainer.innerHTML += `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.05); padding:10px; border-radius:8px;">
                    <strong style="color:var(--mac-text-main); font-size:13px;">🏦 ${m.bank}</strong>
                    <div style="text-align:right;">
                        <span style="color:#bf5af2; font-weight:bold; font-size:14px;">${globalCurrency}${avg.toFixed(2)}</span><br>
                        <span style="color:var(--mac-text-secondary); font-size:11px;">${pct}% del ingreso total</span>
                    </div>
                </div>
            `;
        });
    } else if (pmContainer) {
        pmContainer.innerHTML = '<p style="color: #888; font-size: 13px;">Aún no tienes métodos de pago agregados.</p>';
    }
    // --- FIN NUEVOS CÁLCULOS ---

    // Dibujar Gráficos enviando el filtro
    setTimeout(() => {
        if (typeof ApexCharts !== 'undefined') window.renderCharts(income, cost, profit, filter);
    }, 100);
};

window.downloadWrapup = async (acc, platform, day, clientName, clientUnits, frase, mes, event) => {
    const btn = event.currentTarget;
    const originalText = btn.innerHTML;
    btn.innerHTML = "⏳ Creando Estado HD...";
    btn.disabled = true;

    try {
        document.getElementById('wrapupBrand').innerText = currentUserData.name || 'Mi Panel';
        document.getElementById('wrapupMonth').innerText = mes;
        document.getElementById('wrapupPhrase').innerText = `"${frase}"`;
        document.getElementById('wrapupAccounts').innerText = acc;
        document.getElementById('wrapupTopPlatform').innerText = platform;
        document.getElementById('wrapupTopDay').innerText = day;
        document.getElementById('wrapupTopClient').innerText = clientName;
        document.getElementById('wrapupClientAccounts').innerText = `${clientUnits} cuentas registradas en el mes`;

        setTimeout(async () => {
            const wrapupEl = document.getElementById('wrapupTemplate');
            wrapupEl.style.left = '0px';
            wrapupEl.style.top = '0px';

            const canvas = await html2canvas(wrapupEl, {
                backgroundColor: '#000000',
                scale: 2
            });

            wrapupEl.style.left = '-9999px';
            wrapupEl.style.top = '-9999px';

            const link = document.createElement('a');
            link.download = `AGC_Wrapped_${mes.replace(/\s+/g, '_')}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();

            window.showNotification("¡Tu tarjeta Wrapped se descargó con éxito! 🏆");
            btn.innerHTML = originalText;
            btn.disabled = false;
        }, 150);

    } catch (e) {
        console.error(e);
        window.showNotification("Error al compilar la imagen.");
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
};

window.openMobileClientModal = (id) => {
    const c = clients.find(x => x.id === id);
    if (!c) return;

    // 1. Llenar textos principales
    const mcName = document.getElementById('mcName');
    if (mcName) mcName.innerText = c.name;

    const mcPhone = document.getElementById('mcPhone');
    if (mcPhone) mcPhone.innerText = c.phone;

    const uCount = c.accountUnits || 1;
    const total = (c.price || 0) * uCount;
    const mcPrice = document.getElementById('mcPrice');
    if (mcPrice) mcPrice.innerText = `${globalCurrency}${total.toFixed(2)}`;

    const exp = new Date(c.date);
    exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset());
    exp.setHours(0, 0, 0, 0);

    const mcDate = document.getElementById('mcDate');
    if (mcDate) mcDate.innerText = exp.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

    // 🛡️ CORRECCIÓN 1: Validar que el HTML de Novedades exista antes de modificarlo
    const badgesContainer = document.getElementById('mcBadges');
    if (badgesContainer) {
        badgesContainer.innerHTML = '';
        if (c.tag) badgesContainer.innerHTML += `<span style="background: ${c.tagColor}15; color: ${c.tagColor}; font-size: 11px; padding: 4px 8px; border-radius: 6px; border: 1px solid ${c.tagColor}50; font-weight:bold;">${c.tag}</span>`;
        if (c.renovations > 0) badgesContainer.innerHTML += `<span style="font-size: 11px; color: #5c4000; background: linear-gradient(110deg, #FFD700 0%, #FFF8DC 50%, #FFD700 100%); padding: 4px 8px; border-radius: 6px; font-weight: bold; border: 1px solid #FFD700;"><i class='bx bxs-star'></i> Cliente Fiel (${c.renovations})</span>`;
    }

    const notesContainer = document.getElementById('mcNotesContainer');
    if (notesContainer) {
        if (c.notes) {
            const mcNotes = document.getElementById('mcNotes');
            if (mcNotes) mcNotes.innerText = c.notes;
            notesContainer.style.display = 'block';
        } else {
            notesContainer.style.display = 'none';
        }
    }

    // 2. Calcular estado
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((exp - today) / 86400000);
    const statusCat = diffDays > 3 ? 'active' : (diffDays >= 0 ? 'warning' : 'expired');
    const stText = diffDays > 0 ? `Faltan ${diffDays} d` : (diffDays === 0 ? 'Hoy' : 'Vencido');

    const statusBadge = document.getElementById('mcStatus');
    if (statusBadge) {
        statusBadge.className = `status ${statusCat}`;
        statusBadge.innerText = stText;
    }

    // 🛡️ CORRECCIÓN 2: Limpiar nombres con comillas (Ej: McDonald's) para que no rompan el botón HTML
    const safeName = c.name ? c.name.replace(/'/g, "\\'") : '';
    const safePlatform = c.platform ? c.platform.replace(/'/g, "\\'") : '';

    // 3. Inyectar Botones Grandes
    const renewBtn = statusCat !== 'active' ? `<button class="action-btn btn-renew" style="padding:12px; font-size:14px;" onclick="window.closeModals(); window.renewClient('${c.id}')"><i class='bx bx-refresh'></i> Renovar</button>` : '';

    const mcActions = document.getElementById('mcActions');
    if (mcActions) {
        mcActions.innerHTML = `
            <button class="action-btn btn-wa" style="padding:12px; font-size:14px;" onclick="window.closeModals(); window.openWaSendModal('${c.id}')"><i class='bx bxl-whatsapp'></i> WhatsApp</button>
            <button class="action-btn" style="padding:12px; font-size:14px; background: rgba(94, 92, 230, 0.15); color: var(--mac-blue); font-weight: bold;" onclick="window.closeModals(); window.sendClientPortalWa('${c.phone}', '${c.id}')"><i class='bx bx-globe'></i> Link Portal</button>
            <button class="action-btn" style="padding:12px; font-size:14px; background: rgba(175, 82, 222, 0.15); color: #AF52DE; font-weight: bold;" onclick="window.downloadTicket('${c.id}', event)"><i class='bx bx-receipt'></i> Recibo</button>
            <button class="action-btn" style="padding:12px; font-size:14px; background: rgba(0, 122, 255, 0.15); color: #007AFF; font-weight: bold;" onclick="window.closeModals(); window.openLinkModal('${c.id}', '${safePlatform}')"><i class='bx bx-link'></i> Vincular</button>
            <button class="action-btn" style="padding:12px; font-size:14px; color: var(--mac-text-main);" onclick="window.closeModals(); window.startEdit('${c.id}')"><i class='bx bx-edit-alt'></i> Editar</button>
            <button class="action-btn btn-del" style="padding:12px; font-size:14px;" onclick="window.closeModals(); window.deleteClient('${c.id}')"><i class='bx bx-trash'></i> Borrar</button>
            ${renewBtn}
        `;
    }

    // 4. Mostrar el modal
    const mobileModal = document.getElementById('mobileClientModal');
    if (mobileModal) {
        mobileModal.style.display = 'flex';
    } else {
        console.warn("No se encontró el contenedor con ID 'mobileClientModal' en el HTML.");
    }
};

/* --- SISTEMA DE NOTIFICACIONES PUSH (FCM) --- */
window.requestNotificationPermission = async () => {
    try {
        if (!('Notification' in window) || !('serviceWorker' in navigator)) return;

        const permission = await Notification.requestPermission();
        if (permission !== 'granted') return;

        const swReg = await navigator.serviceWorker.register('./firebase-messaging-sw.js');
        const activeSwReg = await navigator.serviceWorker.ready;

        const currentToken = await getToken(messaging, {
            vapidKey: 'BKBlbQcgMzLg-oCuFXjhn_2ekkAcrsGRS49RP3mKBvJDB-fPLzovUeYnNfmFi96ib5RtjJzta5nMlm7VsmSJC7k',
            serviceWorkerRegistration: activeSwReg || swReg
        });

        if (currentToken && currentUser?.uid) {
            await updateDoc(doc(db, "users", currentUser.uid), {
                fcmTokens: arrayUnion(currentToken)
            });
        }
    } catch (error) {
        // Silencioso para evitar errores en navegadores sin soporte o modo incógnito
    }
};

/* --- SISTEMA DE INSTALACIÓN DE LA APP (PWA) --- */
let deferredPrompt;

// Escucha el evento del navegador que dice "Listo para instalar"
window.addEventListener('beforeinstallprompt', (e) => {
    // Evita que el navegador muestre su propia alerta predeterminada
    e.preventDefault();
    // Guarda el evento para usarlo luego
    deferredPrompt = e;
    // Muestra nuestro botón de instalación
    const installBtn = document.getElementById('btnInstallApp');
    if (installBtn) installBtn.style.display = 'block';
});

// Función que se ejecuta al darle clic al botón
window.installApp = async () => {
    if (deferredPrompt) {
        // Lanza la ventana oficial de instalación
        deferredPrompt.prompt();
        // Espera a ver qué decide el usuario
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            console.log('App A.G.C. instalada con éxito');
        }
        // Limpia la variable y oculta el botón porque ya se instaló
        deferredPrompt = null;
        document.getElementById('btnInstallApp').style.display = 'none';
    }
};

// Si la app ya se instaló con éxito, nos aseguramos de ocultar el botón
window.addEventListener('appinstalled', () => {
    const installBtn = document.getElementById('btnInstallApp');
    if (installBtn) installBtn.style.display = 'none';
    window.showNotification("¡App instalada correctamente! 📱");
});

/* --- CONEXIÓN CON EL BACKEND DE WHATSAPP (CON MURO DE PAGO) --- */
window.vincularBot = async () => {
    // 🔒 Verificamos si es un usuario Demo (omitido para administradores)
    const plan = currentUserData.plan_actual || 'demo';
    if (!window.isUserAdmin() && (plan === 'demo' || plan === 'basico')) { // Ahora bloqueamos a demo y básico

        window.closeModals();

        Swal.fire({
            icon: 'lock',
            title: 'Función Premium',
            text: 'Conectar tu propio número de WhatsApp para enviar recordatorios es exclusivo del Plan PRO.',
            confirmButtonText: '💎 Ver Planes',
            confirmButtonColor: '#007AFF',
            showCancelButton: true,
            cancelButtonText: 'Cancelar',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        }).then((result) => {
            if (result.isConfirmed) {
                window.mostrarPlanesSuscripcion(); // <-- Aquí llamamos al catálogo
            }
        });
        return;
    }

    const qrContainer = document.getElementById('qrContainer');
    const botStatus = document.getElementById('botStatus');
    const botQrImage = document.getElementById('botQrImage');

    qrContainer.style.display = 'block';
    botQrImage.style.display = 'none';
    botStatus.innerText = "⏳ Conectando con el servidor...";

    try {
        // Reemplaza los números por la IP real de tu servidor en DigitalOcean
        const response = await fetch(`https://bot.panelagc.com/api/conectar/${currentUser.uid}`);
        const data = await response.json();

        if (data.status === 'qr') {
            botQrImage.src = data.qr;
            botQrImage.style.display = 'inline-block';
            botStatus.innerText = "📱 Escanea este código con tu WhatsApp para activar el bot.";
            botStatus.style.color = "var(--mac-text-main)";
        }
        else if (data.status === 'conectado') {
            botQrImage.style.display = 'none';
            botStatus.innerText = "✅ " + data.message;
            botStatus.style.color = "var(--mac-green)";
        }
        else {
            botQrImage.style.display = 'none';
            botStatus.innerText = "❌ " + (data.message || "No se pudo generar el QR. Intenta nuevamente.");
            botStatus.style.color = "var(--mac-red)";
        }
    } catch (e) {
        botQrImage.style.display = 'none';
        botStatus.innerText = "❌ Error: El servidor central de A.G.C. está apagado.";
        botStatus.style.color = "var(--mac-red)";
        console.error(e);
    }
};

/* --- MOSTRAR CATÁLOGO DE PLANES A LOS DISTRIBUIDORES --- */
window.mostrarPlanesSuscripcion = () => {
    Swal.fire({
        title: '💎 Mejora tu Panel A.G.C.',
        html: `
            <div style="text-align: left; margin-top: 14px; display: flex; flex-direction: column; gap: 10px;">
                <div style="background: rgba(52, 199, 89, 0.1); border: 1px solid var(--mac-green); padding: 13px 14px; border-radius: 12px;">
                    <h4 style="margin: 0 0 4px 0; color: var(--mac-green); display: flex; justify-content: space-between; align-items: center;"><span>Plan Básico</span> <span>S/ 35 (Pago Único)</span></h4>
                    <p style="margin: 0; font-size: 12.5px; color: var(--mac-text-main); line-height: 1.4;">Hasta 100 clientes + Tiendita Web + Portal de Clientes + Motor de Códigos IMAP.</p>
                </div>
                <div style="background: rgba(94, 92, 230, 0.12); border: 1px solid #5e5ce6; padding: 13px 14px; border-radius: 12px;">
                    <h4 style="margin: 0 0 4px 0; color: #7a78ff; display: flex; justify-content: space-between; align-items: center;"><span>Plan PRO</span> <span>S/ 25 / mes</span></h4>
                    <p style="margin: 0; font-size: 12.5px; color: var(--mac-text-main); line-height: 1.4;">Clientes ilimitados + <strong>Bot WhatsApp propio</strong> + Campañas Spintax + Estados/Grupos + Pasarelas MP/Binance.</p>
                </div>
                <div style="background: linear-gradient(135deg, rgba(226,232,240,0.16), rgba(148,163,184,0.08)); border: 1.5px solid rgba(203,213,225,0.65); padding: 13px 14px; border-radius: 12px;">
                    <h4 style="margin: 0 0 4px 0; color: var(--mac-text-main); display: flex; justify-content: space-between; align-items: center; gap: 6px;"><span style="display:inline-flex; align-items:center; gap:6px;">Plan VIP <span class="badge-vip-platinum" style="font-size:9.5px; padding:2px 7px;">PLATINO</span></span> <span>S/ 45 / mes</span></h4>
                    <p style="margin: 0; font-size: 12.5px; color: var(--mac-text-main); line-height: 1.4;">Todo el Plan PRO + <strong>Agente de Ventas y Soporte IA 24/7 en WhatsApp</strong> + Perfil Platino exclusivo.</p>
                </div>
            </div>
            <p style="font-size: 12.5px; margin-top: 14px; color: var(--mac-text-secondary);">Contáctanos por WhatsApp para activar tu licencia al instante.</p>
        `,
        confirmButtonText: '<i class="bx bxl-whatsapp"></i> Contactar Administrador',
        confirmButtonColor: '#25D366',
        showCancelButton: true,
        cancelButtonText: 'Cerrar',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    }).then((result) => {
        if (result.isConfirmed) {
            window.open('https://wa.me/51961341323?text=Hola,%20quiero%20mejorar%20mi%20plan%20en%20el%20Panel%20A.G.C.', '_blank');
        }
    });
};

/* --- SISTEMA DE ALERTA DE NUEVAS NOTICIAS --- */
window.checkNewNews = async () => {
    try {
        // Traemos solo la noticia más reciente para no gastar lecturas en Firebase
        const qNews = query(collection(db, "news"), limit(1));
        const snap = await getDocs(qNews);

        if (!snap.empty) {
            let noticias = [];
            snap.forEach(d => noticias.push(d.data()));
            // Ordenamos para asegurar que tenemos la más nueva
            noticias.sort((a, b) => new Date(b.fechaIso) - new Date(a.fechaIso));

            const latestNewsDate = noticias[0].fechaIso;
            const lastSeen = localStorage.getItem('lastSeenNews');

            // Si nunca ha visto las noticias, o si la noticia más nueva es más reciente que su última visita
            if (!lastSeen || new Date(latestNewsDate) > new Date(lastSeen)) {
                const badge = document.getElementById('newsBadge');
                if (badge) badge.style.display = 'block';
            }
        }
    } catch (e) {
        console.error("Error revisando noticias:", e);
    }
};

/* ==========================================
   MÓDULO: MI TIENDITA (EXCLUSIVO PLAN PRO)
========================================== */

window.openStoreModal = () => {
    const plan = (currentUserData.plan_actual || 'demo').toLowerCase();

    if (!window.isUserAdmin() && plan !== 'basico' && plan !== 'pro' && plan !== 'vip' && plan !== 'elite') {
        window.closeModals(true);
        Swal.fire({
            icon: 'lock', title: 'Función de Suscripción', text: 'Tener tu propio Catálogo Web para vender en automático requiere el Plan Básico o PRO.',
            confirmButtonText: '💎 Ver Planes', confirmButtonColor: '#007AFF', showCancelButton: true, cancelButtonText: 'Cancelar',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff', color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        }).then((result) => { if (result.isConfirmed) window.mostrarPlanesSuscripcion(); });
        return;
    }

    window.closeModals(false);
    const linkInput = document.getElementById('storeLinkInput');
    if (linkInput) {
        linkInput.value = window.getStoreUrl();
    }

    // 🔥 ACTUALIZAR EL SWITCH DE ESTADO
    const storeToggle = document.getElementById('storeActiveToggle');
    if (storeToggle) storeToggle.checked = currentUserData.storeActive !== false; // true por defecto

    // 🔥 Renderizamos los productos y categorías directamente
    window.renderStoreItems();
    window.syncStoreCategories();
    window.populateCouponTargets();

    // 🪄 MAGIA EXTRA: Resetea el modal a la primera pestaña (Catálogo) siempre que se abra
    const tabBtn = document.querySelector('#storeModal .chrome-tab');
    if (tabBtn) {
        window.switchStoreAdminTab('tabCatalogo', tabBtn);
    }
    // --- NUEVO: MOSTRAR ESTADÍSTICAS AL DUEÑO ---
    const ownerStatsContainer = document.getElementById('ownerStoreStats');
    if (ownerStatsContainer) {
        const vistas = currentUserData.storeViews || 0;
        const ventas = currentUserData.storeSalesCount || 0;
        const ingresos = currentUserData.storeRevenue || 0;

        ownerStatsContainer.innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-bottom: 20px;">
                <div style="background: var(--mac-surface); padding: 15px; border-radius: 12px; border: 1px solid var(--mac-border); text-align: center; box-shadow: 0 4px 10px rgba(0,0,0,0.05);">
                    <i class='bx bx-show' style="font-size: 24px; color: var(--mac-blue); margin-bottom: 5px;"></i>
                    <h4 style="margin: 0 0 5px 0; color: var(--mac-text-main); font-size: 20px;">${vistas}</h4>
                    <span style="font-size: 10px; color: var(--mac-text-secondary); text-transform: uppercase; font-weight: bold; display: flex; align-items: center; justify-content: center; gap: 4px;">
                        Visitas Únicas 
                        <i class='bx bx-edit' style="cursor: pointer; color: var(--mac-blue); font-size: 14px;" onclick="window.corregirVisitasTienda()" title="Corregir Visitas"></i>
                    </span>
                </div>
                <div style="background: var(--mac-surface); padding: 15px; border-radius: 12px; border: 1px solid var(--mac-border); text-align: center; box-shadow: 0 4px 10px rgba(0,0,0,0.05);">
                    <i class='bx bx-shopping-bag' style="font-size: 24px; color: var(--mac-green); margin-bottom: 5px;"></i>
                    <h4 style="margin: 0 0 5px 0; color: var(--mac-text-main); font-size: 20px;">${ventas}</h4>
                    <span style="font-size: 10px; color: var(--mac-text-secondary); text-transform: uppercase; font-weight: bold;">Ventas Tiendita</span>
                </div>
                <div style="background: var(--mac-surface); padding: 15px; border-radius: 12px; border: 1px solid var(--mac-border); text-align: center; box-shadow: 0 4px 10px rgba(0,0,0,0.05);">
                    <i class='bx bx-money' style="font-size: 24px; color: var(--mac-orange); margin-bottom: 5px;"></i>
                    <h4 style="margin: 0 0 5px 0; color: var(--mac-text-main); font-size: 20px;">${globalCurrency}${ingresos.toFixed(2)}</h4>
                    <span style="font-size: 10px; color: var(--mac-text-secondary); text-transform: uppercase; font-weight: bold;">Ingresos Tiendita</span>
                </div>
            </div>
        `;
    }
    document.getElementById('storeModal').style.display = 'flex';
};

// 🔥 NUEVA FUNCIÓN: Apagar o Prender la tienda
window.toggleStoreActive = async (checkbox) => {
    try {
        const isActive = checkbox.checked;
        await updateDoc(doc(db, "users", currentUser.uid), { storeActive: isActive });
        currentUserData.storeActive = isActive;
        window.showNotification(isActive ? "Tienda Abierta 🟢" : "Tienda Cerrada 🔴");
    } catch (e) {
        window.showNotification("Error guardando el estado: " + e.message);
        checkbox.checked = !checkbox.checked; // Revierte si hay error
    }
};

window.saveExternalStore = async () => {
    const url = document.getElementById('storeExternalInput').value.trim();
    if (!url) return window.showNotification("Por favor, ingresa un link válido.");
    if (!url.startsWith('http')) return window.showNotification("⚠️ El link debe empezar con http:// o https://");
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { externalStoreUrl: url });
        currentUserData.externalStoreUrl = url;
        document.getElementById('storeExternalInput').value = '';
        window.showNotification("¡Catálogo externo vinculado con éxito! 🔗");
        window.openStoreModal();
    } catch (e) { window.showNotification("Error: " + e.message); }
};

window.removeExternalStore = async () => {
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { externalStoreUrl: null });
        currentUserData.externalStoreUrl = null;
        window.showNotification("Catálogo desvinculado. Tiendita interna reactivada 🏪");
        window.openStoreModal();
    } catch (e) { window.showNotification("Error: " + e.message); }
};

window.handleStoreTypeChange = () => {
    const isAutoStock = document.getElementById('storeAutoStock').checked;
    if (isAutoStock) window.toggleStoreStockFields();
};

window.toggleStoreStockFields = () => {
    const isChecked = document.getElementById('storeAutoStock').checked;
    const configDiv = document.getElementById('storeStockConfig');
    const type = document.getElementById('storeType') ? document.getElementById('storeType').value : 'Servicio';
    const addComboBtn = document.getElementById('btnAddComboPlatformBtn');
    const label = document.getElementById('storeStockLabel');

    if (isChecked) {
        configDiv.style.display = 'flex';
        const listContainer = document.getElementById('storeStockPlatformsList');
        listContainer.innerHTML = '';
        if (type === 'Combo') {
            label.innerText = 'Selecciona las plataformas del inventario que integran este Combo:';
            if (addComboBtn) addComboBtn.style.display = 'inline-flex';
            window.addStoreStockSelectRow();
            window.addStoreStockSelectRow();
        } else {
            label.innerText = 'Selecciona la plataforma del inventario vinculada a este servicio:';
            if (addComboBtn) addComboBtn.style.display = 'none';
            window.addStoreStockSelectRow();
        }
    } else {
        configDiv.style.display = 'none';
        document.getElementById('storeStockPlatformsList').innerHTML = '';
        window.updateStoreStockCount();
    }
};

window.addStoreStockSelectRow = () => {
    const listContainer = document.getElementById('storeStockPlatformsList');
    const stock = currentUserData.inventory || [];
    const platformsEnStock = [...new Set(stock.filter(i => i.status === 'libre').map(i => i.platform))];

    const rowDiv = document.createElement('div');
    rowDiv.className = 'store-stock-row';
    rowDiv.style.cssText = 'display: flex; gap: 8px; align-items: center;';

    let selectHTML = `<select class="store-stock-select" onchange="window.updateStoreStockCount()" style="flex: 1; padding: 6px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); font-size: 12px;">`;
    selectHTML += `<option value="">Selecciona plataforma...</option>`;
    platformsEnStock.forEach(p => {
        const countLibres = stock.filter(i => i.status === 'libre' && i.platform === p).length;
        selectHTML += `<option value="${p}">${p} (${countLibres} en stock)</option>`;
    });
    selectHTML += `</select>`;

    const removeBtnHTML = listContainer.children.length > 0 ?
        `<button type="button" class="action-btn btn-del" style="padding: 4px 8px; font-size: 11px;" onclick="this.parentElement.remove(); window.updateStoreStockCount();"><i class='bx bx-trash'></i></button>` : '';

    rowDiv.innerHTML = selectHTML + removeBtnHTML;
    listContainer.appendChild(rowDiv);
    window.updateStoreStockCount();
};

window.updateStoreStockCount = () => {
    const countText = document.getElementById('storeStockCountText');
    const selects = document.querySelectorAll('.store-stock-select');
    const selectedPlatforms = Array.from(selects).map(s => s.value).filter(val => val !== '');

    if (selectedPlatforms.length === 0) {
        countText.innerText = '0 disp.'; countText.style.color = 'var(--mac-text-secondary)'; return;
    }

    const stock = currentUserData.inventory || [];
    const type = document.getElementById('storeType') ? document.getElementById('storeType').value : 'Servicio';

    if (type === 'Combo') {
        const counts = selectedPlatforms.map(plat => stock.filter(i => i.status === 'libre' && i.platform === plat).length);
        const minStock = Math.min(...counts);
        countText.innerText = `${minStock} Combos disp.`; countText.style.color = minStock > 0 ? 'var(--mac-green)' : 'var(--mac-red)';
    } else {
        const count = stock.filter(i => i.status === 'libre' && i.platform === selectedPlatforms[0]).length;
        countText.innerText = `${count} disp.`; countText.style.color = count > 0 ? 'var(--mac-green)' : 'var(--mac-red)';
    }
};
/* --- GESTIÓN DE CATEGORÍAS DE LA TIENDA --- */
window.syncStoreCategories = () => {
    let cats = currentUserData.storeCategories || [];
    const select = document.getElementById('storeCategorySelect');
    if (select) {
        select.innerHTML = '<option value="">Sin Categoría</option>';
        cats.forEach(c => select.innerHTML += `<option value="${c}">${c}</option>`);
    }
    window.renderStoreCategoryChips();
};

window.renderStoreCategoryChips = () => {
    const container = document.getElementById('storeCategoryChips');
    if (!container) return;
    container.innerHTML = '';
    const cats = currentUserData.storeCategories || [];

    cats.forEach((c, index) => {
        const chip = document.createElement('div');
        chip.style.cssText = "background: rgba(94, 92, 230, 0.1); border: 1px solid var(--mac-blue); color: var(--mac-blue); font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 20px; display: flex; align-items: center; gap: 8px;";
        chip.innerHTML = `<span>${c}</span> <i class='bx bx-x' style='cursor:pointer; color:var(--mac-red); font-size:16px;' onclick="window.removeStoreCategory(${index})"></i>`;
        container.appendChild(chip);
    });
};

window.addStoreCategory = async () => {
    const input = document.getElementById('newStoreCategoryInput');
    const name = input.value.trim();
    if (!name) return window.showNotification("Escribe una categoría");

    let cats = currentUserData.storeCategories || [];
    if (cats.includes(name)) return window.showNotification("La categoría ya existe");

    cats.push(name);
    currentUserData.storeCategories = cats;
    input.value = '';

    await updateDoc(doc(db, "users", currentUser.uid), { storeCategories: cats });
    window.syncStoreCategories();
};

window.removeStoreCategory = async (index) => {
    let cats = currentUserData.storeCategories || [];
    cats.splice(index, 1);
    currentUserData.storeCategories = cats;
    await updateDoc(doc(db, "users", currentUser.uid), { storeCategories: cats });
    window.syncStoreCategories();
};
window.addStoreItem = async () => {
    const type = document.getElementById('storeType') ? document.getElementById('storeType').value : 'Servicio';
    const plat = document.getElementById('storePlatform').value.trim();

    // Leemos el nuevo builder visual
    const storeTabs = window.extractBuilderData('builder-crear');

    if (!plat || storeTabs.length === 0) return window.showNotification("Completa la plataforma y al menos una Pestaña con precio");

    const p1P = storeTabs[0].options[0].price; // Precio base visual

    const cat = document.getElementById('storeCategorySelect').value;
    const desc = document.getElementById('storeDesc') ? document.getElementById('storeDesc').value.trim() : '';
    const autoStock = document.getElementById('storeAutoStock').checked;
    const requiresInvite = document.getElementById('storeRequiresInvite') ? document.getElementById('storeRequiresInvite').checked : false;
    const badgeOption = document.getElementById('storeBadgeOption').value;

    const selects = document.querySelectorAll('.store-stock-select');
    const stockPlatforms = Array.from(selects).map(s => s.value).filter(val => val !== '');

    if (autoStock && stockPlatforms.length === 0 && badgeOption !== 'a_pedido') {
        return window.showNotification("⚠️ Selecciona una plataforma del inventario para conectar el stock.");
    }

    const btn = document.querySelector('#storeModal .btn-primary');
    btn.innerText = "⏳ Subiendo..."; btn.disabled = true;

    try {
        const fileInput = document.getElementById('storeImg');
        const file = fileInput ? fileInput.files[0] : null;
        let imgUrl = "";

        if (file) {
            const storageRef = ref(storage, `store_images/${currentUser.uid}_${Date.now()}_${file.name}`);
            const snapshot = await uploadBytes(storageRef, file);
            imgUrl = await getDownloadURL(snapshot.ref);
        }
        const autoDeliver = document.getElementById('storeAutoDeliver') ? document.getElementById('storeAutoDeliver').checked : false;
        let catalog = currentUserData.storeCatalog || [];
        catalog.push({
            id: 'item_' + Date.now(), platform: plat, price: p1P,
            storeTabs: storeTabs, pricingOptions: storeTabs[0].options, // Guardado Dual (Soporta Legacy)
            category: cat, desc: desc, imgUrl: imgUrl, type: type,
            autoStock: autoStock, stockPlatforms: stockPlatforms, requiresInvite: requiresInvite, badgeOption: badgeOption, status: 'disponible',
            autoDeliver: autoDeliver
        });

        await updateDoc(doc(db, "users", currentUser.uid), { storeCatalog: catalog });
        currentUserData.storeCatalog = catalog;

        // Limpiar
        document.getElementById('storePlatform').value = '';
        if (document.getElementById('storeDesc')) document.getElementById('storeDesc').value = '';
        if (fileInput) fileInput.value = '';
        document.getElementById('builder-crear').innerHTML = ''; // Resetea el builder
        window.addTabToBuilder('builder-crear', '1 Mes', [{ label: 'Perfil', price: '' }]); // Tab Default

        document.getElementById('storeAutoStock').checked = false;
        if (document.getElementById('storeRequiresInvite')) document.getElementById('storeRequiresInvite').checked = false;

        document.querySelectorAll('.store-toggle-card').forEach(label => {
            label.style.border = '1px solid var(--mac-border)'; label.style.background = 'var(--mac-surface)';
            const icon = label.querySelector('.store-toggle-icon');
            if (icon) { icon.className = 'bx bx-circle store-toggle-icon'; icon.style.color = 'var(--mac-text-secondary)'; }
        });

        document.getElementById('storeBadgeOption').value = '';
        window.toggleStoreStockFields();
        window.renderStoreItems();
        window.showNotification("✅ Producto añadido al catálogo");
    } catch (e) { window.showNotification("Error: " + e.message); }
    finally { btn.innerHTML = "<i class='bx bx-plus-circle' style='font-size: 22px;'></i> Añadir al Catálogo"; btn.disabled = false; }
};
window.renderStoreItems = () => {
    const list = document.getElementById('storeItemsList');
    list.innerHTML = '';
    const catalog = currentUserData.storeCatalog || [];

    if (catalog.length === 0) {
        list.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); font-size:12px;">Tu catálogo está vacío.</p>';
        return;
    }

    catalog.forEach((item, index) => {
        let isAgotado = item.status === 'agotado';

        const statusBadge = isAgotado ? `<span style="background:var(--mac-red); color:white; font-size:10px; padding:2px 6px; border-radius:10px; font-weight:bold;">AGOTADO</span>` : `<span style="background:var(--mac-green); color:white; font-size:10px; padding:2px 6px; border-radius:10px; font-weight:bold;">DISPONIBLE</span>`;
        const typeBadge = item.type === 'Combo' ? `<span style="background:var(--mac-orange); color:white; font-size:10px; padding:2px 6px; border-radius:10px; font-weight:bold; margin-right:5px;"><i class='bx bx-gift'></i> COMBO</span>` : '';

        const titleSafe = item.platform.replace(/'/g, "\\'").replace(/"/g, '&quot;');
        const descSafe = item.desc ? item.desc.replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/\n/g, '\\n').replace(/\r/g, '') : 'Sin detalles adicionales.';

        // 🔥 FIX: Un solo div con el diseño correcto
        const div = document.createElement('div');
        div.style.cssText = `display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; background:var(--mac-surface); padding:15px; border-radius:12px; border:1px solid var(--mac-border); opacity: ${isAgotado ? '0.7' : '1'}; gap: 15px;`;

        div.innerHTML = `
            <div style="flex:1; min-width:200px; overflow:hidden;">
                ${typeBadge}
                <strong style="color:var(--mac-text-main); font-size:15px; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${item.platform}</strong>
                <span style="color:var(--mac-text-secondary); font-size:12px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; white-space:pre-wrap; margin:4px 0;">${item.desc || ''}</span>
                <span style="color:var(--mac-green); font-size:14px; font-weight:bold; display:block; margin-top:2px;">${globalCurrency}${window.formatStorePrice(item.price)}</span>
                <div style="margin-top: 8px;">${statusBadge}</div>
            </div>
            <div style="display:flex; flex-direction:row; gap:8px; flex-shrink: 0; flex-wrap:wrap; justify-content:flex-end;">
                <button class="action-btn" style="border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 12px; padding: 8px 12px; border-radius:8px; background:var(--mac-bg); font-weight: bold;" onclick="window.toggleStoreItemStatus(${index})">🔄 Cambiar Estado</button>
                <button class="action-btn" style="border: 1px solid var(--mac-blue); color: var(--mac-blue); font-size: 12px; padding: 8px 12px; border-radius:8px; background:rgba(0, 122, 255, 0.05); font-weight: bold;" onclick="window.editStoreItem(${index})"><i class='bx bx-edit'></i> Editar</button>
                <button class="action-btn btn-del" style="padding: 8px 12px; font-size: 12px; border-radius:8px; font-weight: bold;" onclick="window.deleteStoreItem(${index})"><i class='bx bx-trash'></i> Borrar</button>
            </div>
        `;
        list.appendChild(div);
    });
};

window.editStoreItem = (index) => {
    const item = currentUserData.storeCatalog[index];
    document.getElementById('editProdIndex').value = index;
    document.getElementById('editProdName').value = item.platform;

    // Cargar categorías disponibles
    const catSelect = document.getElementById('editProdCat');
    catSelect.innerHTML = '<option value="">Sin Categoría</option>';
    const userCats = currentUserData.storeCategories || [];
    userCats.forEach(c => {
        catSelect.innerHTML += `<option value="${c}" ${item.category === c ? 'selected' : ''}>${c}</option>`;
    });

    document.getElementById('editProdInvite').checked = item.requiresInvite || false;

    const autoDeliverEl = document.getElementById('editProdAutoDeliver');
    if (autoDeliverEl) autoDeliverEl.checked = item.autoDeliver || false;

    const autoStockEl = document.getElementById('editProdAutoStock');
    if (autoStockEl) {
        autoStockEl.checked = item.autoStock || false;
        if (item.autoStock) {
            document.getElementById('editStoreStockConfig').style.display = 'flex';
            document.getElementById('editStoreStockPlatformsList').innerHTML = '';
            if (item.stockPlatforms && item.stockPlatforms.length > 0) {
                item.stockPlatforms.forEach(p => window.addEditStoreStockSelectRow(p));
            } else {
                window.toggleEditStoreStockFields();
            }
        } else {
            document.getElementById('editStoreStockConfig').style.display = 'none';
            document.getElementById('editStoreStockPlatformsList').innerHTML = '';
        }
    }
    document.getElementById('editProdDesc').value = item.desc || '';
    const editBadgeEl = document.getElementById('editProdBadge');
    if (editBadgeEl) editBadgeEl.value = item.badgeOption || '';
    document.getElementById('editProdImg').value = '';

    // Llenar el Builder de Pestañas
    const builder = document.getElementById('builder-editar');
    builder.innerHTML = '';

    let tabsData = item.storeTabs || [];
    if (tabsData.length === 0) {
        const opts = item.pricingOptions && item.pricingOptions.length > 0 ? item.pricingOptions : [{ label: 'Opciones', price: item.price }];
        tabsData = [{ name: 'General', options: opts }];
    }

    tabsData.forEach(tab => {
        window.addTabToBuilder('builder-editar', tab.name, tab.options);
    });

    document.getElementById('editProductModal').style.display = 'flex';
};

window.saveEditedProduct = async () => {
    const index = document.getElementById('editProdIndex').value;
    let catalog = currentUserData.storeCatalog;

    const plat = document.getElementById('editProdName').value.trim();
    const cat = document.getElementById('editProdCat').value;
    const invite = document.getElementById('editProdInvite').checked;

    const autoDeliverEl = document.getElementById('editProdAutoDeliver');
    const autoDeliver = autoDeliverEl ? autoDeliverEl.checked : false;

    const autoStockEl = document.getElementById('editProdAutoStock');
    const autoStock = autoStockEl ? autoStockEl.checked : false;

    let stockPlatforms = [];
    const editBadgeEl = document.getElementById('editProdBadge');
    const editBadgeVal = editBadgeEl ? editBadgeEl.value : (catalog[index].badgeOption || '');
    if (autoStock) {
        const selects = document.querySelectorAll('.edit-store-stock-select');
        stockPlatforms = Array.from(selects).map(s => s.value).filter(val => val !== '');
        if (stockPlatforms.length === 0 && editBadgeVal !== 'a_pedido') {
            return window.showNotification("⚠️ Selecciona una plataforma del inventario para conectar el stock.");
        }
    }

    const desc = document.getElementById('editProdDesc').value.trim();
    const fileInput = document.getElementById('editProdImg');

    const storeTabs = window.extractBuilderData('builder-editar');
    if (!plat || storeTabs.length === 0) return window.showNotification("⚠️ Faltan datos o precios.");

    const btn = document.querySelector('#editProductModal .btn-primary');
    const origTxt = btn.innerHTML;
    btn.innerHTML = "Guardando... ⏳"; btn.disabled = true;

    try {
        let newImgUrl = catalog[index].imgUrl || "";
        if (fileInput && fileInput.files.length > 0) {
            const storageRef = ref(storage, `store_images/${currentUser.uid}_${Date.now()}_${fileInput.files[0].name}`);
            const snapshot = await uploadBytes(storageRef, fileInput.files[0]);
            newImgUrl = await getDownloadURL(snapshot.ref);
        }

        catalog[index].platform = plat;
        catalog[index].category = cat;
        catalog[index].requiresInvite = invite;
        if (autoDeliverEl) catalog[index].autoDeliver = autoDeliver;
        if (autoStockEl) {
            catalog[index].autoStock = autoStock;
            catalog[index].stockPlatforms = stockPlatforms;
        }
        catalog[index].desc = desc;
        catalog[index].badgeOption = editBadgeVal;
        catalog[index].storeTabs = storeTabs;
        catalog[index].price = storeTabs[0].options[0].price; // Base referencial
        catalog[index].pricingOptions = storeTabs[0].options; // Dual save
        catalog[index].imgUrl = newImgUrl;

        await updateDoc(doc(db, "users", currentUser.uid), { storeCatalog: catalog });
        currentUserData.storeCatalog = catalog;
        window.publicCatalogCache = catalog;

        window.renderStoreItems();
        if (document.getElementById('publicStoreView')?.style.display === 'block') {
            window.renderPublicCatalog();
        }
        document.getElementById('editProductModal').style.display = 'none';
        window.showNotification("✅ Producto editado y actualizado");
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        btn.innerHTML = origTxt; btn.disabled = false;
    }
};
window.toggleStoreItemStatus = async (index) => {
    let catalog = currentUserData.storeCatalog || [];
    catalog[index].status = catalog[index].status === 'agotado' ? 'disponible' : 'agotado';
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { storeCatalog: catalog });
        currentUserData.storeCatalog = catalog;
        window.renderStoreItems();
    } catch (e) { window.showNotification("Error al cambiar estado"); }
};

window.deleteStoreItem = async (index) => {
    let catalog = currentUserData.storeCatalog || [];
    catalog.splice(index, 1);
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { storeCatalog: catalog });
        currentUserData.storeCatalog = catalog;
        window.renderStoreItems();
    } catch (e) { window.showNotification("Error al borrar"); }
};

window.copyStoreLink = () => {
    const link = document.getElementById('storeLinkInput').value;
    navigator.clipboard.writeText(link).then(() => window.showNotification("¡Link copiado! Pégalo en tu Instagram/WhatsApp."));
};

window.openProductDesc = (title, desc) => {
    document.getElementById('descModalTitle').innerText = title;
    document.getElementById('descModalText').innerText = desc;
    document.getElementById('productDescModal').style.display = 'flex';
};

/* =========================================================
   MOTOR DE CARRITO, BUSCADOR SPOTLIGHT Y COMPARTIR
========================================================= */
window.storeCart = [];
window.currentStoreFilter = 'Todos';

// COMPARTIR NATIVO (WEB SHARE API)
window.shareProduct = async (itemId) => {
    const data = window.publicStoreDataCache;
    const catalog = window.publicCatalogCache || [];
    const item = catalog.find(i => i.id === itemId);
    if (!item) return;

    const storeUrl = window.getStoreUrl(data, data?.uid);
    const priceStr = window.formatStorePrice(item.price);
    const text = `🔥 ¡Mira esta oferta de *${item.platform}* a solo *${priceStr}* en la tienda oficial de ${data.name}!`;

    if (navigator.share) {
        try {
            await navigator.share({ title: data.name, text: text, url: storeUrl });
        } catch (err) { console.log("Compartir cancelado o no soportado"); }
    } else {
        window.copyToClipboard(text + " " + storeUrl, "Link de Oferta");
    }
};
window.addToCartConDuracion = (itemId) => {
    const catalog = window.publicCatalogCache || [];
    const originalItem = catalog.find(i => i.id === itemId);
    if (!originalItem) return;

    // Leemos cuántos meses seleccionó el cliente
    const selectElement = document.getElementById('duracion_' + itemId);
    const meses = parseInt(selectElement.value) || 1;

    // Clonamos el producto para no alterar el catálogo original
    const cartItem = { ...originalItem };

    cartItem.basePlatform = originalItem.platform;
    cartItem.saleType = cartItem.type === 'Completa' ? 'Completa' : 'Perfil';
    cartItem.months = meses;

    // Multiplicamos el precio y actualizamos el nombre
    cartItem.price = originalItem.price * meses;
    if (meses > 1) {
        cartItem.platform = `${originalItem.platform} (${meses} Meses)`;
    }

    // Agregamos al carrito e invocamos la animación
    window.storeCart.push(cartItem);
    document.getElementById('cartBadge').innerText = window.storeCart.length;
    document.getElementById('floatingCartBtn').style.display = 'flex';

    document.getElementById('cartPanelOverlay').classList.add('active');
    document.getElementById('cartPanel').classList.add('active');
    window.renderCartItems();
};
// CARRITO DE COMPRAS
window.addToCart = (itemId) => {
    const item = window.publicCatalogCache.find(i => i.id === itemId);
    if (!item) return;

    const cartItem = { ...item };
    cartItem.basePlatform = item.platform;
    cartItem.saleType = cartItem.type === 'Completa' ? 'Completa' : 'Perfil';
    cartItem.months = 1;

    window.storeCart.push(cartItem);
    document.getElementById('cartBadge').innerText = window.storeCart.length;
    document.getElementById('floatingCartBtn').style.display = 'flex';

    // Abre el panel automáticamente como UX Premium
    document.getElementById('cartPanelOverlay').classList.add('active');
    document.getElementById('cartPanel').classList.add('active');
    window.renderCartItems();
};

window.toggleCartPanel = () => {
    document.getElementById('cartPanelOverlay').classList.toggle('active');
    document.getElementById('cartPanel').classList.toggle('active');
    if (document.getElementById('cartPanel').classList.contains('active')) window.renderCartItems();
};

window.renderCartItems = () => {
    const container = document.getElementById('cartItemsContainer');
    const totalEl = document.getElementById('cartTotalPrice');
    const data = window.publicStoreDataCache;

    container.innerHTML = '';
    let total = 0;

    if (window.storeCart.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--mac-text-secondary); margin-top: 50px;"><i class="bx bx-shopping-bag" style="font-size: 64px; opacity: 0.3; margin-bottom: 15px;"></i><p style="font-weight: bold; font-size: 16px;">Tu carrito está vacío</p></div>';
        totalEl.innerText = `${data.currency || 'S/'}0.00`;
        document.getElementById('floatingCartBtn').style.display = 'none';
        return;
    }

    window.storeCart.forEach((item, index) => {
        total += item.price;
        const imgHTML = item.imgUrl ? `<img src="${item.imgUrl}">` : `<div style="width:65px; height:65px; border-radius:12px; background:var(--mac-gray); display:flex; align-items:center; justify-content:center; border: 1px solid var(--mac-border);"><i class="bx bx-play-circle" style="color:var(--mac-text-secondary); font-size:24px;"></i></div>`;

        container.innerHTML += `
            <div class="cart-item">
                ${imgHTML}
                <div class="cart-item-info">
                    <div class="cart-item-title">${item.platform}</div>
                    <div class="cart-item-price">${window.formatStorePrice(item.price)}</div>
                </div>
                <button class="cart-item-remove" onclick="window.removeFromCart(${index})" title="Quitar"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });
    totalEl.innerText = `${data.currency || 'S/'}${total.toFixed(2)}`;
};

window.removeFromCart = (index) => {
    window.storeCart.splice(index, 1);
    document.getElementById('cartBadge').innerText = window.storeCart.length;
    window.renderCartItems();
};

/* --- CHECKOUT UNIFICADO: PASARELAS CONDICIONALES Y MOTOR OCR ANTI-FRAUDE --- */
window.currentCheckoutOcrResult = null;
window.currentCheckoutOcrRunning = false;
window.currentCheckoutOcrPromise = null;

window.escapeOcrHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

window.resetCheckoutOcrState = () => {
    window.currentCheckoutOcrResult = null;
    window.currentCheckoutOcrRunning = false;
    window.currentCheckoutOcrPromise = null;
    const ocrBox = document.getElementById('checkoutOcrStatus');
    if (ocrBox) {
        ocrBox.style.display = 'none';
        ocrBox.innerHTML = '';
    }
    const btnSubmit = document.getElementById('btnSubmitCheckout');
    if (btnSubmit) btnSubmit.disabled = false;
};

window.getGatewayAvailability = (data) => {
    const plan = (data?.plan_actual || 'demo').toLowerCase();
    const isPro = (plan === 'pro' || plan === 'vip' || plan === 'elite');
    const mpEnabled = isPro && Boolean(data?.mpAccessToken && String(data.mpAccessToken).trim() !== '');
    const binanceEnabled = isPro && Boolean(
        data?.binancePayId && String(data.binancePayId).trim() !== '' &&
        data?.binanceApiKey && String(data.binanceApiKey).trim() !== '' &&
        data?.binanceSecretKey && String(data.binanceSecretKey).trim() !== ''
    );
    return { isPro, mpEnabled, binanceEnabled };
};

window.renderCheckoutPaymentMethods = (data, containerId = 'checkoutPaymentMethods') => {
    const pmContainer = document.getElementById(containerId);
    if (!pmContainer) return;

    const btnSubmit = document.getElementById('btnSubmitCheckout');
    const { mpEnabled, binanceEnabled } = window.getGatewayAvailability(data);
    const hasAutoMethods = mpEnabled || binanceEnabled;

    const rawMethods = Array.isArray(data?.paymentMethods) ? data.paymentMethods : [];
    const manualOptions = [];
    rawMethods.forEach((m, idx) => {
        if (m && (m.bank || m.number)) {
            manualOptions.push({ idx, bank: m.bank || 'Método manual' });
        }
    });
    const hasManualMethods = manualOptions.length > 0;

    if (!hasAutoMethods && !hasManualMethods) {
        pmContainer.innerHTML = `<div style="background: rgba(255, 59, 48, 0.1); border: 1px solid rgba(255, 59, 48, 0.35); color: var(--mac-red, #ff3b30); padding: 12px; border-radius: 10px; font-size: 12.5px; text-align: center; font-weight: 600;">⚠️ El vendedor aún no ha configurado métodos de pago disponibles.</div>`;
        if (btnSubmit) btnSubmit.disabled = true;
        return;
    }

    let autoHtml = '';
    if (hasAutoMethods) {
        autoHtml = `
            <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: ${hasManualMethods ? '14px' : '8px'};">
                ${mpEnabled ? `<button type="button" class="btn-primary" style="background: #009EE3; border: none; padding: 14px; font-weight: 800; font-size: 14px;" onclick="window.iniciarPagoAutomatico('mercadopago')">Pagar con Mercado Pago</button>` : ''}
                ${binanceEnabled ? `<button type="button" class="btn-primary" style="background: #FCD535; color: #1E2329; border: none; padding: 14px; font-weight: 800; font-size: 14px;" onclick="window.iniciarPagoAutomatico('binance')">Pagar con Binance</button>` : ''}
            </div>
        `;
        if (hasManualMethods) {
            autoHtml += `<p style="text-align: center; color: var(--mac-text-secondary); font-size: 12px; margin-bottom: 15px; font-weight: bold;">--- O PAGO MANUAL ---</p>`;
        }
    }

    let manualHtml = '';
    if (hasManualMethods) {
        manualHtml = `<select id="pmSelectDropdown" style="width: 100%; padding: 12px; border-radius: 8px; background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 14px; font-weight: bold; outline: none; margin-bottom: 10px;" onchange="window.showPaymentDetails(this.value)">`;
        manualHtml += `<option value="">-- Elige un pago manual (Yape, Transf) --</option>`;
        manualOptions.forEach(opt => {
            manualHtml += `<option value="${opt.idx}">🏦 ${window.escapeOcrHtml(opt.bank)}</option>`;
        });
        manualHtml += `</select><div id="pmDetailsContainer" style="display:none; background: var(--mac-bg); padding: 15px; border-radius: 10px; border: 1px dashed var(--mac-border);"></div>`;
    } else {
        manualHtml = `<p style="font-size: 12px; color: var(--mac-text-secondary); text-align: center; margin-top: 4px;">El vendedor solo tiene pasarelas automáticas habilitadas en este momento.</p>`;
    }

    pmContainer.innerHTML = autoHtml + manualHtml;
    if (btnSubmit) btnSubmit.disabled = false;
    bindCheckoutReceiptOcrListener();
};

window.runCheckoutReceiptOcr = async (file) => {
    const ocrBox = document.getElementById('checkoutOcrStatus');
    const btnSubmit = document.getElementById('btnSubmitCheckout');
    const dataTienda = window.publicStoreDataCache || portalStoreData;

    window.currentCheckoutOcrResult = null;

    if (!file) {
        window.resetCheckoutOcrState();
        if (btnSubmit) {
            const { mpEnabled, binanceEnabled } = window.getGatewayAvailability(dataTienda);
            const hasManual = Array.isArray(dataTienda?.paymentMethods) && dataTienda.paymentMethods.some(m => m && (m.bank || m.number));
            btnSubmit.disabled = !(mpEnabled || binanceEnabled || hasManual);
        }
        return;
    }

    const manualMethods = Array.isArray(dataTienda?.paymentMethods)
        ? dataTienda.paymentMethods.filter(m => m && (m.bank || m.number))
        : [];
    if (manualMethods.length === 0) {
        window.resetCheckoutOcrState();
        return;
    }

    if (ocrBox) {
        ocrBox.style.display = 'block';
        ocrBox.style.background = 'rgba(0, 122, 255, 0.08)';
        ocrBox.style.border = '1px solid rgba(0, 122, 255, 0.35)';
        ocrBox.style.color = 'var(--mac-blue, #007AFF)';
        ocrBox.innerHTML = `<div id="checkoutOcrProgressText" style="font-weight: 700;">⏳ Analizando comprobante... 0%</div>`;
    }

    if (btnSubmit) btnSubmit.disabled = true;
    window.currentCheckoutOcrRunning = true;

    const runPromise = (async () => {
        try {
            const metodoIdx = document.getElementById('pmSelectDropdown')?.value ?? '';
            const metodoSeleccionado = (metodoIdx !== '' && dataTienda?.paymentMethods?.[metodoIdx])
                ? dataTienda.paymentMethods[metodoIdx]
                : null;

            const resultado = await analizarComprobantePago(
                file,
                {
                    montoEsperado: currentCheckoutItem?.price,
                    metodoSeleccionadoIdx: metodoIdx,
                    metodoSeleccionado
                },
                dataTienda,
                {
                    db,
                    onProgress: (pct) => {
                        const pctEl = document.getElementById('checkoutOcrProgressText');
                        if (pctEl) pctEl.textContent = `⏳ Analizando comprobante... ${pct}%`;
                    }
                }
            );

            // Verificar que el archivo no haya cambiado durante el análisis
            const currentFile = document.getElementById('checkoutReceipt')?.files?.[0] || null;
            if (currentFile && currentFile !== file) return;

            window.currentCheckoutOcrResult = resultado;

            if (resultado.semaforo === 'VERDE') {
                if (ocrBox) {
                    const montoStr = (resultado.montoLeido !== null && resultado.montoLeido !== undefined)
                        ? `${window.escapeOcrHtml(dataTienda?.currency || 'S/')}${Number(resultado.montoLeido).toFixed(2)}`
                        : '-';
                    const destinoStr = window.escapeOcrHtml(resultado.destino || '-');
                    const opStr = window.escapeOcrHtml(resultado.nroOperacion || '-');
                    ocrBox.style.background = 'rgba(52, 199, 89, 0.12)';
                    ocrBox.style.border = '1px solid rgba(52, 199, 89, 0.45)';
                    ocrBox.style.color = 'var(--mac-text-main)';
                    ocrBox.innerHTML = `
                        <div style="font-weight: 800; color: var(--mac-green, #34C759); margin-bottom: 3px;">✅ Comprobante verificado</div>
                        <div style="font-size: 11.5px; color: var(--mac-text-secondary);">Monto: <b>${montoStr}</b> · Destino: <b>${destinoStr}</b> · N° Op.: <b>${opStr}</b></div>
                    `;
                }
                if (btnSubmit) btnSubmit.disabled = false;
            } else if (resultado.semaforo === 'ROJO') {
                if (ocrBox) {
                    const itemsRojo = (Array.isArray(resultado.erroresDetallados) && resultado.erroresDetallados.length > 0)
                        ? resultado.erroresDetallados
                        : [resultado.mensajeUsuario || 'Comprobante rechazado.'];
                    const listRojoHtml = itemsRojo
                        .map(err => `<li style="display: flex; align-items: flex-start; gap: 6px; font-size: 11.5px; line-height: 1.4;"><span style="flex-shrink: 0;">❌</span><span>${window.escapeOcrHtml(err)}</span></li>`)
                        .join('');
                    ocrBox.style.background = 'rgba(255, 59, 48, 0.12)';
                    ocrBox.style.border = '1px solid rgba(255, 59, 48, 0.45)';
                    ocrBox.style.color = 'var(--mac-text-main)';
                    ocrBox.innerHTML = `
                        <div style="font-weight: 800; color: var(--mac-red, #FF3B30); margin-bottom: 4px;">🚫 Comprobante no válido</div>
                        <ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px;">${listRojoHtml}</ul>
                    `;
                }
                if (btnSubmit) btnSubmit.disabled = true;
            } else {
                if (ocrBox) {
                    const itemsAmarillo = (Array.isArray(resultado.erroresDetallados) && resultado.erroresDetallados.length > 0)
                        ? resultado.erroresDetallados
                        : [resultado.mensajeUsuario || 'No se pudieron validar todos los datos.'];
                    const listAmarilloHtml = itemsAmarillo
                        .map(err => `<li style="display: flex; align-items: flex-start; gap: 6px; font-size: 11.5px; line-height: 1.4;"><span style="flex-shrink: 0;">⚠️</span><span>${window.escapeOcrHtml(err)}</span></li>`)
                        .join('');
                    ocrBox.style.background = 'rgba(255, 149, 0, 0.12)';
                    ocrBox.style.border = '1px solid rgba(255, 149, 0, 0.45)';
                    ocrBox.style.color = 'var(--mac-text-main)';
                    ocrBox.innerHTML = `
                        <div style="font-weight: 800; color: var(--mac-orange, #FF9500); margin-bottom: 4px;">⚠️ Revisión manual requerida</div>
                        <ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px;">${listAmarilloHtml}</ul>
                        <div style="margin-top: 6px; font-size: 11px; color: var(--mac-text-secondary); font-style: italic;">Puedes corregir tu captura o enviarla así para revisión manual del vendedor.</div>
                    `;
                }
                if (btnSubmit) btnSubmit.disabled = false;
            }
        } catch (ocrErr) {
            console.warn("OCR fallback a revisión manual:", ocrErr);
            window.currentCheckoutOcrResult = {
                semaforo: 'AMARILLO',
                ocrEstado: 'revision_manual',
                mensajeUsuario: 'No pudimos completar la lectura automática. Tu comprobante pasará a revisión manual del vendedor.',
                ocrData: {
                    ocrEstado: 'revision_manual',
                    semaforo: 'AMARILLO',
                    nroOperacion: '',
                    montoLeido: null,
                    montoEsperado: currentCheckoutItem?.price ?? null,
                    destino: '',
                    celularCoincide: false,
                    nombreCoincide: false,
                    fechaHoraTexto: '',
                    fechaHoraValida: false,
                    motivoAlerta: 'Fallo técnico OCR (revisión manual)',
                    faltantes: ['lectura automática'],
                    analizadoEn: Date.now()
                }
            };
            if (ocrBox) {
                ocrBox.style.background = 'rgba(255, 149, 0, 0.12)';
                ocrBox.style.border = '1px solid rgba(255, 149, 0, 0.45)';
                ocrBox.style.color = 'var(--mac-text-main)';
                ocrBox.innerHTML = `
                    <div style="font-weight: 800; color: var(--mac-orange, #FF9500); margin-bottom: 3px;">⚠️ Revisión manual del vendedor</div>
                    <div style="font-size: 11.5px;">No se pudo analizar automáticamente la imagen. Puedes enviarla para revisión manual del vendedor.</div>
                `;
            }
            if (btnSubmit) btnSubmit.disabled = false;
        } finally {
            window.currentCheckoutOcrRunning = false;
            if (window.currentCheckoutOcrPromise === runPromise) {
                window.currentCheckoutOcrPromise = null;
            }
        }
    })();

    window.currentCheckoutOcrPromise = runPromise;
    return runPromise;
};

function bindCheckoutReceiptOcrListener() {
    const receiptInput = document.getElementById('checkoutReceipt');
    if (!receiptInput || receiptInput.dataset.ocrBound === '1') return;
    receiptInput.dataset.ocrBound = '1';
    receiptInput.addEventListener('change', (e) => {
        const file = e.target?.files?.[0] || null;
        window.runCheckoutReceiptOcr(file);
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindCheckoutReceiptOcrListener);
    } else {
        bindCheckoutReceiptOcrListener();
    }
}

window.openCheckoutFromCart = () => {
    if (window.storeCart.length === 0) return window.showNotification("Tu carrito está vacío.");

    window.toggleCartPanel(); // Cerramos el panel lateral

    const data = window.publicStoreDataCache;
    let totalPrice = 0;
    let platforms = [];
    let requiresInvite = false;
    let isCombo = false;

    window.storeCart.forEach(item => {
        totalPrice += item.price;
        platforms.push(item.platform);
        if (item.requiresInvite) requiresInvite = true;
        if (item.type === 'Combo') isCombo = true;
    });

    const joinedPlatforms = platforms.join(' + ');
    const finalType = window.storeCart.length > 1 || isCombo ? 'Paquete' : 'Servicio';

    let autoDeliver = true;
    window.storeCart.forEach(item => {
        if (!item.autoDeliver) autoDeliver = false;
    });
    currentCheckoutItem = {
        platform: joinedPlatforms,
        price: totalPrice,
        requiresInvite: requiresInvite,
        type: finalType,
        autoDeliver: autoDeliver
    };

    document.getElementById('checkoutItemName').innerText = window.storeCart.length > 1 ? `Paquete (${window.storeCart.length} servicios)` : joinedPlatforms;
    document.getElementById('cartTotalPrice').innerText = window.formatStorePrice(window.currentCartFinalTotal || totalPrice);

    const emailContainer = document.getElementById('checkoutEmailContainer');
    if (emailContainer) {
        emailContainer.style.display = requiresInvite ? 'flex' : 'none';
        document.getElementById('checkoutClientEmail').value = '';
    }

    const renewalBox = document.getElementById('checkoutRenewalSelectorContainer');
    if (renewalBox) {
        renewalBox.style.display = 'none';
        renewalBox.innerHTML = '';
    }

    window.resetCheckoutOcrState();
    window.renderCheckoutPaymentMethods(data, 'checkoutPaymentMethods');

    document.getElementById('checkoutPhone').value = '';
    document.getElementById('checkoutClientName').value = '';
    document.getElementById('checkoutReceipt').value = '';
    document.getElementById('checkoutModal').style.display = 'flex';
};
/* =========================================================
   SISTEMA DE FILTROS, BUSCADOR Y RENDERIZADO (TIENDITA)
========================================================= */
window.currentStoreTypeFilter = 'Todos';
window.currentStoreCatFilter = 'Todas';

window.searchPublicStore = () => {
    window.renderPublicCatalog();
};

window.filterStoreType = (type, event) => {
    window.currentStoreTypeFilter = type;
    document.querySelectorAll('#publicStoreFilters .spotify-type-btn').forEach(btn => {
        const btnText = (btn.textContent || '').trim();
        const matches = (type === 'Todos' && btnText === 'Todos') ||
            (type === 'Combo' && btnText === 'Combos') ||
            (type === 'Servicio' && btnText === 'Servicios');
        btn.classList.toggle('active', Boolean(event ? btn === event.currentTarget : matches));
    });
    window.renderPublicCatalog();
};

window.filterStoreCategory = (cat, event) => {
    window.currentStoreCatFilter = cat;
    document.querySelectorAll('#publicStoreCategoryFilters .spotify-chip-btn').forEach(btn => {
        const chipVal = btn.dataset.catChip || (btn.textContent === 'Todo el Catálogo' ? 'Todas' : btn.textContent);
        btn.classList.toggle('active', chipVal === cat);
    });
    if (event && event.currentTarget) event.currentTarget.classList.add('active');
    window.renderPublicCatalog();
};
// EL DETECTOR DEL CLIENTE PÚBLICO (MÓDULO DE TIENDITA OPTIMIZADO)
const checkPublicStore = async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const storeId = urlParams.get('tienda') || urlParams.get('store');

    if (storeId) {
        if (typeof window.stopPublicCodeAutoPolling === 'function') {
            window.stopPublicCodeAutoPolling();
        }
        const pubCodesViewEl = document.getElementById('publicCodesView');
        if (pubCodesViewEl) {
            pubCodesViewEl.style.display = 'none';
        }

        document.getElementById('authView').style.display = 'none';
        document.getElementById('appView').style.display = 'none';
        document.getElementById('adminView').style.display = 'none';

        const storeView = document.getElementById('publicStoreView');
        storeView.style.display = 'block';

        try {
            const data = await window.resolveUserByAliasOrUid(storeId);

            if (!data) {
                document.getElementById('publicStoreName').innerText = "Tienda no encontrada";
                return;
            }

            const plan = String(data.plan_actual || 'demo').toLowerCase();
            if (!['basico', 'pro', 'vip', 'elite'].includes(plan) || data.active === false) {
                document.getElementById('publicStoreName').innerText = "Tienda inactiva";
                document.getElementById('publicStoreCatalog').innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary);">Este distribuidor no tiene su catálogo habilitado en este momento.</p>';
                return;
            }

            document.getElementById('publicStoreName').innerText = data.name || "Distribuidor A.G.C.";
            // 🪄 NUEVO: Mostramos el check verificado y el Footer SOLO cuando la tienda cargó con éxito
            const verifiedBadge = document.getElementById('publicStoreVerified');
            if (verifiedBadge) verifiedBadge.style.display = 'inline-flex';

            const storeFooter = document.getElementById('publicStoreFooter');
            if (storeFooter) storeFooter.style.display = 'flex';

            const logoEl = document.getElementById('publicStoreLogo');
            if (data.logoUrl) {
                logoEl.src = data.logoUrl;
                logoEl.style.display = 'block';
            }

            const bannerEl = document.getElementById('publicStoreBanner');
            const headerProfileEl = document.getElementById('publicStoreHeaderProfile');

            if (data.bannerUrl) {
                bannerEl.style.backgroundImage = `url(${data.bannerUrl})`;
                bannerEl.style.display = 'block';
                if (headerProfileEl) headerProfileEl.classList.add('profile-overlap');
            } else {
                bannerEl.style.display = 'none';
                if (headerProfileEl) headerProfileEl.classList.remove('profile-overlap');
            }

            // Guardamos la información en memoria caché global para agilizar los filtros instantáneos
            window.publicCatalogCache = data.storeCatalog || [];
            window.publicStoreDataCache = data;
            const currencyBtn = document.getElementById('storeCurrencyToggleBtn');
            if (currencyBtn) {
                if (data.binanceExchangeRate && parseFloat(data.binanceExchangeRate) > 0) {
                    currencyBtn.style.display = 'block';
                    currencyBtn.innerHTML = `<i class='bx bx-transfer-alt'></i> Mostrar en USDT`;
                    window.storeDisplayCurrency = 'local'; // Reset por seguridad
                } else {
                    currencyBtn.style.display = 'none';
                }
            }
            // Activamos Filtros y Buscador estilo Spotify
            const filtersWrapper = document.getElementById('storeAppFiltersWrapper');
            if (window.publicCatalogCache.length > 0) {
                if (filtersWrapper) filtersWrapper.style.display = 'flex';
            }

            const supportBtn = document.getElementById('publicStoreSupportBtn');
            if (supportBtn) {
                const numLimpio = data.phone.replace(/[^\d+]/g, '');
                supportBtn.href = `https://wa.me/${numLimpio}?text=${encodeURIComponent('¡Hola! Estoy visitando tu catálogo virtual y me gustaría hacerte una consulta.')}`;
                supportBtn.style.display = 'inline-flex';
            }
            // Activamos el botón de Referencias si el usuario subió alguna
            const refBtn = document.getElementById('publicStoreReferencesBtn');
            if (refBtn) {
                if (data.storeReferences && data.storeReferences.length > 0) {
                    refBtn.style.display = 'inline-flex';
                } else {
                    refBtn.style.display = 'none'; // Se oculta si no hay referencias
                }
            }
            // 🔥 Cuando el catálogo carga con éxito, movemos todo hacia arriba sin forzar paddingTop fijo
            const storeViewEl = document.getElementById('publicStoreView');
            if (storeViewEl) {
                storeViewEl.style.justifyContent = 'flex-start';
                storeViewEl.style.paddingTop = '';
            }
            // --- CONTADOR DE VISITAS ÚNICAS (MÁX. 1 VISITA POR DÍA POR VISITANTE, EXCLUYENDO AL DUEÑO) ---
            const viewerUid = localStorage.getItem('agc_owner_uid');
            const isOwnerViewing = Boolean((viewerUid && viewerUid === data.uid) || (currentUser && currentUser.uid === data.uid));
            if (!isOwnerViewing) {
                const nowLocal = new Date();
                const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
                const keyPrefix = `agc_store_visit_${data.uid}_`;
                const dailyVisitKey = `${keyPrefix}${todayStr}`;

                let alreadyCountedToday = false;
                try {
                    alreadyCountedToday = Boolean(localStorage.getItem(dailyVisitKey));
                    if (!alreadyCountedToday) {
                        // Limpiar llaves de días anteriores de esta misma tienda
                        Object.keys(localStorage).forEach(k => {
                            if (k.startsWith(keyPrefix) && k !== dailyVisitKey) {
                                localStorage.removeItem(k);
                            }
                        });
                        localStorage.setItem(dailyVisitKey, '1');
                    }
                } catch (_) {
                    alreadyCountedToday = Boolean(sessionStorage.getItem(dailyVisitKey));
                    if (!alreadyCountedToday) sessionStorage.setItem(dailyVisitKey, '1');
                }

                if (!alreadyCountedToday) {
                    const currentViews = Number(data.storeViews) || 0;
                    const updatedViews = currentViews + 1;
                    data.storeViews = updatedViews;
                    try {
                        await updateDoc(doc(db, "users", data.uid), { storeViews: increment(1) });
                    } catch (errInc) {
                        try {
                            await updateDoc(doc(db, "users", data.uid), { storeViews: updatedViews });
                        } catch (errFallback) {
                            console.warn("No se pudo persistir incremento de visitas:", errFallback);
                        }
                    }
                }
            }

            // --- NUEVO: RENDERIZAR ESTADÍSTICAS PÚBLICAS ESTILO TELEGRAM ---
            const statsContainer = document.getElementById('publicStoreCornerStats');
            if (statsContainer) {
                const vistas = data.storeViews || 0;
                const compradores = data.storeSalesCount || 0;
                statsContainer.innerHTML = `
                    <div class="store-stats-pill" style="background: var(--mac-surface); backdrop-filter: var(--glass-blur); -webkit-backdrop-filter: var(--glass-blur); color: var(--mac-text-main); font-size: 12px; height: 36px; padding: 0 16px; border-radius: 20px; display: inline-flex; align-items: center; gap: 14px; font-weight: 600; border: 1px solid var(--mac-border); box-shadow: var(--glass-shadow); box-sizing: border-box;">
                        <span style="display:flex; align-items:center; gap:5px; white-space:nowrap;"><i class='bx bx-show' style="color: var(--mac-blue); font-size: 14px;"></i> <span style="font-variant-numeric: tabular-nums;">${vistas}</span> Visitas</span>
                        <span style="display:flex; align-items:center; gap:5px; white-space:nowrap;"><i class='bx bx-shopping-bag' style="color: var(--mac-green); font-size: 14px;"></i> <span style="font-variant-numeric: tabular-nums;">${compradores}</span> Compradores</span>
                    </div>
                `;
            }
            // --- NUEVO: OBTENER RESEÑAS APROBADAS PARA LA TIENDA ---
            try {
                // Fetch using only vendedorId to avoid requiring a composite index, then filter locally
                const qRev = query(collection(db, "reviews"), where("vendedorId", "==", data.uid));
                const snapRev = await getDocs(qRev);
                window.publicReviewsCache = snapRev.docs.map(d => d.data()).filter(r => r.status === 'aprobada');
            } catch (errRev) {
                console.error("Error cargando reseñas:", errRev);
                window.publicReviewsCache = [];
            }
            // Primer renderizado general automático
            window.renderPublicCatalog('Todos');

            // Sensei Arcade Companion retirado en Tienda Pública
            const compStore = document.getElementById('arcadeCompanion');
            if (compStore) {
                compStore.classList.remove('active', 'show', 'in-public-view', 'assistant-right', 'assistant-left');
            }

        } catch (e) {
            console.error("Error cargando la tienda pública:", e);
        }
    }
};

let currentCheckoutItem = null;

window.openCheckoutModal = (itemId) => {
    const data = window.publicStoreDataCache;
    const catalog = window.publicCatalogCache || [];
    currentCheckoutItem = catalog.find(i => i.id === itemId);

    if (!currentCheckoutItem) return;

    document.getElementById('checkoutItemName').innerText = currentCheckoutItem.platform;
    document.getElementById('checkoutItemPrice').innerText = `${data.currency || 'S/'}${currentCheckoutItem.price.toFixed(2)}`;

    // Si requiere invitación, pedimos correo
    const emailContainer = document.getElementById('checkoutEmailContainer');
    if (emailContainer) {
        emailContainer.style.display = currentCheckoutItem.requiresInvite ? 'flex' : 'none';
        document.getElementById('checkoutClientEmail').value = '';
    }

    const renewalBox = document.getElementById('checkoutRenewalSelectorContainer');
    if (renewalBox) {
        renewalBox.style.display = 'none';
        renewalBox.innerHTML = '';
    }

    window.resetCheckoutOcrState();
    window.renderCheckoutPaymentMethods(data, 'checkoutPaymentMethods');

    document.getElementById('checkoutPhone').value = '';
    document.getElementById('checkoutReceipt').value = '';
    document.getElementById('checkoutModal').style.display = 'flex';
};

// 🔥 NUEVA FUNCIÓN: Muestra los datos según lo que elija en la lista
window.showPaymentDetails = (idx) => {
    const container = document.getElementById('pmDetailsContainer');
    const receiptInput = document.getElementById('checkoutReceipt');

    if (!container) return;
    if (idx === "") {
        container.style.display = 'none'; // Si no elige nada, oculta los datos
        if (receiptInput?.files?.length > 0 && !window.currentCheckoutOcrRunning) {
            window.runCheckoutReceiptOcr(receiptInput.files[0]);
        }
        return;
    }

    // 🔥 FIX: Leer datos tanto de la Tiendita como del Portal
    const data = window.publicStoreDataCache || portalStoreData;
    const m = data?.paymentMethods?.[idx];
    if (!m) return;

    let qrBtn = '';
    if (m.qrUrl) {
        // 🔥 BOTÓN DE DESCARGA en lugar de mostrar la imagen
        qrBtn = `<button class="btn-secondary" style="width: 100%; margin-top: 15px; font-size: 13px; font-weight: bold; background: rgba(0, 122, 255, 0.1); border: 1px solid var(--mac-blue); color: var(--mac-blue);" onclick="window.descargarQR('${m.qrUrl}', '${m.bank}')"><i class='bx bx-download'></i> Descargar QR de Pago</button>`;
    }

    container.innerHTML = `
        <p style="margin: 0 0 8px 0; font-size: 13px; color: var(--mac-text-secondary);">Titular: <strong style="color: var(--mac-text-main);">${m.holder}</strong></p>
        <div style="display: flex; justify-content: space-between; align-items: center; background: var(--mac-gray); padding: 8px 12px; border-radius: 8px; border: 1px dashed var(--mac-border);">
            <span style="font-size: 16px; font-weight: 900; color: var(--mac-blue); letter-spacing: 1px;">${m.number}</span>
            <button class="action-btn" style="background: transparent; border: 1px solid var(--mac-border); color: var(--mac-text-main); padding: 6px 10px; border-radius: 6px; font-size: 12px; font-weight: bold;" onclick="window.copyToClipboard('${m.number}', 'Número de ${m.bank}')"><i class='bx bx-copy'></i> Copiar</button>
        </div>
        ${qrBtn}
    `;
    container.style.display = 'block';

    // Si el cliente ya había subido su captura, re-evaluamos prioridad con el método seleccionado
    if (receiptInput?.files?.length > 0 && !window.currentCheckoutOcrRunning) {
        window.runCheckoutReceiptOcr(receiptInput.files[0]);
    }
};

// 🔥 NUEVA FUNCIÓN: Descarga el QR forzosamente a la galería del cliente
window.descargarQR = async (url, banco) => {
    try {
        window.showNotification("⏳ Descargando QR...");
        const response = await fetch(url);
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `QR_${banco}_Pago.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
        window.showNotification("✅ QR Guardado en tu dispositivo");
    } catch (e) {
        // Plan B: Si el navegador bloquea descargas silenciosas (algunos Iphones), se lo abre en pestaña nueva
        window.open(url, '_blank');
    }
};
function calculatePortalRenewalPricing(selectedEntries, allEntries) {
    const byDoc = new Map();
    (selectedEntries || []).forEach(entry => {
        if (!byDoc.has(entry.clientId)) byDoc.set(entry.clientId, []);
        byDoc.get(entry.clientId).push(entry);
    });

    let total = 0;
    let usedComboPrice = false;

    for (const [cId, selList] of byDoc.entries()) {
        const docEntries = (allEntries || []).filter(e => e.clientId === cId);
        const docTotalPrice = Number(selList[0]?.docTotalPrice || 0);
        const isFullDocCombo = docEntries.length >= 2 && selList.length === docEntries.length && docTotalPrice > 0;

        if (isFullDocCombo) {
            total += docTotalPrice;
            usedComboPrice = true;
        } else {
            selList.forEach(e => {
                total += Number(e.platPrice || 0);
            });
        }
    }

    return {
        total: Number(total.toFixed(2)),
        usedComboPrice
    };
}

function escapeRenewalHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

window.onRenewalSelectionChange = (triggerOcr = true) => {
    const ctx = window._portalRenewalContext;
    if (!ctx || !Array.isArray(ctx.renewableEntries) || !currentCheckoutItem?.isRenewal) return;

    const checkedKeys = new Set(
        Array.from(document.querySelectorAll('#checkoutRenewalSelectorContainer .renewal-plat-chk:checked'))
            .map(el => el.getAttribute('data-renew-key'))
    );

    document.querySelectorAll('#checkoutRenewalSelectorContainer .checkout-renewal-item').forEach(row => {
        const key = row.getAttribute('data-renew-key');
        row.classList.toggle('is-selected', checkedKeys.has(key));
    });

    const selectedEntries = ctx.renewableEntries.filter(e => checkedKeys.has(e.key));
    const pricing = calculatePortalRenewalPricing(selectedEntries, ctx.allEntries);

    const platformsToRenew = selectedEntries.map(e => ({
        clientId: e.clientId,
        platform: e.platName,
        price: Number(e.platPrice || 0),
        currentDate: e.expDateStr || ''
    }));

    const joinedNames = selectedEntries.length > 0
        ? selectedEntries.map(e => e.platName).join(' + ')
        : 'Sin selección';

    currentCheckoutItem.platformsToRenew = platformsToRenew;
    currentCheckoutItem.platform = joinedNames;
    currentCheckoutItem.price = pricing.total;
    if (selectedEntries[0]?.clientId) {
        currentCheckoutItem.clientId = selectedEntries[0].clientId;
    }

    const nameEl = document.getElementById('checkoutItemName');
    const priceEl = document.getElementById('checkoutItemPrice');
    if (nameEl) {
        nameEl.innerText = selectedEntries.length > 1
            ? `Renovación (${selectedEntries.length} servicios): ${joinedNames}`
            : `Renovación: ${joinedNames}`;
    }
    if (priceEl) {
        priceEl.innerText = window.formatStorePrice(pricing.total);
    }

    const hintEl = document.getElementById('checkoutRenewalHintText');
    if (hintEl) {
        if (selectedEntries.length === 0) {
            hintEl.textContent = '⚠️ Selecciona al menos una plataforma para continuar con la renovación.';
        } else if (pricing.usedComboPrice) {
            hintEl.textContent = 'Se aplicó el precio de tu paquete/combo al seleccionar todas tus plataformas juntas.';
        } else if (selectedEntries.length < ctx.renewableEntries.length) {
            hintEl.textContent = 'Monto calculado según precio individual o proporcional de las plataformas elegidas.';
        } else {
            hintEl.textContent = 'Suma de las plataformas seleccionadas para renovar.';
        }
    }

    const btnSubmit = document.getElementById('btnSubmitCheckout');
    if (btnSubmit && window.currentCheckoutOcrResult?.semaforo !== 'ROJO') {
        btnSubmit.disabled = selectedEntries.length === 0;
    }

    const receiptInput = document.getElementById('checkoutReceipt');
    if (triggerOcr && receiptInput?.files?.length > 0 && !window.currentCheckoutOcrRunning && selectedEntries.length > 0) {
        window.runCheckoutReceiptOcr(receiptInput.files[0]);
    }
};

window.openRenewFromPortal = (clientId, platform, price) => {
    const data = portalStoreData;
    const numericPrice = parseFloat(price);
    const ctx = window._portalRenewalContext;
    const renewable = (ctx && Array.isArray(ctx.renewableEntries)) ? ctx.renewableEntries : [];
    const matchedSingle = renewable.find(e => e.clientId === clientId && e.platName === platform);

    currentCheckoutItem = {
        isRenewal: true,
        clientId: clientId,
        platform: platform,
        price: Number.isFinite(numericPrice) ? numericPrice : 0,
        platformsToRenew: [{
            clientId: clientId,
            platform: platform,
            price: Number.isFinite(numericPrice) ? numericPrice : 0,
            currentDate: matchedSingle?.expDateStr || ''
        }],
        requiresInvite: false,
        autoDeliver: true // Siempre true para renovaciones
    };

    const emailContainer = document.getElementById('checkoutEmailContainer');
    if (emailContainer) emailContainer.style.display = 'none';

    const renewalBox = document.getElementById('checkoutRenewalSelectorContainer');
    if (renewalBox) {
        if (renewable.length >= 2) {
            const listHtml = renewable.map(e => {
                const statusClass = e.diffDays < 0 ? 'is-expired' : 'is-warning';
                const statusLabel = e.diffDays < 0
                    ? `Vencida (${e.expFormatted})`
                    : (e.diffDays === 0 ? `Vence hoy (${e.expFormatted})` : `Vence en ${e.diffDays}d (${e.expFormatted})`);
                return `
                    <label class="checkout-renewal-item is-selected" data-renew-key="${escapeRenewalHtml(e.key)}">
                        <span class="checkout-renewal-left">
                            <input type="checkbox" class="renewal-plat-chk" data-renew-key="${escapeRenewalHtml(e.key)}" checked onchange="window.onRenewalSelectionChange(true)">
                            <span class="checkout-renewal-meta">
                                <span class="checkout-renewal-plat">${escapeRenewalHtml(e.platName)}</span>
                                <span class="checkout-renewal-status ${statusClass}">${escapeRenewalHtml(statusLabel)}</span>
                            </span>
                        </span>
                        <span class="checkout-renewal-price">${window.formatStorePrice(e.platPrice)}</span>
                    </label>
                `;
            }).join('');

            renewalBox.innerHTML = `
                <div class="checkout-renewal-title">
                    <span><i class='bx bx-list-check'></i> Plataformas a renovar (${renewable.length}):</span>
                </div>
                <div class="checkout-renewal-list">${listHtml}</div>
                <div id="checkoutRenewalHintText" class="checkout-renewal-hint"></div>
            `;
            renewalBox.style.display = 'flex';
            window.onRenewalSelectionChange(false);
        } else {
            renewalBox.style.display = 'none';
            renewalBox.innerHTML = '';
            document.getElementById('checkoutItemName').innerText = `Renovación: ${platform}`;
            document.getElementById('checkoutItemPrice').innerText = window.formatStorePrice(currentCheckoutItem.price);
        }
    } else {
        document.getElementById('checkoutItemName').innerText = `Renovación: ${platform}`;
        document.getElementById('checkoutItemPrice').innerText = window.formatStorePrice(currentCheckoutItem.price);
    }

    window.resetCheckoutOcrState();
    window.renderCheckoutPaymentMethods(data, 'checkoutPaymentMethods');

    document.getElementById('checkoutPhone').value = '';
    document.getElementById('checkoutClientName').value = '';
    document.getElementById('checkoutReceipt').value = '';
    document.getElementById('checkoutModal').style.display = 'flex';
};

/* =========================================================
   HELPERS: RESOLUCIÓN DE REGLAS DE INVENTARIO (storeStockRules)
========================================================= */
function normStockStr(val) {
    return String(val || '').trim().toLowerCase();
}

function normalizeSaleTypeValue(val) {
    const s = normStockStr(val);
    if (s.includes('completa')) return 'Completa';
    return 'Perfil';
}

function parseMonthsFromText(...parts) {
    for (const part of parts) {
        const match = String(part || '').match(/(\d+)\s*mes/i);
        if (match) return parseInt(match[1], 10) || 1;
    }
    return 1;
}

function parseStoreStockRuleKey(key) {
    const parts = String(key || '').split('_');
    if (parts.length < 3) return null;
    const months = parseInt(parts[parts.length - 1], 10) || 1;
    const saleType = normalizeSaleTypeValue(parts[parts.length - 2]);
    const basePlatform = parts.slice(0, parts.length - 2).join('_');
    return { basePlatform, saleType, months };
}

function getActiveStoreStockRules(preferSeller = false) {
    if (preferSeller && window.currentUserData?.storeStockRules) {
        return window.currentUserData.storeStockRules;
    }
    return (window.currentUserData && window.currentUserData.storeStockRules)
        || (window.publicStoreDataCache && window.publicStoreDataCache.storeStockRules)
        || (typeof portalStoreData !== 'undefined' && portalStoreData && portalStoreData.storeStockRules)
        || {};
}

function findMatchingStockRule(rules, { productId, tabName, variantName, basePlatform, saleType, months }) {
    const entries = Object.entries(rules || {});
    const itemTab = normStockStr(tabName || 'General') || 'general';
    const itemVar = normStockStr(variantName || '');

    if (productId) {
        // 1. Coincidencia exacta por productId + tabName + variantName
        for (const [key, rule] of entries) {
            if (!rule || rule.productId !== productId) continue;
            const ruleTab = normStockStr(rule.tabName || 'General') || 'general';
            const ruleVar = normStockStr(rule.variantName || '');
            if (ruleTab === itemTab && ruleVar === itemVar) {
                const parsed = parseStoreStockRuleKey(key);
                if (parsed) return { ruleKey: key, rule, ...parsed, matchedByRule: true };
            }
        }
        // 2. Fallback compatible con reglas antiguas sin tabName/variantName específico
        for (const [key, rule] of entries) {
            if (!rule || rule.productId !== productId) continue;
            const ruleTab = normStockStr(rule.tabName || '');
            const ruleVar = normStockStr(rule.variantName || '');
            const tabMatch = (!ruleTab || ruleTab === 'general') ? true : (ruleTab === itemTab);
            const varMatch = (!ruleVar) ? true : (ruleVar === itemVar);
            if (tabMatch && varMatch) {
                const parsed = parseStoreStockRuleKey(key);
                if (parsed) return { ruleKey: key, rule, ...parsed, matchedByRule: true };
            }
        }
    }

    // 3. Fallback buscando clave directa por plataforma + tipo + meses
    if (basePlatform) {
        const expectedKey = `${normStockStr(basePlatform)}_${normStockStr(normalizeSaleTypeValue(saleType))}_${parseInt(months, 10) || 1}`;
        for (const [key, rule] of entries) {
            if (normStockStr(key) === expectedKey) {
                const parsed = parseStoreStockRuleKey(key);
                if (parsed) return { ruleKey: key, rule, ...parsed, matchedByRule: true };
            }
        }
    }

    return null;
}

function resolveOrderItemDetail(item, rules) {
    if (!item) return null;
    const productId = item.productId || item.id || null;
    const sOpt = (productId && window.storeSelectedOptions?.[productId]) || {};
    const tabName = item.tabName || sOpt.tabName || 'General';
    const variantName = item.variantName || sOpt.variantName || sOpt.label || item.label || '';
    const displayPlatform = item.platform || item.basePlatform || '';

    const fallbackSaleType = normalizeSaleTypeValue(
        item.saleType || item.type || `${variantName} ${sOpt.label || ''} ${displayPlatform}`
    );
    const fallbackMonths = parseInt(item.months, 10)
        || parseMonthsFromText(tabName, variantName, sOpt.label, displayPlatform);
    const fallbackBasePlatform = (item.basePlatform || displayPlatform || '').trim();

    const ruleMatch = findMatchingStockRule(rules, {
        productId,
        tabName,
        variantName,
        basePlatform: fallbackBasePlatform,
        saleType: fallbackSaleType,
        months: fallbackMonths
    });

    const bp = ruleMatch ? ruleMatch.basePlatform : fallbackBasePlatform;
    const st = ruleMatch ? ruleMatch.saleType : fallbackSaleType;
    const mo = ruleMatch ? ruleMatch.months : fallbackMonths;

    return {
        productId,
        platform: displayPlatform || bp,
        basePlatform: bp || displayPlatform,
        tabName,
        variantName,
        saleType: st,
        months: mo,
        price: Number.isFinite(Number(item.price)) ? Number(item.price) : 0
    };
}

function buildOrderStockPayload(checkoutItem, cartItems, rules) {
    const isRenewal = Boolean(checkoutItem?.isRenewal);
    const rawItems = (!isRenewal && Array.isArray(cartItems) && cartItems.length > 0)
        ? cartItems
        : (checkoutItem ? [checkoutItem] : []);

    const itemsDetalle = rawItems
        .map(item => resolveOrderItemDetail(item, rules))
        .filter(Boolean);

    const first = itemsDetalle[0];
    return {
        basePlatform: first ? first.basePlatform : (checkoutItem?.basePlatform || checkoutItem?.platform || ''),
        saleType: first ? first.saleType : normalizeSaleTypeValue(checkoutItem?.saleType),
        months: first ? first.months : (parseInt(checkoutItem?.months, 10) || 1),
        itemsDetalle
    };
}

function formatDispatchRuleBadge(detail) {
    const plat = detail.basePlatform || detail.platform || 'Plataforma';
    const st = detail.saleType || 'Perfil';
    const mo = parseInt(detail.months, 10) || 1;
    const optInfo = [detail.tabName && detail.tabName !== 'General' ? detail.tabName : '', detail.variantName]
        .filter(Boolean)
        .join(' · ');
    return optInfo ? `${plat} · ${st} · ${mo} Mes(es) (${optInfo})` : `${plat} · ${st} · ${mo} Mes(es)`;
}

function findMatchingInventoryAccounts(detail, freeInventory) {
    const targetPlatNorm = normStockStr(detail.basePlatform || detail.platform);
    const targetPlatCleanNorm = normStockStr(String(detail.basePlatform || detail.platform || '').replace(/\s*\([^)]*\)\s*$/, ''));
    const targetTypeNorm = normStockStr(normalizeSaleTypeValue(detail.saleType));
    const targetMonths = parseInt(detail.months, 10) || 1;

    return (freeInventory || []).filter(acc => {
        const accPlatNorm = normStockStr(acc.platform);
        const accTypeNorm = normStockStr(normalizeSaleTypeValue(acc.type));
        const accMonths = parseInt(acc.months, 10) || 1;
        const platMatch = accPlatNorm === targetPlatNorm || (targetPlatCleanNorm && accPlatNorm === targetPlatCleanNorm);
        return platMatch && accTypeNorm === targetTypeNorm && accMonths === targetMonths;
    });
}

window.iniciarPagoAutomatico = async (metodo) => {
    const name = document.getElementById('checkoutClientName').value.trim();
    const phone = document.getElementById('checkoutPhone').value.trim();

    if (!name) return window.showNotification("⚠️ Por favor, ingresa tu nombre.");
    if (!phone || !phone.startsWith('+')) return window.showNotification("⚠️ Ingresa tu WhatsApp incluyendo el código de país (Ej: +51...)");

    if (currentCheckoutItem?.isRenewal) {
        const renewalVisible = document.getElementById('checkoutRenewalSelectorContainer')?.style.display !== 'none';
        if (renewalVisible && (!Array.isArray(currentCheckoutItem.platformsToRenew) || currentCheckoutItem.platformsToRenew.length === 0)) {
            return window.showNotification("⚠️ Selecciona al menos una plataforma para renovar.");
        }
    }

    let clienteCorreo = '';
    if (currentCheckoutItem.requiresInvite) {
        clienteCorreo = document.getElementById('checkoutClientEmail').value.trim();
        if (!clienteCorreo) return window.showNotification("⚠️ Debes ingresar tu correo para recibir la invitación.");
    }

    const dataTiendaCheck = window.publicStoreDataCache || portalStoreData;
    const { mpEnabled, binanceEnabled } = window.getGatewayAvailability(dataTiendaCheck);
    if (metodo === 'mercadopago' && !mpEnabled) {
        return window.showNotification("⚠️ Este vendedor no tiene habilitado Mercado Pago en este momento.");
    }
    if (metodo === 'binance' && !binanceEnabled) {
        return window.showNotification("⚠️ Este vendedor no tiene habilitado Binance Pay en este momento.");
    }
    if (metodo !== 'mercadopago' && metodo !== 'binance') {
        return window.showNotification("⚠️ Pasarela de pago no reconocida.");
    }

    // Modal de Carga
    Swal.fire({
        title: 'Generando Pago...',
        html: 'Por favor espera, te estamos redirigiendo a la pasarela segura.',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading() }
    });

    try {
        const dataTienda = window.publicStoreDataCache || portalStoreData;
        const vendedorId = dataTienda.uid;
        const pedidoId = `ped_${Date.now()}`;

        // -- REVERSE LOOKUP Y DETALLE POR ÍTEM --
        const rules = getActiveStoreStockRules(false);
        const stockPayload = buildOrderStockPayload(currentCheckoutItem, window.storeCart, rules);
        // -- FIN REVERSE LOOKUP --

        // 1. Guardar el pedido en Firebase (esperando_pago)
        await setDoc(doc(db, "pedidos", pedidoId), {
            vendedorId: vendedorId,
            clienteId: currentCheckoutItem.isRenewal ? currentCheckoutItem.clientId : null,
            clienteNombre: name,
            clienteNumero: phone,
            tipo: currentCheckoutItem.isRenewal ? 'renovacion' : (currentCheckoutItem.type || 'Servicio'),
            plataforma: currentCheckoutItem.platform,
            platformsToRenew: currentCheckoutItem.isRenewal
                ? (Array.isArray(currentCheckoutItem.platformsToRenew) && currentCheckoutItem.platformsToRenew.length > 0
                    ? currentCheckoutItem.platformsToRenew
                    : [{ clientId: currentCheckoutItem.clientId, platform: currentCheckoutItem.platform, price: Number(currentCheckoutItem.price || 0) }])
                : null,
            basePlatform: stockPayload.basePlatform,
            saleType: stockPayload.saleType,
            months: stockPayload.months,
            itemsDetalle: stockPayload.itemsDetalle,
            precio: currentCheckoutItem.price,
            comprobanteUrl: 'PAGO_AUTOMATICO', // Indicador de que no hay captura
            metodoPago: metodo,
            requiereInvitacion: currentCheckoutItem.requiresInvite || false,
            clienteCorreo: clienteCorreo,
            entregaAutomatica: currentCheckoutItem.autoDeliver || false, // Enviar instrucción al Bot
            estado: 'esperando_pago', // El Webhook de la VPS lo cambiará a 'aprobado'
            fecha: new Date().toISOString()

        });

        // 2. Hacer fetch a tu VPS en DigitalOcean
        if (metodo === 'binance') {
            Swal.close();

            const dataTienda = window.publicStoreDataCache || portalStoreData;
            // Cálculo Dinámico USDT
            const rate = parseFloat(dataTienda.binanceExchangeRate) || 1;
            const priceUSDT = (currentCheckoutItem.price / rate).toFixed(2);

            const payId = dataTienda.binancePayId || 'No configurado';
            const alias = dataTienda.binanceAlias || '';

            const qrHtml = dataTienda.binanceQrUrl ?
                `<div style="flex: 1; min-width: 200px; display: flex; justify-content: center;">
                    <img src="${dataTienda.binanceQrUrl}" alt="QR Binance" style="width: 100%; max-width: 220px; height: 220px; object-fit: contain; border-radius: 12px; border: 1px solid #444; box-shadow: 0 4px 10px rgba(0,0,0,0.3); margin: 0 auto;">
                </div>` : '';

            const { value: transactionId } = await Swal.fire({
                title: 'Pagar con Binance',
                width: '650px', // Ensancha el modal en PC
                html: `
                    <div style="text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                        <p style="margin-bottom: 15px; font-size: 15px; color: var(--mac-text-main);">
                            Envía exactamente <b style="color: #FCD535; font-size: 18px;">${priceUSDT} USDT</b>
                        </p>
                        
                        <div style="display: flex; flex-wrap: wrap; gap: 20px; justify-content: center; align-items: center; width: 100%; margin-bottom: 15px;">
                            
                            ${qrHtml}

                            <div style="flex: 1.5; min-width: 260px; display: flex; flex-direction: column; align-items: center; width: 100%;">
                                <div style="background: rgba(255, 255, 255, 0.05); padding: 15px; border-radius: 12px; border: 1px solid #555; margin-bottom: 15px; width: 100%; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; position: relative; overflow: hidden;">
                                    <div style="position: absolute; top: 0; left: 0; width: 100%; height: 4px; background: #FCD535;"></div>
                                    <p style="margin: 0 0 8px 0; font-size: 12px; color: var(--mac-text-secondary);">Binance Pay ID (Copia este número):</p>
                                    
                                    <div style="display: flex; align-items: center; justify-content: center; gap: 8px; background: #000; padding: 10px; border-radius: 8px; border: 1px dashed #FCD535; width: 100%; box-sizing: border-box;">
                                        <span style="font-size: clamp(16px, 5vw, 22px); font-weight: 900; color: #fff; letter-spacing: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${payId}</span>
                                        <button class="action-btn" style="background: #FCD535; border: none; color: #000; padding: 6px 12px; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer; flex-shrink: 0;" onclick="window.copyToClipboard('${payId}', 'Binance Pay ID')">Copiar</button>
                                    </div>
                                    ${alias ? `<p style="margin: 10px 0 0 0; font-size: 12px; color: #FCD535; font-weight: bold;">Verifica el Alias: ${alias}</p>` : ''}
                                </div>

                                <p style="font-size: 12px; color: var(--mac-text-secondary); margin-bottom: 8px;">
                                    Pega aquí el <b>Order ID (Número de Orden)</b>:
                                </p>
                            </div>
                        </div>
                    </div>
                `,
                input: 'text',
                inputPlaceholder: 'Ej: 1234567890123456',
                inputAttributes: {
                    style: 'text-align: center; font-size: 15px; font-weight: bold; letter-spacing: 1px; width: 100%; max-width: 320px; margin: 0 auto; display: block;'
                },
                showCancelButton: true,
                confirmButtonText: 'Verificar Pago',
                cancelButtonText: 'Cancelar'
            });

            if (!transactionId) return;

            // Mostrar modal de verificación
            Swal.fire({
                title: 'Verificando pago...',
                html: 'Estamos buscando tu transacción en Binance. Esto tomará unos segundos...',
                allowOutsideClick: false,
                didOpen: () => { Swal.showLoading() }
            });

            const response = await fetch('https://bot.panelagc.com/api/verificar-pago-binance', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    vendedorId: vendedorId,
                    pedidoId: pedidoId,
                    transactionId: transactionId.trim(),
                    precio: parseFloat(priceUSDT)
                })
            });

            const dataResp = await response.json();

            if (dataResp.status === 'ok') {
                window.storeCart = [];
                document.getElementById('cartBadge').innerText = '0';
                document.getElementById('floatingCartBtn').style.display = 'none';
                document.getElementById('checkoutModal').style.display = 'none';

                Swal.fire({
                    title: '¡Pago Confirmado!',
                    text: 'Tu pago fue verificado correctamente. Tu servicio llegará a tu WhatsApp en unos instantes.',
                    icon: 'success',
                    confirmButtonText: 'Excelente'
                });
            } else {
                Swal.fire('Error al Verificar', dataResp.error || 'No se encontró tu pago. Revisa el ID e intenta nuevamente.', 'error');
            }

        } else {
            // LÓGICA DE MERCADO PAGO (Automática con Redirección)
            const response = await fetch('https://bot.panelagc.com/api/crear-pago-mp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    vendedorId: vendedorId,
                    pedidoId: pedidoId,
                    titulo: currentCheckoutItem.platform,
                    precio: currentCheckoutItem.price
                })
            });

            const dataResp = await response.json();

            if (dataResp.status === 'ok') {
                window.storeCart = [];
                document.getElementById('cartBadge').innerText = '0';
                document.getElementById('floatingCartBtn').style.display = 'none';
                document.getElementById('checkoutModal').style.display = 'none';

                // Redirigir a Mercado Pago
                window.location.href = dataResp.init_point;
            } else {
                Swal.fire('Error', dataResp.error || 'El vendedor no tiene configurado este método de pago.', 'error');
            }
        }

    } catch (error) {
        console.error(error);
        Swal.fire('Error', 'Hubo un problema de red al contactar al servidor.', 'error');
    }
};

function extractProfileNumbersList(rawProfile) {
    if (rawProfile === undefined || rawProfile === null) return [];
    if (Array.isArray(rawProfile)) {
        const out = [];
        rawProfile.forEach(v => {
            extractProfileNumbersList(v).forEach(tok => {
                if (!out.includes(tok)) out.push(tok);
            });
        });
        return out;
    }
    const str = String(rawProfile).trim();
    if (!str) return [];
    const nums = str.match(/\d+/g);
    if (nums && nums.length > 0) {
        return [...new Set(nums.map(n => String(parseInt(n, 10))))];
    }
    return [str.toLowerCase()];
}

function accountsSharePlatformForInventory(platA, platB) {
    const baseA = getBasePlatformName(platA);
    const baseB = getBasePlatformName(platB);
    if (!baseA || !baseB) return false;
    if (baseA.toLowerCase() === baseB.toLowerCase()) return true;
    if (typeof window.platformsMatchForBinding === 'function') {
        return window.platformsMatchForBinding(baseA, baseB);
    }
    const cleanA = baseA.replace(/\(.*?\)/g, '').trim().toLowerCase();
    const cleanB = baseB.replace(/\(.*?\)/g, '').trim().toLowerCase();
    if (!cleanA || !cleanB) return false;
    return cleanA === cleanB || cleanA.includes(cleanB) || cleanB.includes(cleanA);
}

function normalizeEmailForInventorySync(rawEmail) {
    if (typeof window.normalizeEmailForMatch === 'function') {
        return window.normalizeEmailForMatch(rawEmail);
    }
    return String(rawEmail || '').trim().toLowerCase();
}

function filterOutOccupiedMatrixSlotsFromStock(stockList, { platform = '', email = '', occupiedSlotsOrAll = 'all', masterId = null, inventoryId = null } = {}) {
    const list = Array.isArray(stockList) ? [...stockList] : [];
    const targetEmailNorm = normalizeEmailForInventorySync(email);
    const removeAllForAccount = occupiedSlotsOrAll === 'all' || occupiedSlotsOrAll === true;
    const occupiedTokens = removeAllForAccount ? [] : extractProfileNumbersList(occupiedSlotsOrAll);

    return list.filter(item => {
        if (!item) return false;
        if (inventoryId && item.id === inventoryId) return false;

        const itemEmailNorm = normalizeEmailForInventorySync(item.email);
        const sameMasterId = Boolean(masterId && item.masterAccountId && item.masterAccountId === masterId);
        const sameEmailAndPlat = Boolean(
            targetEmailNorm
            && itemEmailNorm
            && itemEmailNorm === targetEmailNorm
            && (!platform || accountsSharePlatformForInventory(item.platform, platform))
        );

        if (!sameMasterId && !sameEmailAndPlat) return true;

        if (removeAllForAccount) return false;

        const isItemCompleta = item.type === 'Completa' || item.saleType === 'Cuenta Completa';
        if (isItemCompleta) return false;

        if (occupiedTokens.length === 0) return true;
        const itemTokens = extractProfileNumbersList(item.profile);
        if (itemTokens.some(tok => occupiedTokens.includes(tok))) {
            return false;
        }
        return true;
    });
}

window.removeOccupiedMatrixProfilesFromInventory = async (platform, email, occupiedSlotsOrAll = 'all', options = {}) => {
    const prevStock = Array.isArray(currentUserData?.inventory) ? [...currentUserData.inventory] : [];
    if (prevStock.length === 0) return 0;

    const targetEmailNorm = normalizeEmailForInventorySync(email);
    const removeAllForAccount = occupiedSlotsOrAll === 'all' || occupiedSlotsOrAll === true;
    const occupiedTokens = removeAllForAccount ? [] : extractProfileNumbersList(occupiedSlotsOrAll);

    if (options.assignInventoryIdTarget) {
        const matched = prevStock.find(item => {
            if (!item) return false;
            const sameMaster = Boolean(options.masterId && item.masterAccountId && item.masterAccountId === options.masterId);
            const sameAcc = Boolean(targetEmailNorm && normalizeEmailForInventorySync(item.email) === targetEmailNorm && (!platform || accountsSharePlatformForInventory(item.platform, platform)));
            if (!sameMaster && !sameAcc) return false;
            if (removeAllForAccount || item.type === 'Completa') return true;
            const itemTokens = extractProfileNumbersList(item.profile);
            return itemTokens.some(tok => occupiedTokens.includes(tok));
        });
        if (matched && matched.id) {
            options.assignInventoryIdTarget.inventoryId = matched.id;
        }
    }

    const nuevoStock = filterOutOccupiedMatrixSlotsFromStock(prevStock, {
        platform,
        email,
        occupiedSlotsOrAll,
        masterId: options.masterId || null,
        inventoryId: options.inventoryId || null
    });

    const removedCount = prevStock.length - nuevoStock.length;
    if (removedCount > 0) {
        currentUserData.inventory = nuevoStock;
        if (!window.isDemoMode && currentUser?.uid) {
            try {
                await updateDoc(doc(db, "users", currentUser.uid), { inventory: nuevoStock });
            } catch (err) {
                console.error("Error sincronizando baja de inventario:", err);
            }
        }
        if (typeof window.renderInventory === 'function') window.renderInventory();
        if (options.refreshMasters && typeof window.renderMasterAccounts === 'function') {
            window.renderMasterAccounts();
        }
    }
    return removedCount;
};

function phonesMatchLooseFront(phoneA, phoneB) {
    const a = String(phoneA || '').replace(/\D/g, '');
    const b = String(phoneB || '').replace(/\D/g, '');
    if (!a || !b || a.length < 7 || b.length < 7) return false;
    if (a === b) return true;
    const tailLen = Math.min(9, a.length, b.length);
    return tailLen >= 8 && a.slice(-tailLen) === b.slice(-tailLen);
}

function normalizeContactJidFront(rawJid) {
    const clean = String(rawJid || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) return '';
    const [u, d] = clean.split('@');
    const baseU = u.split(':')[0].trim();
    return (baseU && d) ? `${baseU}@${d}` : '';
}

window.buildUpsertedContactListClient = (existingList, { jid = '', phone = '', name = '', source = 'panel' } = {}) => {
    const list = Array.isArray(existingList) ? existingList.filter(x => x && typeof x === 'object').map(x => ({ ...x })) : [];
    const pStr = String(phone || '').trim();
    const digits = (!pStr.endsWith('@lid')) ? pStr.split('@')[0].split(':')[0].replace(/\D/g, '') : '';
    const validDigits = (digits.length >= 7 && digits.length <= 15) ? digits : '';
    const formattedPhone = validDigits ? `+${validDigits}` : '';
    let cleanJid = normalizeContactJidFront(jid);
    if (!cleanJid && validDigits) {
        cleanJid = `${validDigits}@s.whatsapp.net`;
    }
    if (!cleanJid && !formattedPhone) return list;

    const genericSet = new Set(['', 'cliente', 'cliente nuevo', 'contacto whatsapp', 'usuario whatsapp', 'amigo']);
    const cleanName = String(name || '').trim() || 'Cliente';
    const cleanSource = String(source || 'panel').trim();
    const nowTs = Date.now();

    const idx = list.findIndex(item => {
        const itemJid = normalizeContactJidFront(item.jid);
        if (cleanJid && itemJid && itemJid === cleanJid) return true;
        if (validDigits && item.phone && phonesMatchLooseFront(item.phone, validDigits)) return true;
        return false;
    });

    if (idx >= 0) {
        const prev = list[idx];
        const useNewName = !genericSet.has(cleanName.toLowerCase()) || genericSet.has(String(prev.name || '').trim().toLowerCase());
        const prevDigitsRaw = String(prev.phone || '').replace(/\D/g, '');
        const bestDigits = (prevDigitsRaw.length > validDigits.length) ? prevDigitsRaw : validDigits;
        const bestPhone = bestDigits ? `+${bestDigits}` : (formattedPhone || String(prev.phone || '').trim());
        const prevJidNorm = normalizeContactJidFront(prev.jid);
        let bestJid = cleanJid || prevJidNorm || '';
        if (cleanJid.endsWith('@s.whatsapp.net') && prevJidNorm.endsWith('@s.whatsapp.net') && prevDigitsRaw.length > validDigits.length) {
            bestJid = prevJidNorm;
        }
        list[idx] = {
            jid: bestJid,
            phone: bestPhone,
            name: useNewName ? cleanName : (prev.name || 'Cliente'),
            source: cleanSource || prev.source || 'panel',
            updatedAt: nowTs
        };
    } else {
        list.push({
            jid: cleanJid,
            phone: formattedPhone,
            name: cleanName,
            source: cleanSource,
            updatedAt: nowTs
        });
    }
    return list;
};

window.upsertSellerContactListEntry = async (vendedorId, listKey, entry, preloadedSellerData = null) => {
    if (window.isDemoMode === true || !vendedorId || !['clientes', 'soporte'].includes(listKey)) return;
    try {
        const userRef = doc(db, "users", vendedorId);
        let baseData = preloadedSellerData;
        if (!baseData) {
            if (currentUser?.uid === vendedorId && currentUserData) {
                baseData = currentUserData;
            } else {
                const snap = await getDoc(userRef);
                if (!snap.exists()) return;
                baseData = snap.data() || {};
            }
        }
        const prevList = Array.isArray(baseData?.contactLists?.[listKey]) ? baseData.contactLists[listKey] : [];
        const updatedList = window.buildUpsertedContactListClient(prevList, entry);
        await updateDoc(userRef, { [`contactLists.${listKey}`]: updatedList });

        if (currentUser?.uid === vendedorId && currentUserData) {
            if (!currentUserData.contactLists || typeof currentUserData.contactLists !== 'object') {
                currentUserData.contactLists = {};
            }
            currentUserData.contactLists[listKey] = updatedList;
        }
    } catch (err) {
        console.warn(`No se pudo actualizar contactLists.${listKey}:`, err);
    }
};

function deductDeliveredAccountsFromStock(stockList, cuentasEntregar) {
    let stock = Array.isArray(stockList) ? [...stockList] : [];
    for (const cuenta of (cuentasEntregar || [])) {
        if (!cuenta) continue;
        const isCuentaCompleta = cuenta.type === 'Completa' || cuenta.saleType === 'Cuenta Completa';
        stock = filterOutOccupiedMatrixSlotsFromStock(stock, {
            platform: cuenta.platform || '',
            email: cuenta.email || '',
            occupiedSlotsOrAll: isCuentaCompleta ? 'all' : cuenta.profile,
            masterId: cuenta.masterAccountId || null,
            inventoryId: cuenta.id || null
        });
    }
    return stock;
}

async function resolveOrAssignPortalCodeForClient(vendedorId, numeroLimpio) {
    let generatedPortalCode = Math.random().toString(36).substring(2, 6).toUpperCase();
    let existingWithoutCodeIds = [];

    try {
        const qCli = query(collection(db, "clients"), where("userId", "==", vendedorId));
        const snapCli = await getDocs(qCli);
        snapCli.forEach(d => {
            const c = d.data();
            const dbPhone = c.phone ? c.phone.replace(/[^\d]/g, '') : '';
            if (dbPhone && numeroLimpio && (dbPhone === numeroLimpio || dbPhone.endsWith(numeroLimpio) || numeroLimpio.endsWith(dbPhone))) {
                if (c.portalCode) {
                    generatedPortalCode = c.portalCode;
                } else {
                    existingWithoutCodeIds.push(d.id);
                }
            }
        });
        for (const existingId of existingWithoutCodeIds) {
            await updateDoc(doc(db, "clients", existingId), { portalCode: generatedPortalCode });
        }
    } catch (errCode) {
        console.warn("No se pudo consultar portalCode previo:", errCode);
    }

    return generatedPortalCode;
}

function parseIsoYmdDate(rawDateStr) {
    if (rawDateStr && /^\d{4}-\d{2}-\d{2}/.test(String(rawDateStr).trim())) {
        const [year, month, day] = String(rawDateStr).trim().slice(0, 10).split('-').map(Number);
        const parsed = new Date(year, month - 1, day);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
}

function computeExtendedIsoDate(rawDateStr, meses = 1, renewType = 'mes') {
    const baseDate = parseIsoYmdDate(rawDateStr);
    const monthsInt = parseInt(meses, 10) || 1;
    const fechaNueva = new Date(baseDate);
    if (renewType === '30d') {
        fechaNueva.setDate(fechaNueva.getDate() + (30 * monthsInt));
    } else {
        fechaNueva.setMonth(fechaNueva.getMonth() + monthsInt);
    }
    const strFirebase = `${fechaNueva.getFullYear()}-${String(fechaNueva.getMonth() + 1).padStart(2, '0')}-${String(fechaNueva.getDate()).padStart(2, '0')}`;
    const nuevaFechaBonita = fechaNueva.toLocaleDateString('es-ES');
    return { strFirebase, nuevaFechaBonita, dateObj: fechaNueva };
}

async function applySelectiveRenewalToClients({
    clientListCache = null,
    platformsToRenew = [],
    fallbackClientId = null,
    fallbackPlatform = '',
    meses = 1,
    renewType = 'mes'
}) {
    const rawTargets = (Array.isArray(platformsToRenew) && platformsToRenew.length > 0)
        ? platformsToRenew
        : (fallbackClientId ? [{ clientId: fallbackClientId, platform: fallbackPlatform }] : []);

    if (rawTargets.length === 0) return { ok: false, reason: 'no_targets' };

    const byClient = new Map();
    rawTargets.forEach(item => {
        if (!item?.clientId) return;
        if (!byClient.has(item.clientId)) byClient.set(item.clientId, []);
        byClient.get(item.clientId).push(item);
    });

    if (byClient.size === 0) return { ok: false, reason: 'missing_client_id' };

    let primaryClient = null;
    let primaryNewDateBonita = '';
    const renewedNames = [];

    for (const [cId, groupItems] of byClient.entries()) {
        let c = Array.isArray(clientListCache) ? clientListCache.find(x => x.id === cId) : null;
        if (!c) {
            const clientSnap = await getDoc(doc(db, "clients", cId));
            if (clientSnap.exists()) {
                c = { id: clientSnap.id, ...clientSnap.data() };
            }
        }
        if (!c) continue;

        const existingMulti = (c.multiAccounts && typeof c.multiAccounts === 'object' && Object.keys(c.multiAccounts).length > 0)
            ? { ...c.multiAccounts }
            : null;
        const platformNamesList = existingMulti
            ? Object.keys(existingMulti)
            : (c.platform ? c.platform.split(',').map(p => p.trim()).filter(Boolean) : ['Servicio']);

        const selectedKeys = new Set();
        groupItems.forEach(req => {
            const reqPlat = String(req.platform || '').replace(/\s+/g, ' ').trim();
            if (!reqPlat) return;
            const reqExactNorm = reqPlat.toLowerCase();
            const reqBaseNorm = getBasePlatformName(reqPlat).toLowerCase();
            const matchedKey = platformNamesList.find(k => String(k).replace(/\s+/g, ' ').trim().toLowerCase() === reqExactNorm)
                || platformNamesList.find(k => !selectedKeys.has(k) && getBasePlatformName(k).toLowerCase() === reqBaseNorm)
                || platformNamesList.find(k => getBasePlatformName(k).toLowerCase() === reqBaseNorm);
            if (matchedKey) selectedKeys.add(matchedKey);
        });

        const nuevasRenovaciones = (c.renovations || 0) + 1;
        let clientPatch = null;
        let lastFechaBonitaForDoc = '';

        if (existingMulti) {
            const allKeys = Object.keys(existingMulti);
            if (selectedKeys.size === 0 && allKeys.length === 1) selectedKeys.add(allKeys[0]);

            allKeys.forEach(k => {
                const prevAcc = existingMulti[k] || {};
                const oldAccDate = prevAcc.date || prevAcc.expiryDate || prevAcc.expirationDate || prevAcc.vencimiento || c.date || '';
                if (selectedKeys.has(k)) {
                    const ext = computeExtendedIsoDate(oldAccDate, meses, renewType);
                    existingMulti[k] = {
                        ...prevAcc,
                        date: ext.strFirebase,
                        renovations: (prevAcc.renovations || 0) + 1
                    };
                    lastFechaBonitaForDoc = ext.nuevaFechaBonita;
                    renewedNames.push(k);
                } else {
                    // Preservar fecha anterior en plataformas NO elegidas
                    existingMulti[k] = {
                        ...prevAcc,
                        date: oldAccDate
                    };
                }
            });

            const validDates = Object.values(existingMulti)
                .map(a => String(a?.date || '').trim())
                .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
                .sort();
            const newDocDate = validDates[0] || c.date || computeExtendedIsoDate(c.date, meses, renewType).strFirebase;

            clientPatch = {
                multiAccounts: existingMulti,
                date: newDocDate,
                renovations: nuevasRenovaciones
            };
        } else if (platformNamesList.length > 1 && selectedKeys.size > 0 && selectedKeys.size < platformNamesList.length) {
            // Cliente legacy sin multiAccounts con varias plataformas separadas por coma y renovación parcial
            const newMulti = {};
            const baseAcc = typeof window.getDefaultAccData === 'function' ? window.getDefaultAccData() : {};
            const oldDocDate = c.date || '';

            platformNamesList.forEach(pName => {
                const isSelected = selectedKeys.has(pName);
                const ext = isSelected ? computeExtendedIsoDate(oldDocDate, meses, renewType) : null;
                if (isSelected) {
                    lastFechaBonitaForDoc = ext.nuevaFechaBonita;
                    renewedNames.push(pName);
                }
                newMulti[pName] = {
                    ...baseAcc,
                    email: c.accountEmail || '',
                    password: c.accountPassword || '',
                    profile: c.accountProfile || '',
                    pin: c.accountPin || 'N/A',
                    saleType: c.accountSaleType || 'Perfil',
                    units: c.accountUnits || 1,
                    months: c.accountMonths || 1,
                    masterAccountId: c.linkedMasterId || null,
                    date: isSelected ? ext.strFirebase : oldDocDate,
                    renovations: isSelected ? 1 : 0
                };
            });

            const validDates = Object.values(newMulti)
                .map(a => String(a?.date || '').trim())
                .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
                .sort();

            clientPatch = {
                multiAccounts: newMulti,
                date: validDates[0] || oldDocDate,
                renovations: nuevasRenovaciones
            };
        } else {
            const ext = computeExtendedIsoDate(c.date, meses, renewType);
            lastFechaBonitaForDoc = ext.nuevaFechaBonita;
            if (groupItems.length > 0) {
                groupItems.forEach(g => { if (g.platform) renewedNames.push(g.platform); });
            } else if (fallbackPlatform) {
                renewedNames.push(fallbackPlatform);
            }
            clientPatch = {
                date: ext.strFirebase,
                renovations: nuevasRenovaciones
            };
        }

        await updateDoc(doc(db, "clients", cId), clientPatch);

        if (Array.isArray(clientListCache)) {
            const idx = clientListCache.findIndex(x => x.id === cId);
            if (idx !== -1) {
                clientListCache[idx] = { ...clientListCache[idx], ...clientPatch };
            }
        }

        if (!primaryClient) {
            primaryClient = { ...c, ...clientPatch };
            primaryNewDateBonita = lastFechaBonitaForDoc || computeExtendedIsoDate(c.date, meses, renewType).nuevaFechaBonita;
        }
    }

    if (!primaryClient) return { ok: false, reason: 'client_not_found' };

    return {
        ok: true,
        primaryClient,
        nuevaFechaBonita: primaryNewDateBonita,
        renewedPlatformLabel: renewedNames.length > 0 ? renewedNames.join(' + ') : fallbackPlatform
    };
}

async function executeOcrAutoApprovedRenewal({ vendedorId, dataTienda, checkoutItem, name, phone, monthsToAdd }) {
    const meses = parseInt(monthsToAdd || checkoutItem.months, 10) || 1;
    const resApply = await applySelectiveRenewalToClients({
        clientListCache: null,
        platformsToRenew: checkoutItem.platformsToRenew,
        fallbackClientId: checkoutItem.clientId,
        fallbackPlatform: checkoutItem.platform,
        meses,
        renewType: checkoutItem.renewType || 'mes'
    });
    if (!resApply.ok) return resApply;

    const c = resApply.primaryClient;
    const nuevaFechaBonita = resApply.nuevaFechaBonita;
    const platLabel = resApply.renewedPlatformLabel || checkoutItem.platform;

    const sellerSnap = await getDoc(doc(db, "users", vendedorId));
    const sellerData = sellerSnap.exists() ? { uid: vendedorId, ...sellerSnap.data() } : { uid: vendedorId, ...(dataTienda || {}) };
    const plan = (sellerData.plan_actual || 'demo').toLowerCase();

    if (plan === 'pro' || plan === 'vip' || plan === 'elite') {
        const baseMsg = sellerData.waRenewMessage || defaultWaRenovacion;
        const finalMsg = window.applyWaVariables(baseMsg, {
            userData: sellerData,
            uid: vendedorId,
            nombre: c.name || name,
            plataforma: platLabel,
            fecha: nuevaFechaBonita,
            precio: Number(checkoutItem.price || 0).toFixed(2),
            moneda: sellerData.currency || dataTienda?.currency || 'S/',
            numero: c.phone || phone,
            codigo: c.portalCode || 'N/A'
        });

        fetch('https://bot.panelagc.com/api/confirmar-renovacion', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                distribuidorId: vendedorId,
                numeroCliente: c.phone || phone,
                plataforma: platLabel,
                nuevaFecha: nuevaFechaBonita,
                mensajeRenovacion: finalMsg
            })
        }).catch(err => console.error("Error enviando renovación automática OCR al bot:", err));
    }

    return { ok: true, nuevaFechaBonita };
}

async function executeOcrAutoApprovedSale({ vendedorId, dataTienda, checkoutItem, stockPayload, name, phone }) {
    const userRef = doc(db, "users", vendedorId);
    const freshUserSnap = await getDoc(userRef);
    const sellerData = freshUserSnap.exists() ? { uid: vendedorId, ...freshUserSnap.data() } : { uid: vendedorId, ...(dataTienda || {}) };

    const stock = Array.isArray(sellerData.inventory) ? [...sellerData.inventory] : [];
    const freeInventory = stock.filter(i => i.status === 'libre');
    const itemsDetalle = Array.isArray(stockPayload?.itemsDetalle) ? stockPayload.itemsDetalle : [];
    if (itemsDetalle.length === 0) return { ok: false, reason: 'no_items' };

    const usedIds = new Set();
    const cuentasEntregar = [];

    for (const detail of itemsDetalle) {
        const availablePool = freeInventory.filter(acc => !usedIds.has(acc.id));
        const matches = findMatchingInventoryAccounts(detail, availablePool);
        const picked = matches[0] || null;
        if (!picked) {
            return { ok: false, reason: 'missing_stock', missingPlatform: detail.basePlatform || detail.platform };
        }
        usedIds.add(picked.id);
        cuentasEntregar.push({ ...picked, _detailMonths: parseInt(detail.months, 10) || 1 });
    }

    const updatedStock = deductDeliveredAccountsFromStock(stock, cuentasEntregar);
    const mesesContratados = parseInt(stockPayload?.months || itemsDetalle[0]?.months, 10) || 1;
    const h = new Date();
    h.setDate(h.getDate() + (mesesContratados * 30));
    const dateFirebase = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
    const dateWhatsApp = h.toLocaleDateString('es-ES');

    const numeroLimpio = phone.replace(/[^\d]/g, '');
    const numeroBonito = "+" + numeroLimpio;
    const rulesDB = sellerData.platformRules || {};
    const generatedPortalCode = await resolveOrAssignPortalCodeForClient(vendedorId, numeroLimpio);

    const multiAccCombo = {};

    for (const cuenta of cuentasEntregar) {
        const saleTypeVal = cuenta.type === 'Completa' ? 'Cuenta Completa' : 'Perfil';
        const profileVal = cuenta.profile || "1";
        const pinVal = cuenta.pin || "N/A";
        const baseCuentaPlat = getBasePlatformName(cuenta.platform) || cuenta.platform;

        let multiPlatKey = baseCuentaPlat;
        if (multiAccCombo[multiPlatKey]) {
            let suffixIdx = 2;
            while (multiAccCombo[`${baseCuentaPlat} (${suffixIdx})`]) suffixIdx++;
            multiPlatKey = `${baseCuentaPlat} (${suffixIdx})`;
        }

        multiAccCombo[multiPlatKey] = {
            ...window.getDefaultAccData(),
            email: cuenta.email || '',
            password: cuenta.pass || '',
            profile: profileVal,
            pin: pinVal,
            saleType: saleTypeVal,
            units: 1,
            months: cuenta._detailMonths || mesesContratados,
            masterAccountId: null,
            inventoryId: cuenta.id
        };

        cuenta.rules = getPlatformUsageRule(rulesDB, cuenta.platform, "Uso personal, no modificar los datos de acceso.");
    }
    const plataformasEntregadasStr = Object.keys(multiAccCombo).join(', ');

    const cuentaPrincipal = cuentasEntregar[0];
    const precioTotal = Number(checkoutItem.price || 0);
    const finalClientName = (name && name.trim()) ? name.trim() : "Cliente Nuevo";
    const colorElegido = Array.isArray(macPalette) && macPalette.length > 0
        ? macPalette[Math.floor(Math.random() * macPalette.length)]
        : '#007AFF';

    await addDoc(collection(db, "clients"), {
        userId: vendedorId,
        name: finalClientName,
        phone: numeroBonito,
        platform: plataformasEntregadasStr,
        accountSaleType: cuentaPrincipal.type === 'Completa' ? 'Cuenta Completa' : 'Perfil',
        accountEmail: cuentaPrincipal.email || '',
        accountPassword: cuentaPrincipal.pass || '',
        accountPin: cuentaPrincipal.pin || "N/A",
        accountProfile: cuentaPrincipal.profile || "1",
        accountUnits: 1,
        accountMonths: mesesContratados,
        cost: 0,
        price: precioTotal,
        date: dateFirebase,
        linkedMasterId: null,
        multiAccounts: multiAccCombo,
        portalCode: generatedPortalCode,
        archived: false,
        color: colorElegido
    });

    const newSalesCount = (sellerData.storeSalesCount || 0) + 1;
    const newRevenue = (sellerData.storeRevenue || 0) + precioTotal;
    const updatedClientsContacts = window.buildUpsertedContactListClient(sellerData?.contactLists?.clientes, {
        jid: numeroLimpio ? `${numeroLimpio}@s.whatsapp.net` : '',
        phone: numeroBonito,
        name: finalClientName,
        source: 'venta_tienda_auto'
    });
    await updateDoc(userRef, {
        inventory: updatedStock,
        storeSalesCount: newSalesCount,
        storeRevenue: newRevenue,
        'contactLists.clientes': updatedClientsContacts
    });

    if (window.publicStoreDataCache && window.publicStoreDataCache.uid === vendedorId) {
        window.publicStoreDataCache.inventory = updatedStock;
        window.publicStoreDataCache.storeSalesCount = newSalesCount;
        window.publicStoreDataCache.storeRevenue = newRevenue;
    }
    if (currentUser && currentUser.uid === vendedorId && currentUserData) {
        currentUserData.inventory = updatedStock;
        currentUserData.storeSalesCount = newSalesCount;
        currentUserData.storeRevenue = newRevenue;
    }

    const plan = (sellerData.plan_actual || 'demo').toLowerCase();
    if (plan === 'pro' || plan === 'vip' || plan === 'elite') {
        let bloqueCuentas = "";
        cuentasEntregar.forEach((c, index) => {
            bloqueCuentas += `\n🍿 *CUENTA ${index + 1}: ${c.platform}*\n`;
            bloqueCuentas += `📧 *Correo:* ${c.email || '-'}\n`;
            bloqueCuentas += `🔑 *Clave:* ${c.pass || '-'}\n`;
            bloqueCuentas += `👤 *Perfil:* ${c.profile || '1'}\n`;
            bloqueCuentas += `📌 *PIN:* ${c.pin || 'N/A'}\n`;
            bloqueCuentas += `⚠️ *Reglas:* ${c.rules}\n`;
        });

        let templateMsg = sellerData.waDeliveryMessage || `🎉 *¡Gracias por tu compra!*\n\nAquí tienes los datos de tus cuentas:\n{bloqueCuentas}\n📅 *Vence el:* {fecha}\n\n¡Que disfrutes el contenido! 🍿`;
        if (!templateMsg.includes('{bloqueCuentas}')) {
            templateMsg = `🎉 *¡Gracias por tu compra!*\n\nAquí tienes los datos de tus cuentas:\n{bloqueCuentas}\n📅 *Vence el:* {fecha}\n\n¡Que disfrutes el contenido! 🍿`;
        }

        const textoFinal = window.applyWaVariables(templateMsg, {
            userData: sellerData,
            uid: vendedorId,
            nombre: finalClientName,
            plataforma: plataformasEntregadasStr,
            bloqueCuentas: bloqueCuentas,
            fecha: dateWhatsApp,
            precio: precioTotal ? precioTotal.toFixed(2) : '',
            moneda: sellerData.currency || dataTienda?.currency || 'S/',
            correo: cuentasEntregar[0]?.email || '-',
            pass: cuentasEntregar[0]?.pass || '-',
            profile: cuentasEntregar[0]?.profile || '1',
            pin: cuentasEntregar[0]?.pin || 'N/A',
            reglas: cuentasEntregar[0]?.rules || '',
            numero: numeroBonito,
            codigo: generatedPortalCode
        });

        fetch('https://bot.panelagc.com/api/entregar-cuenta', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                distribuidorId: vendedorId,
                numeroCliente: numeroLimpio + '@s.whatsapp.net',
                cuentas: cuentasEntregar.map(({ _detailMonths, ...accClean }) => accClean),
                fechaVencimiento: dateWhatsApp,
                mensajeEntrega: textoFinal
            })
        }).catch(err => console.error("Error enviando entrega automática OCR al bot:", err));
    }

    return { ok: true, cuentasEntregar };
}

window.submitCheckout = async () => {
    const name = document.getElementById('checkoutClientName').value.trim();
    const phone = document.getElementById('checkoutPhone').value.trim();
    const fileInput = document.getElementById('checkoutReceipt');
    const file = fileInput.files.length > 0 ? fileInput.files[0] : null;

    if (!name) return window.showNotification("⚠️ Por favor, ingresa tu nombre.");
    if (!phone || !phone.startsWith('+')) return window.showNotification("⚠️ Ingresa tu WhatsApp incluyendo el código de país (Ej: +51...)");
    if (!file) return window.showNotification("⚠️ Sube la foto de tu comprobante de pago.");

    if (currentCheckoutItem?.isRenewal) {
        const renewalVisible = document.getElementById('checkoutRenewalSelectorContainer')?.style.display !== 'none';
        if (renewalVisible && (!Array.isArray(currentCheckoutItem.platformsToRenew) || currentCheckoutItem.platformsToRenew.length === 0)) {
            return window.showNotification("⚠️ Selecciona al menos una plataforma para renovar.");
        }
    }

    let clienteCorreo = '';
    if (currentCheckoutItem.requiresInvite) {
        clienteCorreo = document.getElementById('checkoutClientEmail').value.trim();
        if (!clienteCorreo) return window.showNotification("⚠️ Debes ingresar tu correo para recibir la invitación.");
    }

    const btn = document.getElementById('btnSubmitCheckout');
    const origText = btn.innerHTML;

    if (window.currentCheckoutOcrRunning && window.currentCheckoutOcrPromise) {
        btn.innerHTML = "Validando comprobante... <i class='bx bx-loader-alt bx-spin'></i>";
        btn.disabled = true;
        window.showNotification("⏳ Espera un momento mientras termina la verificación del comprobante.");
        try {
            await window.currentCheckoutOcrPromise;
        } catch (errOcrWait) { }
    }

    if (window.currentCheckoutOcrResult?.semaforo === 'ROJO') {
        btn.innerHTML = origText;
        btn.disabled = true;
        return window.showNotification(window.currentCheckoutOcrResult.mensajeUsuario || "🚫 Este comprobante fue rechazado. Sube una captura válida.");
    }

    btn.innerHTML = "Procesando... <i class='bx bx-loader-alt bx-spin'></i>";
    btn.disabled = true;

    try {
        // 🔥 FIX: Leer el ID del vendedor desde la Tiendita o desde el Portal
        const data = window.publicStoreDataCache || portalStoreData;
        const vendedorId = data.uid;

        const storageRef = ref(storage, `comprobantes/${vendedorId}_${Date.now()}_${file.name}`);
        await uploadBytes(storageRef, file);
        const comprobanteUrl = await getDownloadURL(storageRef);

        // -- REVERSE LOOKUP Y DETALLE POR ÍTEM --
        const rules = getActiveStoreStockRules(false);
        const stockPayload = buildOrderStockPayload(currentCheckoutItem, window.storeCart, rules);
        // -- FIN REVERSE LOOKUP --

        const ocrResultSnapshot = window.currentCheckoutOcrResult || null;
        const isOcrVerde = ocrResultSnapshot?.semaforo === 'VERDE';
        const isRenewal = Boolean(currentCheckoutItem.isRenewal);
        const requiereInvitacion = Boolean(currentCheckoutItem.requiresInvite);

        const pedidoDocData = {
            vendedorId: vendedorId,
            clienteId: isRenewal ? currentCheckoutItem.clientId : null,
            clienteNombre: name,
            clienteNumero: phone,
            tipo: isRenewal ? 'renovacion' : (currentCheckoutItem.type || 'Servicio'),
            plataforma: currentCheckoutItem.platform,
            platformsToRenew: isRenewal
                ? (Array.isArray(currentCheckoutItem.platformsToRenew) && currentCheckoutItem.platformsToRenew.length > 0
                    ? currentCheckoutItem.platformsToRenew
                    : [{ clientId: currentCheckoutItem.clientId, platform: currentCheckoutItem.platform, price: Number(currentCheckoutItem.price || 0) }])
                : null,
            renewType: currentCheckoutItem.renewType || 'mes',
            basePlatform: stockPayload.basePlatform,
            saleType: stockPayload.saleType,
            months: stockPayload.months,
            itemsDetalle: stockPayload.itemsDetalle,
            precio: currentCheckoutItem.price,
            comprobanteUrl: comprobanteUrl,
            requiereInvitacion: requiereInvitacion,
            clienteCorreo: clienteCorreo,
            entregaAutomatica: currentCheckoutItem.autoDeliver || false,
            ocrData: ocrResultSnapshot?.ocrData || null,
            estado: 'pendiente',
            fecha: new Date().toISOString()
        };

        // 1. Guardar primero el pedido en Firestore (sin escribir en clients ni users desde el navegador público)
        const pedidoDocRef = await addDoc(collection(db, "pedidos"), pedidoDocData);

        let ocrAutoApproved = false;

        // 2. Si el OCR dio VERDE, delegar la auto-renovación o auto-venta al servidor seguro (firebase-admin)
        if (isOcrVerde && (isRenewal || !requiereInvitacion)) {
            try {
                const resOcrAuto = await fetch('https://bot.panelagc.com/api/procesar-pedido-ocr-auto', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        vendedorId: vendedorId,
                        pedidoId: pedidoDocRef.id
                    })
                });
                const autoJson = await resOcrAuto.json().catch(() => ({}));
                if (resOcrAuto.ok && autoJson && autoJson.autoApproved === true) {
                    ocrAutoApproved = true;
                }
            } catch (errOcrBackend) {
                console.error("Error procesando auto-aprobación OCR en el servidor:", errOcrBackend);
            }
        }

        if (currentUser && currentUser.uid === vendedorId && typeof window.updatePendingOrdersBellBadge === 'function') {
            window.updatePendingOrdersBellBadge();
        }

        window.resetCheckoutOcrState();

        // Reemplaza el fetch de notificación por esto:
        fetch('https://bot.panelagc.com/api/notificar-venta', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                vendedorId: vendedorId,
                plataforma: currentCheckoutItem.platform,
                precio: currentCheckoutItem.price,
                moneda: data.currency || 'S/',
                tipo: isRenewal ? 'renovacion' : 'venta'
            })
        }).catch(err => console.error("Error enviando alerta de venta:", err));

        document.getElementById('checkoutModal').style.display = 'none';
        // Vaciar carrito
        window.storeCart = [];
        document.getElementById('cartBadge').innerText = '0';
        document.getElementById('floatingCartBtn').style.display = 'none';
        document.getElementById('checkoutModal').style.display = 'none';

        // --- NUEVO: REDIRECCIÓN AL WHATSAPP DEL VENDEDOR ---
        const dataTienda = window.publicStoreDataCache || portalStoreData;
        const vendedorNum = dataTienda.phone ? dataTienda.phone.replace(/[^\d]/g, '') : '';
        const wsText = `Hola, acabo de pagar mi pedido en tu tienda web.\n\n*🛒 Producto:* ${currentCheckoutItem.platform}\n*💰 Total Pagado:* ${window.formatStorePrice(currentCheckoutItem.price)}\n*👤 A nombre de:* ${name}\n\nPor favor, verifica mi comprobante para entregarme el acceso.`;
        const waUrl = `https://wa.me/${vendedorNum}?text=${encodeURIComponent(wsText)}`;

        const swalTitle = ocrAutoApproved ? '¡Pago Verificado Automáticamente!' : '¡Pago Enviado con Éxito!';
        const swalHtml = ocrAutoApproved
            ? (isRenewal
                ? '<p style="font-size:14px; color:var(--mac-text-secondary);">Tu comprobante fue aprobado automáticamente y tu <b>renovación ya fue aplicada</b>. Si el vendedor tiene el bot activo, recibirás la confirmación por WhatsApp en instantes.</p>'
                : '<p style="font-size:14px; color:var(--mac-text-secondary);">Tu comprobante fue aprobado automáticamente y tu pedido <b>ya fue procesado para entrega</b>. Recibirás los datos por WhatsApp o puedes escribir al vendedor.</p>')
            : '<p style="font-size:14px; color:var(--mac-text-secondary);">Tu comprobante está en revisión. <b>Por favor, avísale al vendedor por WhatsApp</b> haciendo clic en el botón de abajo para agilizar tu entrega.</p>';

        Swal.fire({
            icon: 'success',
            title: swalTitle,
            html: swalHtml,
            confirmButtonText: '<i class="bx bxl-whatsapp" style="font-size:20px; vertical-align:middle;"></i> Avisar por WhatsApp',
            confirmButtonColor: '#25D366',
            showCancelButton: true,
            cancelButtonText: 'Cerrar',
            allowOutsideClick: false,
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        }).then((result) => {
            if (result.isConfirmed) {
                window.open(waUrl, '_blank');
            }
        });

    } catch (error) { window.showNotification("Error: " + error.message); }
    finally { btn.innerHTML = origText; btn.disabled = false; }
};
// --- SISTEMA DE REGLAS POR PLATAFORMA ---
window.openRulesModal = () => {
    document.getElementById('rulesModal').style.display = 'flex';
    window.loadPlatformRule();
};

window.loadPlatformRule = () => {
    const p = document.getElementById('rulePlatformSelect').value;
    const rules = currentUserData.platformRules || {};
    document.getElementById('ruleText').value = rules[p] || '';
};

window.savePlatformRule = async () => {
    const p = document.getElementById('rulePlatformSelect').value;
    const txt = document.getElementById('ruleText').value.trim();
    let rules = currentUserData.platformRules || {};
    rules[p] = txt;

    try {
        const btn = document.querySelector('#rulesModal .btn-primary');
        btn.innerText = "Guardando...";
        await updateDoc(doc(db, "users", currentUser.uid), { platformRules: rules });
        currentUserData.platformRules = rules;
        window.showNotification("✅ Regla de " + p + " guardada.");
        btn.innerText = "Guardar Regla";
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};

/* --- CONTROLADOR DE VISTAS (CLIENTES VS CUENTAS MATRICES) --- */
window.currentMainDashboardTab = 'clientes';

window.isMatricesTabActive = () => {
    const tableCuentas = document.getElementById('accountsTableContainer');
    if (tableCuentas && tableCuentas.style.display && tableCuentas.style.display !== 'none') {
        return true;
    }
    return window.currentMainDashboardTab === 'cuentas';
};

window.handleMainSearchInput = () => {
    if (window.isMatricesTabActive()) {
        if (typeof window.renderMasterAccounts === 'function') {
            window.renderMasterAccounts({ useCache: true });
        }
    } else if (typeof window.renderTable === 'function') {
        window.renderTable();
    }
};

window.switchMainTab = (tab) => {
    const btnClientes = document.getElementById('btnTabClientes');
    const btnCuentas = document.getElementById('btnTabCuentas');

    // FIX: Atrapamos al contenedor general que envuelve a toda la tabla y botones
    const mainTableEl = document.getElementById('mainTable');
    const tableClientesWrapper = mainTableEl ? mainTableEl.parentElement : null;

    const tableCuentas = document.getElementById('accountsTableContainer');
    const subtitle = document.getElementById('userGreeting');
    const filterSelect = document.getElementById('filterSelect');
    const searchInput = document.getElementById('searchInput');

    if (tab === 'clientes') {
        window.currentMainDashboardTab = 'clientes';
        if (btnClientes) { btnClientes.style.background = 'var(--mac-blue)'; btnClientes.style.color = 'white'; }
        if (btnCuentas) { btnCuentas.style.background = 'transparent'; btnCuentas.style.color = 'var(--mac-text-secondary)'; }

        if (tableClientesWrapper) tableClientesWrapper.style.setProperty('display', 'block', 'important');
        if (tableCuentas) tableCuentas.style.setProperty('display', 'none', 'important');
        if (subtitle) subtitle.innerText = 'Gestión de clientes';

        if (filterSelect) filterSelect.style.display = 'block';
        if (searchInput) {
            searchInput.value = '';
            searchInput.placeholder = 'Buscar cliente, correo, WhatsApp o plataforma...';
        }
        window.renderTable();

    } else if (tab === 'cuentas') {
        window.currentMainDashboardTab = 'cuentas';
        if (btnCuentas) { btnCuentas.style.background = 'var(--mac-blue)'; btnCuentas.style.color = 'white'; }
        if (btnClientes) { btnClientes.style.background = 'transparent'; btnClientes.style.color = 'var(--mac-text-secondary)'; }

        if (tableClientesWrapper) tableClientesWrapper.style.setProperty('display', 'none', 'important');
        if (tableCuentas) tableCuentas.style.setProperty('display', 'block', 'important');
        if (subtitle) subtitle.innerText = 'Gestión de cuentas';

        if (filterSelect) filterSelect.style.display = 'none';
        if (searchInput) {
            searchInput.value = '';
            searchInput.placeholder = 'Buscar matriz, correo, proveedor o cliente...';
        }
        if (typeof window.renderMasterAccounts === 'function') window.renderMasterAccounts();
    }
};
/* ==========================================
   MÓDULO DE INVENTARIO (CUENTAS LIBRES)
========================================== */
// --- ABRIR INVENTARIO SIN SCROLL FANTASMA ---
window.openInventoryModal = () => {
    window.closeModals(false); // Cerrar solo modales flotantes sin reiniciar sección
    window.resetSecretInputMask('invPass');
    window.renderInventory();
};
let editingInvId = null; // Variable global para saber si estamos editando

window.addInventoryAccount = async () => {
    const platform = document.getElementById('invPlatform').value;
    const type = document.getElementById('invType').value;
    const months = parseInt(document.getElementById('invMonths').value) || 1;
    const email = document.getElementById('invEmail').value.trim();
    const pass = document.getElementById('invPass').value.trim();
    const profile = document.getElementById('invProfile').value.trim();
    const pin = document.getElementById('invPin').value.trim() || 'N/A';

    if (!platform || !email || !pass) return window.showNotification("Plataforma, Correo y Contraseña son obligatorios.");
    if (type === 'Perfil' && (!profile || !/\d/.test(profile))) return window.showNotification("⚠️ En 'N° Perfil' debes incluir al menos un NÚMERO (Ej: 3, J3).");

    const btn = document.getElementById('btnSaveInv');
    if (btn) { btn.innerHTML = "⏳ Procesando..."; btn.disabled = true; }

    try {
        let stock = currentUserData.inventory || [];

        let newItemConfig = [];
        if (editingInvId) {
            // MODO EDICIÓN: Actualizamos los datos del objeto existente
            stock = stock.map(item => item.id === editingInvId ? { ...item, platform, type, months, email, pass, profile, pin } : item);
            newItemConfig = [stock.find(i => i.id === editingInvId)];
        } else {
            // MODO CREACIÓN
            const accountId = 'acc_' + Date.now();
            const newAcc = { id: accountId, platform, type, months, email, pass, profile, pin, status: 'libre' };
            stock.push(newAcc);
            newItemConfig = [newAcc];
        }

        // 🛑 INTERCEPCIÓN DEL MOTOR DE MAPPING ANTES DE GUARDAR
        const canSave = await window.checkAndLinkStockRules(newItemConfig);
        if (!canSave) {
            if (btn) { btn.innerHTML = "<i class='bx bx-save'></i> Guardar en stock"; btn.disabled = false; }
            return;
        }

        if (editingInvId) {
            window.showNotification("✅ Cuenta actualizada");
        } else {
            window.showNotification("✅ Cuenta añadida al stock");
        }

        await updateDoc(doc(db, "users", currentUser.uid), { inventory: stock });
        currentUserData.inventory = stock;

        window.cancelInventoryEdit(); // Limpia el formulario
        window.renderInventory();
    } catch (e) {
        window.showNotification("Error: " + e.message);
    } finally {
        if (btn) { btn.innerHTML = "<i class='bx bx-save'></i> Guardar en stock"; btn.disabled = false; }
    }
};

window.editInventoryAccount = (id) => {
    const stock = currentUserData.inventory || [];
    const item = stock.find(i => i.id === id);
    if (!item) return;

    document.getElementById('invPlatform').value = item.platform || '';
    document.getElementById('invType').value = item.type || 'Perfil';
    document.getElementById('invMonths').value = item.months || 1;
    document.getElementById('invEmail').value = item.email || '';
    document.getElementById('invPass').value = item.pass || '';
    window.resetSecretInputMask('invPass');
    document.getElementById('invProfile').value = item.profile || '';
    document.getElementById('invPin').value = item.pin || '';

    editingInvId = id;

    // Cambiamos el aspecto visual del formulario
    const btnSaveInv = document.getElementById('btnSaveInv');
    if (btnSaveInv) {
        btnSaveInv.innerHTML = "<i class='bx bx-check-double'></i> Actualizar Cuenta";
        btnSaveInv.style.backgroundColor = "var(--mac-orange)";
    }
    const btnCancelInv = document.getElementById('btnCancelInv');
    if (btnCancelInv) btnCancelInv.style.display = "block";
};

window.cancelInventoryEdit = () => {
    editingInvId = null;
    document.getElementById('invPlatform').value = '';
    document.getElementById('invType').value = 'Perfil';
    document.getElementById('invMonths').value = 1;
    document.getElementById('invEmail').value = '';
    document.getElementById('invPass').value = '';
    window.resetSecretInputMask('invPass');
    document.getElementById('invProfile').value = '';
    document.getElementById('invPin').value = '';

    const btnSaveInv = document.getElementById('btnSaveInv');
    if (btnSaveInv) {
        btnSaveInv.innerHTML = "<i class='bx bx-save'></i> Guardar en stock";
        btnSaveInv.style.backgroundColor = "var(--mac-blue)";
    }
    const btnCancelInv = document.getElementById('btnCancelInv');
    if (btnCancelInv) btnCancelInv.style.display = "none";
};

window.renderInventory = () => {
    const list = document.getElementById('inventoryList');
    if (!list) return;
    list.innerHTML = '';
    const stock = currentUserData.inventory || [];
    const cuentasLibres = stock.filter(item => item.status === 'libre');

    if (cuentasLibres.length === 0) {
        list.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); font-size:13px; margin-top:20px;">Tu inventario está vacío.</p>';
        return;
    }

    cuentasLibres.forEach(item => {
        const div = document.createElement('div');
        div.style.cssText = "background:var(--mac-surface); padding:14px 18px; border-radius:12px; border:1px solid var(--mac-border); display:flex; justify-content:space-between; align-items:center; gap:16px; margin-bottom:10px; box-shadow:0 1px 3px rgba(0,0,0,0.03);";
        const tipoBadge = item.type === 'Completa' ? `<span style="background:rgba(245, 158, 11, 0.12); color:var(--mac-orange); font-size:11px; padding:3px 8px; border-radius:8px; font-weight:700;"><i class='bx bxs-star'></i> COMPLETA</span>` : `<span style="background:rgba(0, 102, 255, 0.1); color:var(--mac-blue); font-size:11px; padding:3px 8px; border-radius:8px; font-weight:700;"><i class='bx bxs-user'></i> PERFIL</span>`;

        div.innerHTML = `
            <div style="flex:1; min-width:0;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
                    <strong style="color:var(--mac-text-main); font-size:15px; font-weight:700;">${item.platform}</strong>
                    ${tipoBadge}
                </div>
                <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; font-size:12.5px; color:var(--mac-text-secondary);">
                    <span style="display:inline-flex; align-items:center; gap:4px; font-family:ui-monospace, monospace; background:var(--mac-gray); padding:3px 8px; border-radius:6px; border:1px solid var(--mac-border); color:var(--mac-text-main);">
                        <i class='bx bx-envelope' style="color:var(--mac-text-secondary);"></i> ${item.email}
                    </span>
                    <span style="display:inline-flex; align-items:center; gap:4px; font-family:ui-monospace, monospace; background:var(--mac-gray); padding:3px 8px; border-radius:6px; border:1px solid var(--mac-border); color:var(--mac-text-main);">
                        <i class='bx bx-lock-alt' style="color:var(--mac-text-secondary);"></i> ${item.pass}
                    </span>
                    <span style="display:inline-flex; align-items:center; gap:4px; font-family:ui-monospace, monospace; background:var(--mac-gray); padding:3px 8px; border-radius:6px; border:1px solid var(--mac-border); color:var(--mac-text-secondary);">
                        <i class='bx bx-user-circle'></i> ${item.profile || '-'}
                    </span>
                    <span style="display:inline-flex; align-items:center; gap:4px; font-family:ui-monospace, monospace; background:var(--mac-gray); padding:3px 8px; border-radius:6px; border:1px solid var(--mac-border); color:var(--mac-text-secondary);">
                        <i class='bx bx-pin'></i> PIN: ${item.pin || '-'}
                    </span>
                </div>
            </div>
            <div style="display:flex; gap:6px; flex-shrink:0;">
                <button class="action-btn" style="color:var(--mac-text-main); border:1px solid var(--mac-border);" onclick="window.copyFromInventory('${item.id}')" title="Copiar Datos"><i class='bx bx-copy'></i></button>
                <button class="action-btn" style="color:var(--mac-green); border:1px solid var(--mac-border); background:rgba(16, 185, 129, 0.12);" onclick="window.deliverFromInventory('${item.id}')" title="Entregar a Cliente"><i class='bx bx-send'></i></button>
                <button class="action-btn" style="color:var(--mac-orange); border:1px solid var(--mac-border); background:rgba(245, 158, 11, 0.12);" onclick="window.editInventoryAccount('${item.id}')" title="Editar Cuenta"><i class='bx bx-edit-alt'></i></button>
                <button class="action-btn btn-del" onclick="window.deleteInventoryAccount('${item.id}')" title="Eliminar"><i class='bx bx-trash'></i></button>
            </div>
        `;
        list.appendChild(div);
    });
};
window.deliverFromInventory = (id) => {
    const stock = currentUserData.inventory || [];
    const item = stock.find(i => i.id === id);
    if (!item) return;

    // 1. Ir a la vista principal
    window.closeModals(true);
    window.switchMainTab('clientes');

    // 🔥 NUEVA LÓGICA DE PESTAÑAS (MULTI-ACC)
    multiAccData = {};
    multiAccData[item.platform] = window.getDefaultAccData();
    multiAccData[item.platform].email = item.email || '';
    multiAccData[item.platform].password = item.pass || '';
    multiAccData[item.platform].profile = item.profile || '';
    multiAccData[item.platform].pin = item.pin || '';
    multiAccData[item.platform].units = 1;
    multiAccData[item.platform].saleType = item.type === 'Completa' ? 'Cuenta Completa' : 'Perfil';
    multiAccData[item.platform].inventoryId = item.id;

    // 3. Seleccionar la plataforma en el multiselect
    const cbs = document.querySelectorAll('#checkboxDropdown input');
    cbs.forEach(cb => cb.checked = false);
    cbs.forEach(cb => { if (cb.value === item.platform) cb.checked = true; });
    const selectText = document.getElementById('selectText');
    if (selectText) {
        selectText.textContent = item.platform;
        selectText.classList.add('has-selection');
    }

    // 4. Cambiar el botón verde
    const btnAcc = document.getElementById('btnAccountData');
    if (btnAcc) {
        btnAcc.innerText = `✅ Datos de Cuenta Cargados`;
        btnAcc.style.backgroundColor = "var(--mac-green)";
        btnAcc.style.color = "white";
    }

    // 5. Scroll al formulario
    window.openClientFormMobile?.(true);
    document.getElementById('clientForm').scrollIntoView({ behavior: 'smooth' });
    window.showNotification("✅ Datos cargados. Completa la info del cliente.");
};

window.copyFromInventory = (id) => {
    const stock = currentUserData.inventory || [];
    const item = stock.find(i => i.id === id);
    if (!item) return;

    // Obtener formato desde configuración de WhatsApp del usuario
    const baseMsg = currentUserData.waDeliveryMessage || "🎉 *¡Gracias por tu compra!*\n\nAquí tienes los datos de tu nueva cuenta de *{plataforma}*:\n\n📧 *Correo:* {correo}\n🔑 *Clave:* {pass}\n📌 *PIN:* {pin}\n\n📅 *Vence el:* {fecha}\n\n⚠️ *Reglas:* {reglas}\n\n¡Que disfrutes el contenido! 🍿";

    // Calcular 1 mes desde hoy
    const h = new Date();
    h.setMonth(h.getMonth() + 1);
    const dateStr = h.toLocaleDateString('es-ES');

    // Obtener reglas de la plataforma
    const rulesDB = currentUserData.platformRules || {};
    const itemRules = getPlatformUsageRule(rulesDB, item.platform, "Uso personal, no modificar los datos de acceso.");

    // Reemplazar las variables dinámicas
    const finalMsg = window.applyWaVariables(baseMsg, {
        plataforma: item.platform || '-',
        correo: item.email || '-',
        pass: item.pass || '-',
        pin: item.pin || 'N/A',
        profile: item.profile || 'N/A',
        fecha: dateStr,
        reglas: itemRules
    });

    // Copiar al portapapeles
    navigator.clipboard.writeText(finalMsg).then(() => {
        window.showNotification("📋 Formato de entrega copiado con fecha a 1 mes");
    }).catch(e => {
        window.showNotification("Error al copiar");
    });
};
window.deleteInventoryAccount = async (id) => {
    if (!confirm("¿Eliminar esta cuenta del inventario?")) return;
    try {
        let stock = currentUserData.inventory || [];
        stock = stock.filter(item => item.id !== id);
        await updateDoc(doc(db, "users", currentUser.uid), { inventory: stock });
        currentUserData.inventory = stock;
        window.renderInventory();
        window.showNotification("🗑️ Cuenta eliminada");
    } catch (e) {
        window.showNotification("Error al eliminar: " + e.message);
    }
};
/* ==========================================
   MÓDULO DE VENTAS PENDIENTES (COMBOS Y ENTREGAS)
========================================== */

function escapeDispatchHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatInventoryOptionLabel(acc, isRuleMatch = false) {
    const prefix = isRuleMatch ? '★ ' : '';
    const monthsVal = parseInt(acc.months, 10) || 1;
    const monthsTag = monthsVal > 1 ? ` · ${monthsVal}M` : '';
    const st = normalizeSaleTypeValue(acc.type);
    const profTag = st === 'Perfil' && acc.profile ? ` (P: ${acc.profile})` : '';
    return `${prefix}[${acc.platform} - ${acc.type}${monthsTag}] ${acc.email}${profTag}`;
}

function buildRuleSelectOptionsHtml(detail, freeInventory, selectedId = '') {
    const matchingAccounts = findMatchingInventoryAccounts(detail, freeInventory);
    const matchingIds = new Set(matchingAccounts.map(a => a.id));
    const otherAccounts = (freeInventory || []).filter(a => !matchingIds.has(a.id));

    let html = `<option value="">-- Selecciona una cuenta para entregar --</option>`;

    matchingAccounts.forEach(acc => {
        const selAttr = selectedId && acc.id === selectedId ? ' selected' : '';
        html += `<option value="${escapeDispatchHtml(acc.id)}"${selAttr}>${escapeDispatchHtml(formatInventoryOptionLabel(acc, true))}</option>`;
    });

    if (otherAccounts.length > 0) {
        html += `<optgroup label="Otras cuentas disponibles">`;
        otherAccounts.forEach(acc => {
            const selAttr = selectedId && acc.id === selectedId ? ' selected' : '';
            html += `<option value="${escapeDispatchHtml(acc.id)}"${selAttr}>${escapeDispatchHtml(formatInventoryOptionLabel(acc, false))}</option>`;
        });
        html += `</optgroup>`;
    }

    return { html, matchingAccounts };
}

function buildDispatchItemsForOrder(pedido, stockRules) {
    if (Array.isArray(pedido.itemsDetalle) && pedido.itemsDetalle.length > 0) {
        return pedido.itemsDetalle.map(raw => {
            const matchedRule = findMatchingStockRule(stockRules, {
                productId: raw.productId || null,
                tabName: raw.tabName || 'General',
                variantName: raw.variantName || '',
                basePlatform: raw.basePlatform || raw.platform,
                saleType: raw.saleType || 'Perfil',
                months: raw.months || 1
            });
            return {
                productId: raw.productId || null,
                platform: raw.platform || raw.basePlatform || '',
                basePlatform: matchedRule ? matchedRule.basePlatform : (raw.basePlatform || raw.platform || ''),
                tabName: raw.tabName || 'General',
                variantName: raw.variantName || '',
                saleType: matchedRule ? matchedRule.saleType : normalizeSaleTypeValue(raw.saleType),
                months: matchedRule ? matchedRule.months : (parseInt(raw.months, 10) || 1),
                price: Number(raw.price || 0)
            };
        });
    }

    // Compatibilidad hacia atrás para pedidos antiguos sin itemsDetalle
    const rawPlatStr = String(pedido.plataforma || '').trim();
    if (!pedido.basePlatform && rawPlatStr.includes(' + ')) {
        return rawPlatStr.split(' + ').map(part => {
            const cleanName = part.trim().replace(/\s*\([^)]*\)\s*$/, '');
            const st = normalizeSaleTypeValue(pedido.saleType || part);
            const mo = parseInt(pedido.months, 10) || parseMonthsFromText(part);
            const matchedRule = findMatchingStockRule(stockRules, {
                productId: null,
                tabName: 'General',
                variantName: '',
                basePlatform: cleanName,
                saleType: st,
                months: mo
            });
            return {
                productId: null,
                platform: part.trim(),
                basePlatform: matchedRule ? matchedRule.basePlatform : cleanName,
                tabName: 'General',
                variantName: '',
                saleType: matchedRule ? matchedRule.saleType : st,
                months: matchedRule ? matchedRule.months : mo,
                price: 0
            };
        });
    }

    const legacyBase = pedido.basePlatform || rawPlatStr.replace(/\s*\([^)]*\)\s*$/, '');
    const legacyType = normalizeSaleTypeValue(pedido.saleType || rawPlatStr);
    const legacyMonths = parseInt(pedido.months, 10) || parseMonthsFromText(rawPlatStr);
    const matchedRule = findMatchingStockRule(stockRules, {
        productId: null,
        tabName: 'General',
        variantName: '',
        basePlatform: legacyBase,
        saleType: legacyType,
        months: legacyMonths
    });

    return [{
        productId: null,
        platform: rawPlatStr || legacyBase,
        basePlatform: matchedRule ? matchedRule.basePlatform : legacyBase,
        tabName: 'General',
        variantName: '',
        saleType: matchedRule ? matchedRule.saleType : legacyType,
        months: matchedRule ? matchedRule.months : legacyMonths,
        price: Number(pedido.precio || 0)
    }];
}

window.setPendingOrdersBellBadgeState = (hasPending, count = 0) => {
    const show = Boolean(hasPending);
    const badgeIds = ['pedidosBadgeSidebar', 'pedidosBadgeBottomNav'];
    badgeIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.display = show ? 'block' : 'none';
        el.setAttribute('title', show ? `${count || '1+'} pedido(s) pendiente(s)` : '');
    });
};

const isFirestorePermissionError = (err) => {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    return code.includes('permission-denied') || msg.includes('missing or insufficient permissions') || msg.includes('permission-denied');
};

const buildPlanRequiredNoticeHtml = (messageText) => `
    <div class="demo-permission-notice">
        <div>${messageText}</div>
        <button type="button" class="btn-primary" onclick="window.closeModals(); window.openPublicPlanesView();">
            <i class='bx bx-diamond'></i> Ver Plan Básico y PRO
        </button>
    </div>
`;

window.updatePendingOrdersBellBadge = async () => {
    if (window.isDemoMode === true || !currentUser || !currentUser.uid) {
        window.setPendingOrdersBellBadgeState(false, 0);
        return 0;
    }

    try {
        const q = query(
            collection(db, "pedidos"),
            where("vendedorId", "==", currentUser.uid),
            where("estado", "==", "pendiente")
        );
        let count = 0;
        try {
            const countSnap = await getCountFromServer(q);
            count = countSnap.data().count || 0;
        } catch (errCount) {
            const snap = await getDocs(q);
            count = snap.size || 0;
        }
        if (_lastKnownPendingOrdersCount !== null && count > _lastKnownPendingOrdersCount) {
            window.playAgcSound('sale');
        }
        _lastKnownPendingOrdersCount = count;
        window.setPendingOrdersBellBadgeState(count > 0, count);
        return count;
    } catch (e) {
        if (!isFirestorePermissionError(e)) {
            console.warn("No se pudo actualizar badge de pedidos pendientes:", e);
        }
        window.setPendingOrdersBellBadgeState(false, 0);
        return 0;
    }
};

// 1. Abrir modal y cargar los pedidos desde Firebase
window.openPedidosModal = async () => {
    window.closeModals(false);
    const list = document.getElementById('pedidosList');
    if (!list) return;

    if (window.isDemoMode === true) {
        list.innerHTML = buildPlanRequiredNoticeHtml("🔒 Aún no tienes un plan activo para ver pedidos reales aquí. Activa tu Plan Básico o PRO para gestionar ventas en vivo.");
        return;
    }

    list.innerHTML = '<p style="text-align:center;">Cargando ventas pendientes...</p>';

    try {
        const q = query(collection(db, "pedidos"), where("vendedorId", "==", currentUser.uid), where("estado", "==", "pendiente"));
        const snapshot = await getDocs(q);

        window.setPendingOrdersBellBadgeState(!snapshot.empty, snapshot.size || 0);

        if (snapshot.empty) {
            list.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); margin-top:20px;">No tienes ventas pendientes.</p>';
            return;
        }

        list.innerHTML = '';

        // 1. Obtener Cuentas libres (para compras normales) y reglas vinculadas
        const inventarioLimpio = (currentUserData.inventory || []).filter(i => i.status === 'libre');
        const stockRules = currentUserData.storeStockRules || {};
        window.opcionesCuentasGlobal = `<option value="">-- Selecciona una cuenta para entregar --</option>`;
        inventarioLimpio.forEach(acc => {
            window.opcionesCuentasGlobal += `<option value="${escapeDispatchHtml(acc.id)}">${escapeDispatchHtml(formatInventoryOptionLabel(acc, false))}</option>`;
        });

        // 2. Obtener Matrices (para compras por invitación)
        const qMat = query(collection(db, "masterAccounts"), where("userId", "==", currentUser.uid));
        const snapMat = await getDocs(qMat);
        let opcionesMatricesGlobal = `<option value="">-- Elige la Cuenta Matriz --</option>`;
        snapMat.forEach(d => {
            const m = d.data();
            opcionesMatricesGlobal += `<option value="${escapeDispatchHtml(d.id)}">[${escapeDispatchHtml(m.platform)}] ${escapeDispatchHtml(m.email)}</option>`;
        });

        snapshot.forEach(docSnap => {
            const pedido = docSnap.data();
            const pId = docSnap.id;
            const nombreCli = pedido.clienteNombre || "Cliente Nuevo";

            // HTML Dinámico (Invitación vs Normal)
            let dynamicControls = '';
            let btnAction = '';

            if (pedido.ocrAutoApproved === true) {
                dynamicControls = '';
                btnAction = `<button class="btn-primary" style="width:100%; background:var(--mac-green); border:none; padding:14px; font-size:14px; font-weight:bold;" onclick="window.confirmarRevisionPagoAuto('${pId}')">
                    <i class='bx bx-check-double'></i> Confirmar Pago Recibido (Quitar de Pendientes)
                </button>`;
            } else if (pedido.tipo === 'renovacion') {
                const renewList = Array.isArray(pedido.platformsToRenew) && pedido.platformsToRenew.length > 0
                    ? pedido.platformsToRenew
                    : [{ clientId: pedido.clienteId, platform: pedido.plataforma }];
                const chipsHtml = renewList.map(r => `<span class="pedido-renew-plat-chip">${escapeDispatchHtml(r.platform || '')}</span>`).join('');
                const safePlatCall = String(pedido.plataforma || '').replace(/'/g, "\\'");
                dynamicControls = `
                    <div style="background: rgba(0, 122, 255, 0.1); padding: 10px; border-radius: 8px; border: 1px dashed var(--mac-blue); margin-bottom: 10px; text-align: center;">
                        <span style="color: var(--mac-blue); font-weight: bold; font-size: 13px;"><i class='bx bx-refresh'></i> SOLICITUD DE RENOVACIÓN</span>
                        <p style="font-size: 11px; color: var(--mac-text-main); margin: 5px 0 0 0;">El cliente ya tiene la cuenta, solo debes verificar el pago y extender sus días${renewList.length > 1 ? ` (${renewList.length} seleccionadas)` : ''}.</p>
                        <div class="pedido-renew-plats-wrap">${chipsHtml}</div>
                    </div>
                `;
                btnAction = `<button class="btn-primary" style="width:100%; background:var(--mac-blue); border:none; padding:14px; font-size:14px; font-weight:bold;" onclick="window.aprobarRenovacionPedido('${pId}', '${pedido.clienteId}', '${safePlatCall}', ${pedido.precio})">
                    <i class='bx bx-check-shield'></i> Aprobar y Actualizar Fecha
                </button>`;
            } else {
                if (pedido.requiereInvitacion) {
                    dynamicControls = `
                        <p style="font-size: 13px; color: var(--mac-orange); font-weight: bold; margin-bottom:10px; background: rgba(255, 149, 0, 0.1); padding: 8px; border-radius: 6px;"><i class='bx bx-envelope'></i> Correo cliente: ${escapeDispatchHtml(pedido.clienteCorreo)}</p>
                        <label style="font-size: 11px; font-weight:bold; color:var(--mac-text-secondary);">¿En qué Matriz vas a guardar este registro?</label>
                        <div id="cuentas_container_${pId}" data-default-months="${parseInt(pedido.months, 10) || 1}">
                            <select class="select_matriz_${pId}" style="width:100%; margin-bottom:5px; padding:8px; border-radius:6px; background:var(--mac-surface); color:var(--mac-text-main); border:1px solid var(--mac-border);">
                                ${opcionesMatricesGlobal}
                            </select>
                            <input type="hidden" id="input_perfil_${pId}" value="Invitación">
                        </div>
                    `;
                    btnAction = `<button class="btn-primary" style="width:100%; background:var(--mac-green); border:none; padding:14px; font-size:14px; font-weight:bold;" onclick="window.aprobarVenta('${pId}', '${pedido.clienteNumero}', true, '${pedido.clienteCorreo || ''}', '${pedido.plataforma}', '${nombreCli.replace(/'/g, "\\'")}')">
                        <i class='bx bx-check-shield'></i> Aprobar y Entregar Automático
                    </button>`;
                } else {
                    const dispatchItems = buildDispatchItemsForOrder(pedido, stockRules);
                    const isComboOrder = dispatchItems.length > 1;
                    const usedPreselectIds = new Set();
                    const defaultMonths = parseInt(pedido.months || dispatchItems[0]?.months, 10) || 1;
                    let dispatchRowsHtml = '';

                    dispatchItems.forEach((itemDetail, idx) => {
                        const ruleBadge = formatDispatchRuleBadge(itemDetail);
                        const allMatching = findMatchingInventoryAccounts(itemDetail, inventarioLimpio);
                        const preselected = allMatching.find(acc => !usedPreselectIds.has(acc.id)) || null;
                        if (preselected) usedPreselectIds.add(preselected.id);

                        const { html: selectOptionsHtml } = buildRuleSelectOptionsHtml(
                            itemDetail,
                            inventarioLimpio,
                            preselected ? preselected.id : ''
                        );

                        let statusPillHtml = '';
                        let missingAlertHtml = '';
                        if (preselected) {
                            statusPillHtml = `<span class="dispatch-match-pill is-ready"><i class='bx bx-check-circle'></i> Auto (${allMatching.length} disp.)</span>`;
                        } else if (allMatching.length === 0) {
                            statusPillHtml = `<span class="dispatch-match-pill is-missing"><i class='bx bx-error-circle'></i> Sin stock</span>`;
                            missingAlertHtml = `
                                <div class="dispatch-missing-alert">
                                    <i class='bx bx-error-circle'></i>
                                    <span>Sin cuentas libres en inventario para <b>${escapeDispatchHtml(ruleBadge)}</b>. Puedes elegir otra cuenta manualmente.</span>
                                </div>
                            `;
                        } else {
                            statusPillHtml = `<span class="dispatch-match-pill is-missing"><i class='bx bx-error-circle'></i> Stock repetido</span>`;
                            missingAlertHtml = `
                                <div class="dispatch-missing-alert">
                                    <i class='bx bx-error-circle'></i>
                                    <span>Solo hay ${allMatching.length} cuenta(s) libre(s) para <b>${escapeDispatchHtml(ruleBadge)}</b> y ya se asignó arriba. Agrega otra o elige manualmente.</span>
                                </div>
                            `;
                        }

                        const itemTitle = isComboOrder
                            ? `Ítem ${idx + 1}: ${itemDetail.platform || itemDetail.basePlatform}`
                            : `${itemDetail.platform || itemDetail.basePlatform}`;

                        dispatchRowsHtml += `
                            <div class="dispatch-item-box">
                                <div class="dispatch-item-header">
                                    <div class="dispatch-item-title-wrap">
                                        <span class="dispatch-item-title">${escapeDispatchHtml(itemTitle)}</span>
                                        <span class="dispatch-rule-badge">${escapeDispatchHtml(ruleBadge)}</span>
                                    </div>
                                    ${statusPillHtml}
                                </div>
                                <select class="select_acc_${pId} dispatch-select" data-item-index="${idx}">
                                    ${selectOptionsHtml}
                                </select>
                                ${missingAlertHtml}
                            </div>
                        `;
                    });

                    dynamicControls = `
                        <label style="font-size: 11px; font-weight:bold; color:var(--mac-text-secondary);">
                            ${isComboOrder ? `Despacho del Combo (${dispatchItems.length} cuentas):` : 'Cuenta asignada según regla de stock:'}
                        </label>
                        <div id="cuentas_container_${pId}" class="dispatch-items-container" data-default-months="${defaultMonths}">
                            ${dispatchRowsHtml}
                        </div>
                        <button type="button" class="action-btn dispatch-add-extra-btn" onclick="window.addSelectToPedido('${pId}')">
                            + Añadir otra cuenta al despacho
                        </button>
                    `;
                    btnAction = `<button class="btn-primary" style="width:100%; background:var(--mac-green); border:none; padding:14px; font-size:14px; font-weight:bold;" onclick="window.aprobarVenta('${pId}', '${pedido.clienteNumero}', false, '', '${pedido.plataforma}', '${nombreCli.replace(/'/g, "\\'")}')">
                        <i class='bx bx-check-shield'></i> Aprobar y Entregar Automático
                    </button>`;
                }
            }

            let autoApprovedBannerHtml = '';
            if (pedido.ocrAutoApproved === true || pedido.ocrAutoMessage) {
                const defaultAutoMsg = pedido.tipo === 'renovacion'
                    ? 'Se aprobó automáticamente la renovación, revisa si te llegó el pago.'
                    : 'Se aprobó automáticamente la venta, revisa si te llegó el pago.';
                const autoMsgText = pedido.ocrAutoMessage || defaultAutoMsg;
                autoApprovedBannerHtml = `
                    <div class="pedido-auto-approved-banner">
                        <i class='bx bx-check-shield'></i>
                        <div class="pedido-auto-approved-text">
                            <strong>Auto-aprobado con OCR</strong>
                            <span>${escapeDispatchHtml(autoMsgText)}</span>
                        </div>
                    </div>
                `;
            }

            let ocrBadgeHtml = '';
            if (pedido.ocrData && pedido.ocrData.semaforo) {
                const sem = pedido.ocrData.semaforo;
                if (sem === 'VERDE') {
                    const opTxt = pedido.ocrData.nroOperacion ? `Op: ${window.escapeOcrHtml(pedido.ocrData.nroOperacion)}` : 'Op: -';
                    const montoTxt = (pedido.ocrData.montoLeido !== null && pedido.ocrData.montoLeido !== undefined)
                        ? `${globalCurrency}${Number(pedido.ocrData.montoLeido).toFixed(2)}`
                        : '-';
                    ocrBadgeHtml = `<div style="margin-top: 6px; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; background: rgba(52, 199, 89, 0.14); border: 1px solid rgba(52, 199, 89, 0.4); color: var(--mac-green, #34C759); font-size: 11.5px; font-weight: 700;">✅ OCR Verificado <span style="font-weight: 600;">· ${opTxt} · Monto: ${montoTxt}</span></div>`;
                } else if (sem === 'AMARILLO') {
                    const motivoTxt = window.escapeOcrHtml(pedido.ocrData.motivoAlerta || 'Verificar captura manualmente');
                    ocrBadgeHtml = `<div style="margin-top: 6px; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; background: rgba(255, 149, 0, 0.14); border: 1px solid rgba(255, 149, 0, 0.4); color: var(--mac-orange, #FF9500); font-size: 11.5px; font-weight: 700;">⚠️ Revisión Manual OCR <span style="font-weight: 500; color: var(--mac-text-main);">(${motivoTxt})</span></div>`;
                } else if (sem === 'ROJO') {
                    const motivoTxt = pedido.ocrData.motivoAlerta ? ` (${window.escapeOcrHtml(pedido.ocrData.motivoAlerta)})` : '';
                    ocrBadgeHtml = `<div style="margin-top: 6px; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; background: rgba(255, 59, 48, 0.14); border: 1px solid rgba(255, 59, 48, 0.4); color: var(--mac-red, #FF3B30); font-size: 11.5px; font-weight: 700;">🚫 Alerta OCR<span style="font-weight: 500;">${motivoTxt}</span></div>`;
                }
            }

            const div = document.createElement('div');
            div.className = "pedido-card-grid";
            div.style.cssText = "background:var(--mac-surface); padding:20px; border-radius:14px; border:1px solid var(--mac-border); box-shadow:0 2px 8px rgba(0,0,0,0.04); display:grid; grid-template-columns: 200px 1fr; gap:20px; align-items:start;";
            div.innerHTML = `
                <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; background:var(--mac-gray); padding:12px; border-radius:10px; border:1px solid var(--mac-border); height:100%; box-sizing:border-box;">
                    <span style="font-size:11px; font-weight:700; color:var(--mac-text-secondary); margin-bottom:8px; text-transform:uppercase; letter-spacing:0.04em;">Comprobante</span>
                    <a href="${pedido.comprobanteUrl}" target="_blank" style="display:block; width:100%; text-align:center;">
                        <img src="${pedido.comprobanteUrl}" style="max-width:100%; max-height:220px; width:auto; height:auto; border-radius:8px; object-fit:contain; border:1px solid var(--mac-border); box-shadow:0 2px 6px rgba(0,0,0,0.08); transition:transform 0.2s;" onmouseover="this.style.transform='scale(1.03)'" onmouseout="this.style.transform='scale(1)'">
                    </a>
                    <span style="font-size:11px; color:var(--mac-blue); margin-top:8px; font-weight:600;"><i class='bx bx-zoom-in'></i> Ver completo</span>
                </div>
                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid var(--mac-border); padding-bottom:10px;">
                        <div>
                            <strong style="color:var(--mac-blue); font-size:17px; font-weight:700;"><i class='bx bx-cart-add'></i> ${pedido.plataforma}</strong>
                            <div style="color:var(--mac-text-main); font-size:13.5px; font-weight:600; margin-top:2px;">👤 ${nombreCli} &nbsp;|&nbsp; 📞 ${pedido.clienteNumero}</div>
                            <div style="font-size:12.5px; color:var(--mac-text-secondary); margin-top:4px;">Tipo: <b>${pedido.tipo.toUpperCase()}</b> &nbsp;|&nbsp; Cobrado: <b style="color:var(--mac-green); font-size:14px; font-variant-numeric:tabular-nums;">${globalCurrency}${Number(pedido.precio || 0).toFixed(2)}</b></div>
                            ${ocrBadgeHtml}
                        </div>
                        <button class="action-btn btn-del" onclick="window.rechazarPedido('${pId}')" title="Rechazar y borrar"><i class='bx bx-trash'></i></button>
                    </div>
                    ${autoApprovedBannerHtml}
                    ${dynamicControls}
                    <div>
                        <label style="font-size:11px; font-weight:bold; color:var(--mac-text-secondary); display:block; margin-bottom:4px;">Precio Final Cobrado:</label>
                        <input type="number" id="precio_venta_${pId}" placeholder="Confirma Precio Total Cobrado" value="${pedido.precio}" style="width:100%; padding:10px 14px; border-radius:8px; background:var(--mac-input-bg); color:var(--mac-text-main); border:1px solid var(--mac-border); font-weight:bold; font-variant-numeric:tabular-nums;">
                    </div>
                    <div style="margin-top:4px;">
                        ${btnAction}
                    </div>
                </div>
            `;
            list.appendChild(div);
        });
    } catch (e) {
        if (isFirestorePermissionError(e)) {
            list.innerHTML = buildPlanRequiredNoticeHtml("🔒 Aún no tienes un plan activo para ver pedidos reales aquí. Activa tu Plan Básico o PRO para gestionar ventas en vivo.");
        } else {
            list.innerHTML = `<p style="color:var(--mac-red); text-align:center;">Error al cargar pedidos: ${e.message}</p>`;
        }
    }
};

window.addSelectToPedido = (pId) => {
    const container = document.getElementById(`cuentas_container_${pId}`);
    if (!container) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'dispatch-extra-row';
    wrapper.innerHTML = `
        <select class="select_acc_${pId} dispatch-select">
            ${window.opcionesCuentasGlobal}
        </select>
        <button type="button" class="dispatch-remove-extra-btn" title="Quitar cuenta adicional" onclick="this.parentElement.remove()">
            <i class='bx bx-x'></i>
        </button>
    `;
    container.appendChild(wrapper);
};

// 2. Confirmar pago revisado de pedido auto-aprobado por OCR (quitar de pendientes)
window.confirmarRevisionPagoAuto = async (pedidoId) => {
    try {
        await updateDoc(doc(db, "pedidos", pedidoId), {
            estado: "aprobado",
            ocrPagoRevisadoAt: new Date().toISOString()
        });
        window.playAgcSound('sale');
        window.showNotification("✅ Pago confirmado y pedido movido de pendientes.");
        await window.openPedidosModal();
        if (typeof window.updatePendingOrdersBellBadge === 'function') {
            window.updatePendingOrdersBellBadge();
        }
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};

// 3. Rechazar (Eliminar el ticket)
window.rechazarPedido = async (pedidoId) => {
    if (!confirm("¿Seguro que deseas rechazar y borrar este comprobante? No se enviará nada al cliente.")) return;
    try {
        await deleteDoc(doc(db, "pedidos", pedidoId));
        window.showNotification("🚫 Solicitud rechazada");
        await window.openPedidosModal();
        if (typeof window.updatePendingOrdersBellBadge === 'function') {
            window.updatePendingOrdersBellBadge();
        }
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};

// Helper para alternar el Modo de Entrega en el modal de Aprobar Venta
window.selectDeliveryModeSwal = (mode) => {
    window._selectedDeliveryMode = mode;
    const modes = ['credenciales', 'portal', 'ambos'];
    modes.forEach(m => {
        const btn = document.getElementById(`btn-deliv-mode-${m}`);
        if (!btn) return;
        const isActive = (m === mode);
        btn.style.border = isActive ? '2px solid var(--mac-blue)' : '1px solid var(--mac-border)';
        btn.style.background = isActive ? 'rgba(0, 122, 255, 0.14)' : 'var(--mac-surface)';
        btn.style.color = isActive ? 'var(--mac-text-main)' : 'var(--mac-text-secondary)';
    });

    const chkContainer = document.getElementById('swal-credenciales-box');
    const portalNotice = document.getElementById('swal-portal-notice');
    if (chkContainer) {
        chkContainer.style.display = (mode === 'portal') ? 'none' : 'block';
    }
    if (portalNotice) {
        portalNotice.style.display = (mode === 'portal' || mode === 'ambos') ? 'block' : 'none';
    }
};

// 3. Aprobar y Liberar Cuenta(s) (SISTEMA DE COMBOS)
window.aprobarVenta = async (pedidoId, numeroCliente, requiereInvitacion, clienteCorreo, plataforma, nombreCliente = "Cliente Nuevo") => {
    let cuentasIds = [];
    let matrizId = null;
    let perfilMatriz = '';

    // Validar según el tipo de pedido
    if (requiereInvitacion) {
        matrizId = document.querySelector(`.select_matriz_${pedidoId}`).value;
        if (!matrizId) return window.showNotification("⚠️ Selecciona la Cuenta Matriz donde registrarás al cliente.");
        perfilMatriz = document.getElementById(`input_perfil_${pedidoId}`).value.trim();
    } else {
        const selects = document.querySelectorAll(`.select_acc_${pedidoId}`);
        cuentasIds = Array.from(selects).map(s => s.value).filter(val => val !== "");
        if (cuentasIds.length === 0) return window.showNotification("⚠️ Debes seleccionar al menos una cuenta del inventario para entregar.");
        if (new Set(cuentasIds).size !== cuentasIds.length) {
            return window.showNotification("⚠️ Seleccionaste la misma cuenta más de una vez en este despacho. Elige una cuenta distinta por ítem.");
        }
    }

    const defaultMonths = parseInt(document.getElementById(`cuentas_container_${pedidoId}`)?.dataset?.defaultMonths, 10) || 1;
    const precioTotal = parseFloat(document.getElementById(`precio_venta_${pedidoId}`).value) || 0;
    window._selectedDeliveryMode = 'credenciales';
    const displayCreds = requiereInvitacion ? 'none' : 'flex';

    // 🔥 VENTANA UNIFICADA CON MODO DE ENTREGA (CREDENCIALES / PORTAL WEB / AMBOS)
    const confirmacion = await Swal.fire({
        title: 'Configurar Entrega',
        html: `
            <div style="text-align: left; display: flex; flex-direction: column; gap: 14px;">
                
                <!-- BLOQUE 1: Meses (Todo en una fila) -->
                <div style="background: var(--mac-bg); padding: 12px 15px; border-radius: 12px; border: 1px dashed var(--mac-border); display: flex; justify-content: space-between; align-items: center; gap: 10px;">
                    <label style="font-size: 13px; font-weight: bold; color: var(--mac-text-main); margin: 0;">¿Por cuántos meses pagó?</label>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <input type="number" id="swal-meses-venta" value="${defaultMonths}" min="1" style="width: 55px; text-align: center; font-size: 16px; font-weight: bold; padding: 6px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-main); outline: none;">
                        <span style="font-size: 13px; color: var(--mac-text-secondary); font-weight: bold;">Mes(es)</span>
                    </div>
                </div>

                <!-- BLOQUE 2: Selector de Modo de Entrega por WhatsApp -->
                <div style="background: var(--mac-bg); padding: 14px; border-radius: 12px; border: 1px solid var(--mac-border);">
                    <label style="font-size: 12px; font-weight: 700; color: var(--mac-text-secondary); text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 10px; display: block;">Modo de Entrega por WhatsApp:</label>
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        <button type="button" id="btn-deliv-mode-credenciales" onclick="window.selectDeliveryModeSwal('credenciales')"
                            style="width: 100%; margin: 0; padding: 10px 12px; border-radius: 10px; border: 2px solid var(--mac-blue); background: rgba(0, 122, 255, 0.14); color: var(--mac-text-main); font-size: 13px; font-weight: 700; text-align: left; cursor: pointer; transition: all 0.2s;">
                            🔑 Enviar Credenciales Directas
                        </button>
                        <button type="button" id="btn-deliv-mode-portal" onclick="window.selectDeliveryModeSwal('portal')"
                            style="width: 100%; margin: 0; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-secondary); font-size: 13px; font-weight: 700; text-align: left; cursor: pointer; transition: all 0.2s;">
                            🌐 Enviar Acceso al Portal Web + Código
                        </button>
                        <button type="button" id="btn-deliv-mode-ambos" onclick="window.selectDeliveryModeSwal('ambos')"
                            style="width: 100%; margin: 0; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-secondary); font-size: 13px; font-weight: 700; text-align: left; cursor: pointer; transition: all 0.2s;">
                            🚀 Enviar Ambos (Credenciales + Portal Web)
                        </button>
                    </div>
                </div>
                
                <!-- BLOQUE 3: Datos a enviar (Tarjetas Premium) -->
                <div id="swal-credenciales-box" style="background: var(--mac-bg); padding: 14px; border-radius: 12px; border: 1px dashed var(--mac-border);">
                    <label style="font-size: 13px; font-weight: bold; color: var(--mac-text-main); margin-bottom: 10px; display: block;">¿Qué credenciales deseas incluir?</label>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                        <label onclick="window.toggleSwalChk(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                            <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">📧 Correo</span>
                            <input type="checkbox" id="chk-correo" checked style="display:none;">
                            <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                        </label>
                        
                        <label onclick="window.toggleSwalChk(this)" style="display:${displayCreds}; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                            <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">🔑 Clave</span>
                            <input type="checkbox" id="chk-pass" checked style="display:none;">
                            <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                        </label>
                        
                        <label onclick="window.toggleSwalChk(this)" style="display:${displayCreds}; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                            <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">👤 N° Perfil</span>
                            <input type="checkbox" id="chk-perfil" checked style="display:none;">
                            <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                        </label>
                        
                        <label onclick="window.toggleSwalChk(this)" style="display:${displayCreds}; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                            <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">📌 PIN</span>
                            <input type="checkbox" id="chk-pin" checked style="display:none;">
                            <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                        </label>
                    </div>
                    
                    <p style="font-size: 10px; color: var(--mac-text-secondary); margin: 10px 0 0 0; line-height: 1.3;">* El sistema siempre guardará todos los datos completos en tu panel por seguridad.</p>
                </div>

                <!-- Aviso de Portal Web -->
                <div id="swal-portal-notice" style="display: none; background: rgba(94, 92, 230, 0.1); border: 1px solid rgba(94, 92, 230, 0.35); padding: 12px; border-radius: 10px; font-size: 12px; color: var(--mac-text-main); line-height: 1.45;">
                    🌐 <b>Entrega con Portal Web:</b> Se enviará tu plantilla personalizada de Portal Web con el link directo y su <b>Código Web</b> para consultar accesos y dejar reseñas.
                </div>
            </div>
        `,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: '<i class="bx bx-send"></i> Aprobar y Enviar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#34C759',
        cancelButtonColor: '#FF3B30',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
        preConfirm: () => {
            return {
                meses: parseInt(document.getElementById('swal-meses-venta').value) || 1,
                deliveryMode: window._selectedDeliveryMode || 'credenciales',
                sendCorreo: document.getElementById('chk-correo')?.checked || false,
                sendPass: requiereInvitacion ? false : (document.getElementById('chk-pass')?.checked || false),
                sendPerfil: requiereInvitacion ? false : (document.getElementById('chk-perfil')?.checked || false),
                sendPin: requiereInvitacion ? false : (document.getElementById('chk-pin')?.checked || false)
            };
        }
    });

    if (!confirmacion.isConfirmed) return;
    const mesesContratados = confirmacion.value.meses;
    const opcEnvio = confirmacion.value;
    const deliveryMode = opcEnvio.deliveryMode || 'credenciales';

    try {
        window.showNotification("⏳ Procesando entrega...");

        let stock = [...(currentUserData.inventory || [])];
        let cuentasEntregar = [];

        // Calcular fecha
        const h = new Date();
        h.setDate(h.getDate() + (mesesContratados * 30));
        const dateFirebase = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
        const dateWhatsApp = h.toLocaleDateString('es-ES');

        const numeroLimpio = numeroCliente.replace(/[^\d]/g, '');
        const numeroBonito = "+" + numeroLimpio;
        const rulesDB = currentUserData.platformRules || {};

        // Generar o reutilizar portalCode para este número
        let generatedPortalCode = Math.random().toString(36).substring(2, 6).toUpperCase();
        const existingClientWithPhone = clients.find(c => (c.phone ? c.phone.replace(/[^\d]/g, '') : '') === numeroLimpio);
        if (existingClientWithPhone && existingClientWithPhone.portalCode) {
            generatedPortalCode = existingClientWithPhone.portalCode;
        }

        const finalClientName = (nombreCliente && nombreCliente.trim()) ? nombreCliente.trim() : "Cliente Nuevo";

        let primerClienteId = null;
        let textoCredenciales = "";
        let textoFinal = "";
        let plataformasEntregadasStr = plataforma;

        if (requiereInvitacion) {
            // Verificar si el cupo/perfil en la matriz de invitación ya está ocupado antes de asignar
            if (matrizId) {
                const { masterMap: ordMatMap, activeClients: ordActiveClients } = await fetchMasterAccountsAndActiveClients();
                const ordMatObj = ordMatMap[matrizId];
                if (ordMatObj) {
                    const invConflict = findMatrixSeatOrProfileConflict({
                        masterId: matrizId,
                        masterData: ordMatObj,
                        requestedProfile: perfilMatriz || 'Invitación',
                        isFullSale: false,
                        excludeClientId: null,
                        activeClients: ordActiveClients
                    });
                    if (invConflict.isConflict) {
                        const evictInv = await window.confirmAndEvictOccupiedMatrixConflicts([invConflict]);
                        if (!evictInv.confirmed) return;
                    }
                }
            }

            // LÓGICA DE INVITACIÓN DIRECTA
            const rulesText = getPlatformUsageRule(rulesDB, plataforma, "");
            const multiAcc = {};
            multiAcc[plataforma] = window.getDefaultAccData();
            multiAcc[plataforma].email = clienteCorreo;
            multiAcc[plataforma].profile = perfilMatriz;
            multiAcc[plataforma].months = mesesContratados;
            multiAcc[plataforma].masterAccountId = matrizId;
            multiAcc[plataforma].saleType = 'Perfil';

            const nuevoClienteObj = {
                userId: currentUser.uid,
                name: finalClientName,
                phone: numeroBonito,
                platform: plataforma,
                accountSaleType: 'Perfil',
                accountEmail: clienteCorreo,
                accountPassword: "",
                accountPin: "",
                accountProfile: perfilMatriz,
                accountUnits: 1,
                accountMonths: mesesContratados,
                cost: 0,
                price: precioTotal,
                date: dateFirebase,
                linkedMasterId: matrizId,
                multiAccounts: multiAcc,
                portalCode: generatedPortalCode,
                archived: false,
                color: macPalette[Math.floor(Math.random() * macPalette.length)]
            };

            const docRef = await addDoc(collection(db, "clients"), nuevoClienteObj);
            primerClienteId = docRef.id;
            clients.unshift({ id: docRef.id, ...nuevoClienteObj });

            if (matrizId) {
                try {
                    const matSnap = await getDoc(doc(db, "masterAccounts", matrizId));
                    if (matSnap.exists()) {
                        const matInfo = matSnap.data() || {};
                        const occupiedNow = clients.filter(cl => !cl.archived && (
                            cl.linkedMasterId === matrizId
                            || (cl.multiAccounts && Object.values(cl.multiAccounts).some(a => a?.masterAccountId === matrizId))
                        )).length;
                        const isFullNow = occupiedNow >= (parseInt(matInfo.maxProfiles, 10) || 1);
                        await window.removeOccupiedMatrixProfilesFromInventory(
                            matInfo.platform || plataforma,
                            matInfo.email || '',
                            isFullNow ? 'all' : perfilMatriz,
                            { masterId: matrizId }
                        );
                    }
                } catch (_) { }
            }

            let reglasStr = rulesText ? `\n⚠️ *Reglas:* ${rulesText}` : "";
            textoCredenciales = `🎉 *¡Gracias por tu compra!*\n\nLa invitación de *${plataforma}* ha sido enviada con éxito a tu correo: *${clienteCorreo}*.\n\n📅 *Vence el:* ${dateWhatsApp}${reglasStr}\n\n¡Revisa tu bandeja de entrada y acepta la invitación para empezar a disfrutar del servicio! 🍿`;

        } else {
            // LÓGICA TRADICIONAL (INVENTARIO)
            for (let id of cuentasIds) {
                const acc = stock.find(c => c.id === id);
                if (!acc) return window.showNotification("Error: Una cuenta ya no está en stock.");
                cuentasEntregar.push(acc);
            }

            plataformasEntregadasStr = cuentasEntregar.map(c => c.platform).join(', ');
            const multiAccCombo = {};
            let primeraMatrizId = null;

            // Verificar si alguna cuenta a entregar pertenece a una Cuenta Matriz con ese perfil ya ocupado
            const { masterMap: delivMatMap, masterList: delivMatList, activeClients: delivActiveClients } = await fetchMasterAccountsAndActiveClients();
            const delivConflicts = [];

            for (let cuenta of cuentasEntregar) {
                let matrizAsignada = cuenta.masterAccountId && delivMatMap[cuenta.masterAccountId] ? cuenta.masterAccountId : null;
                if (!matrizAsignada && cuenta.email) {
                    const foundMat = delivMatList.find(m =>
                        normalizeEmailForInventorySync(m.email) === normalizeEmailForInventorySync(cuenta.email)
                        && accountsSharePlatformForInventory(m.platform, cuenta.platform)
                    );
                    if (foundMat) matrizAsignada = foundMat.id;
                }
                if (!primeraMatrizId && matrizAsignada) primeraMatrizId = matrizAsignada;

                const saleTypeVal = cuenta.type === 'Completa' ? 'Cuenta Completa' : 'Perfil';
                const profileVal = cuenta.profile || "1";
                const pinVal = cuenta.pin || "N/A";

                if (matrizAsignada && delivMatMap[matrizAsignada]) {
                    const cfl = findMatrixSeatOrProfileConflict({
                        masterId: matrizAsignada,
                        masterData: delivMatMap[matrizAsignada],
                        requestedProfile: profileVal,
                        isFullSale: saleTypeVal === 'Cuenta Completa',
                        excludeClientId: null,
                        activeClients: delivActiveClients
                    });
                    if (cfl.isConflict) delivConflicts.push(cfl);
                }

                let multiPlatKey = getBasePlatformName(cuenta.platform) || cuenta.platform;
                if (multiAccCombo[multiPlatKey]) {
                    let suffixIdx = 2;
                    while (multiAccCombo[`${multiPlatKey} (${suffixIdx})`]) suffixIdx++;
                    multiPlatKey = `${multiPlatKey} (${suffixIdx})`;
                }

                multiAccCombo[multiPlatKey] = {
                    ...window.getDefaultAccData(),
                    email: cuenta.email || '',
                    password: cuenta.pass || '',
                    profile: profileVal,
                    pin: pinVal,
                    saleType: saleTypeVal,
                    units: 1,
                    months: mesesContratados,
                    masterAccountId: matrizAsignada,
                    inventoryId: cuenta.id
                };

                cuenta.rules = getPlatformUsageRule(rulesDB, cuenta.platform, "Uso personal, no modificar los datos de acceso.");
            }
            plataformasEntregadasStr = Object.keys(multiAccCombo).join(', ');

            if (delivConflicts.length > 0) {
                const evictDeliv = await window.confirmAndEvictOccupiedMatrixConflicts(delivConflicts);
                if (!evictDeliv.confirmed) return;
            }

            stock = deductDeliveredAccountsFromStock(stock, cuentasEntregar);

            // Creamos UN SOLO cliente con todas las plataformas del combo
            const cuentaPrincipal = cuentasEntregar[0];
            const nuevoClienteObj = {
                userId: currentUser.uid,
                name: finalClientName,
                phone: numeroBonito,
                platform: plataformasEntregadasStr,
                accountSaleType: cuentaPrincipal.type === 'Completa' ? 'Cuenta Completa' : 'Perfil',
                accountEmail: cuentaPrincipal.email,
                accountPassword: cuentaPrincipal.pass,
                accountPin: cuentaPrincipal.pin || "N/A",
                accountProfile: cuentaPrincipal.profile || "1",
                accountUnits: 1,
                accountMonths: mesesContratados,
                cost: 0,
                price: precioTotal,
                date: dateFirebase,
                linkedMasterId: primeraMatrizId,
                multiAccounts: multiAccCombo,
                portalCode: generatedPortalCode,
                archived: false,
                color: macPalette[Math.floor(Math.random() * macPalette.length)]
            };

            const docRef = await addDoc(collection(db, "clients"), nuevoClienteObj);
            primerClienteId = docRef.id;
            clients.unshift({ id: docRef.id, ...nuevoClienteObj });

            await updateDoc(doc(db, "users", currentUser.uid), { inventory: stock });
            currentUserData.inventory = stock;
            window.renderInventory();
            if (document.getElementById('matricesSection')?.classList.contains('active-section') && typeof window.renderMasterAccounts === 'function') {
                window.renderMasterAccounts();
            }

            let bloqueCuentas = "";
            cuentasEntregar.forEach((c, index) => {
                bloqueCuentas += `\n🍿 *CUENTA ${index + 1}: ${c.platform}*\n`;
                if (opcEnvio.sendCorreo) bloqueCuentas += `📧 *Correo:* ${c.email}\n`;
                if (opcEnvio.sendPass) bloqueCuentas += `🔑 *Clave:* ${c.pass}\n`;
                if (opcEnvio.sendPerfil) bloqueCuentas += `👤 *Perfil:* ${c.profile || '1'}\n`;
                if (opcEnvio.sendPin) bloqueCuentas += `📌 *PIN:* ${c.pin || 'N/A'}\n`;
                bloqueCuentas += `⚠️ *Reglas:* ${c.rules}\n`;
            });

            let templateMsg = currentUserData.waDeliveryMessage || `🎉 *¡Gracias por tu compra!*\n\nAquí tienes los datos de tus cuentas:\n{bloqueCuentas}\n📅 *Vence el:* {fecha}\n\n¡Que disfrutes el contenido! 🍿`;

            // Verificamos si el usuario borró la variable {bloqueCuentas} de su plantilla
            if (!templateMsg.includes('{bloqueCuentas}')) {
                templateMsg = `🎉 *¡Gracias por tu compra!*\n\nAquí tienes los datos de tus cuentas:\n{bloqueCuentas}\n📅 *Vence el:* {fecha}\n\n¡Que disfrutes el contenido! 🍿`;
            }

            textoCredenciales = window.applyWaVariables(templateMsg, {
                nombre: finalClientName,
                plataforma: plataformasEntregadasStr,
                bloqueCuentas: bloqueCuentas,
                fecha: dateWhatsApp || '',
                precio: precioTotal ? Number(precioTotal).toFixed(2) : '',
                moneda: currentUserData.currency || globalCurrency || 'S/',
                correo: cuentasEntregar[0]?.email || '-',
                pass: cuentasEntregar[0]?.pass || '-',
                profile: cuentasEntregar[0]?.profile || '1',
                pin: cuentasEntregar[0]?.pin || 'N/A',
                reglas: cuentasEntregar[0]?.rules || '',
                numero: numeroBonito,
                codigo: generatedPortalCode
            });
        }

        // Construir bloque del Portal Web
        const basePortalMsg = currentUserData.waPortalMessage || defaultPortal;
        const textoPortal = window.applyWaVariables(basePortalMsg, {
            nombre: finalClientName,
            plataforma: plataformasEntregadasStr,
            fecha: dateWhatsApp || '',
            precio: precioTotal ? Number(precioTotal).toFixed(2) : '',
            moneda: currentUserData.currency || globalCurrency || 'S/',
            numero: numeroBonito,
            codigo: generatedPortalCode
        });

        if (deliveryMode === 'portal') {
            textoFinal = textoPortal;
        } else if (deliveryMode === 'ambos') {
            textoFinal = `${textoCredenciales}\n\n━━━━━━━━━━━━━━━━━━━━\n\n${textoPortal}`;
        } else {
            textoFinal = textoCredenciales;
        }

        await updateDoc(doc(db, "pedidos", pedidoId), { estado: "aprobado" });
        await window.upsertSellerContactListEntry(currentUser.uid, 'clientes', {
            jid: numeroLimpio ? `${numeroLimpio}@s.whatsapp.net` : '',
            phone: numeroBonito,
            name: finalClientName,
            source: 'pedido_aprobado'
        });
        window.playAgcSound('sale');
        if (typeof window.updatePendingOrdersBellBadge === 'function') {
            window.updatePendingOrdersBellBadge();
        }
        // --- NUEVO: ACTUALIZAR ESTADÍSTICAS DE LA TIENDA TRAS LA VENTA ---
        try {
            const newSalesCount = (currentUserData.storeSalesCount || 0) + 1;
            const newRevenue = (currentUserData.storeRevenue || 0) + precioTotal;
            await updateDoc(doc(db, "users", currentUser.uid), {
                storeSalesCount: newSalesCount,
                storeRevenue: newRevenue
            });
            currentUserData.storeSalesCount = newSalesCount;
            currentUserData.storeRevenue = newRevenue;
        } catch (errStoreStats) {
            console.error("Error actualizando stats de la tienda:", errStoreStats);
        }
        window.renderInventory();
        window.renderTable();

        const plan = (currentUserData.plan_actual || 'demo').toLowerCase();

        if (plan === 'pro' || plan === 'vip' || plan === 'elite') {
            const payloadEntrega = {
                distribuidorId: currentUser.uid,
                numeroCliente: numeroLimpio + '@s.whatsapp.net',
                cuentas: requiereInvitacion ? [{ platform: plataforma }] : cuentasEntregar,
                fechaVencimiento: dateWhatsApp,
                mensajeEntrega: textoFinal
            };

            fetch('https://bot.panelagc.com/api/entregar-cuenta', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payloadEntrega)
            }).catch(err => console.error("Error de red al contactar al bot:", err));

            Swal.fire({
                icon: 'success', title: '¡Venta Aprobada!',
                html: '<p style="color:var(--mac-text-secondary);">El Bot ya le está enviando la información al cliente.</p><p style="margin-top:10px; font-size:14px; font-weight:bold;">¿Deseas completar el nombre del cliente ahora?</p>',
                confirmButtonColor: '#34C759', confirmButtonText: 'Completar Datos', showCancelButton: true, cancelButtonText: 'Más Tarde',
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff', color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            }).then((result) => {
                if (result.isConfirmed && primerClienteId) {
                    window.closeModals(true); window.switchMainTab('clientes'); window.startEdit(primerClienteId);
                } else { window.openPedidosModal(); window.promptStoreReference(plataforma); }
            });

        } else {
            const waUrl = `https://wa.me/${numeroLimpio}?text=${encodeURIComponent(textoFinal)}`;
            window.open(waUrl, '_blank');

            Swal.fire({
                icon: 'success', title: '¡Venta Aprobada!',
                html: `<div style="margin-bottom:15px;"><a href="${waUrl}" target="_blank" style="display:inline-block; background:#25D366; color:white; padding:10px 15px; border-radius:8px; text-decoration:none; font-weight:bold;"><i class="bx bxl-whatsapp"></i> Reenviar Accesos (Clic Aquí)</a></div><p style="margin-top:10px; font-size:14px; font-weight:bold;">2. ¿Deseas completar el nombre del cliente ahora?</p>`,
                confirmButtonText: 'Completar Datos', confirmButtonColor: '#007AFF', showCancelButton: true, cancelButtonText: 'Más Tarde', allowOutsideClick: false,
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff', color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            }).then((result) => {
                if (result.isConfirmed && primerClienteId) {
                    window.closeModals(true); window.switchMainTab('clientes'); window.startEdit(primerClienteId);
                } else { window.openPedidosModal(); window.promptStoreReference(plataforma); }
            });
        }

    } catch (e) {
        console.error(e); window.showNotification("Error: " + e.message);
    }
};

window.aprobarRenovacionPedido = async (pedidoId, clientId, plataforma, precioVenta) => {
    let pedidoData = {};
    try {
        const pedSnap = await getDoc(doc(db, "pedidos", pedidoId));
        if (pedSnap.exists()) pedidoData = pedSnap.data() || {};
    } catch (errPed) {
        console.warn("No se pudo leer detalle de renovación:", errPed);
    }

    const platformsToRenew = (Array.isArray(pedidoData.platformsToRenew) && pedidoData.platformsToRenew.length > 0)
        ? pedidoData.platformsToRenew
        : [{ clientId, platform: plataforma }];
    const primaryClientId = platformsToRenew[0]?.clientId || clientId;
    const defaultRenewMonths = parseInt(pedidoData.months, 10) || 1;

    // 1. Buscamos primero en la memoria rápida
    let c = clients.find(x => x.id === primaryClientId);

    // 2. Si no está en la memoria rápida, lo buscamos directo en la Base de Datos
    if (!c) {
        try {
            const docSnap = await getDoc(doc(db, "clients", primaryClientId));
            if (docSnap.exists()) {
                c = { id: docSnap.id, ...docSnap.data() };
            }
        } catch (err) {
            console.error("Error buscando cliente en BD:", err);
        }
    }

    if (!c) return window.showNotification("Error: El cliente ya no existe en tu base.");

    const firstPlatName = platformsToRenew[0]?.platform || plataforma;
    const resolvedRenewAccKey = (c.multiAccounts && typeof c.multiAccounts === 'object')
        ? (Object.keys(c.multiAccounts).find(k => k.replace(/\s+/g, ' ').trim().toLowerCase() === String(firstPlatName || '').replace(/\s+/g, ' ').trim().toLowerCase())
            || Object.keys(c.multiAccounts).find(k => getBasePlatformName(k).toLowerCase() === getBasePlatformName(firstPlatName).toLowerCase()))
        : null;
    const firstAccDate = (resolvedRenewAccKey && c.multiAccounts?.[resolvedRenewAccKey]?.date) || c.date;
    let fechaAntigua = parseIsoYmdDate(firstAccDate);
    const antiguaFechaBonita = fechaAntigua.toLocaleDateString('es-ES');

    window.currentRenewType = 'mes';
    window.currentRenewBaseDate = fechaAntigua;

    // 🔥 FIX: 1. Función para actualizar los números en tiempo real al escribir
    window.updateRenewDates = () => {
        let meses = parseInt(document.getElementById('swal-renew-months').value) || 1;

        let dMes = new Date(window.currentRenewBaseDate);
        dMes.setMonth(dMes.getMonth() + meses);
        document.getElementById('date-mes').innerText = dMes.toLocaleDateString('es-ES');

        let d30 = new Date(window.currentRenewBaseDate);
        d30.setDate(d30.getDate() + (30 * meses));
        document.getElementById('date-30d').innerText = d30.toLocaleDateString('es-ES');
    };

    // 🔥 FIX: 2. Función para iluminar la tarjeta que el usuario seleccione
    window.selectRenewOpt = (type) => {
        window.currentRenewType = type;
        const cardMes = document.getElementById('optMesAMes');
        const card30d = document.getElementById('opt30Dias');

        if (type === 'mes') {
            cardMes.style.border = '2px solid var(--mac-blue)';
            cardMes.style.background = 'rgba(0, 122, 255, 0.15)';
            card30d.style.border = '1px solid var(--mac-border)';
            card30d.style.background = 'var(--mac-bg)';
        } else {
            card30d.style.border = '2px solid var(--mac-blue)';
            card30d.style.background = 'rgba(0, 122, 255, 0.15)';
            cardMes.style.border = '1px solid var(--mac-border)';
            cardMes.style.background = 'var(--mac-bg)';
        }
    };

    // 🔥 FIX: 3. Calculamos los valores iniciales
    let initMes = new Date(fechaAntigua); initMes.setMonth(initMes.getMonth() + defaultRenewMonths);
    let init30d = new Date(fechaAntigua); init30d.setDate(init30d.getDate() + (30 * defaultRenewMonths));

    const renewSummaryHtml = platformsToRenew.length > 1
        ? `<p style="font-size: 12.5px; color: var(--mac-blue); font-weight: 700; margin: 0 0 10px 0;">Plataformas elegidas: ${escapeDispatchHtml(platformsToRenew.map(p => p.platform).join(' + '))}</p>`
        : `<p style="font-size: 12.5px; color: var(--mac-blue); font-weight: 700; margin: 0 0 10px 0;">Plataforma: ${escapeDispatchHtml(firstPlatName)}</p>`;

    const { value: confirmacion } = await Swal.fire({
        title: '🔄 Configurar Renovación',
        html: `
            ${renewSummaryHtml}
            <p style="color: var(--mac-text-secondary); font-size: 14px; margin-bottom: 15px;">
                Vencimiento actual: <strong style="color: var(--mac-text-main);">${antiguaFechaBonita}</strong>
            </p>
            <div style="display:flex; align-items:center; justify-content:center; gap: 10px; margin-bottom: 20px;">
                <label style="font-size: 14px; font-weight: bold; color: var(--mac-text-main);">Renovar por:</label>
                <input type="number" id="swal-renew-months" value="${defaultRenewMonths}" min="1" max="99" oninput="window.updateRenewDates()" style="width: 60px; text-align: center; font-size: 18px; font-weight: bold; padding: 8px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-blue); outline: none;">
                <label style="font-size: 14px; font-weight: bold; color: var(--mac-text-main);">mes(es)</label>
            </div>
            <p style="font-size: 11px; color: var(--mac-text-secondary); font-weight: bold; text-transform: uppercase; margin-bottom: 10px;">Selecciona la modalidad de cálculo:</p>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                <div id="optMesAMes" onclick="window.selectRenewOpt('mes')" style="cursor: pointer; background: rgba(0, 122, 255, 0.15); padding: 15px 10px; border-radius: 12px; border: 2px solid var(--mac-blue); transition: 0.2s; display: flex; flex-direction: column; align-items: center;">
                    <span style="font-size: 12px; font-weight: bold; color: var(--mac-text-main); margin-bottom: 5px;">📆 Fecha a Fecha</span>
                    <strong id="date-mes" style="font-size: 16px; color: var(--mac-blue); margin-top: 8px;">${initMes.toLocaleDateString('es-ES')}</strong>
                </div>
                <div id="opt30Dias" onclick="window.selectRenewOpt('30d')" style="cursor: pointer; background: var(--mac-bg); padding: 15px 10px; border-radius: 12px; border: 1px solid var(--mac-border); transition: 0.2s; display: flex; flex-direction: column; align-items: center;">
                    <span style="font-size: 12px; font-weight: bold; color: var(--mac-text-main); margin-bottom: 5px;">🔢 30 Días Exactos</span>
                    <strong id="date-30d" style="font-size: 16px; color: var(--mac-blue); margin-top: 8px;">${init30d.toLocaleDateString('es-ES')}</strong>
                </div>
            </div>
        `,
        didOpen: () => { window.updateRenewDates(); },
        showCancelButton: true,
        confirmButtonColor: 'var(--mac-blue)',
        cancelButtonColor: 'var(--mac-gray)',
        confirmButtonText: 'Aprobar Renovación',
        cancelButtonText: '<span style="color:var(--mac-text-main)">Cancelar</span>',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
        preConfirm: () => {
            return {
                meses: parseInt(document.getElementById('swal-renew-months').value, 10) || 1,
                renewType: window.currentRenewType || 'mes'
            };
        }
    });

    if (confirmacion) {
        try {
            window.showNotification("⏳ Actualizando fecha...");

            // 1. Aplicamos renovación selectiva solo a las plataformas elegidas
            const resApply = await applySelectiveRenewalToClients({
                clientListCache: clients,
                platformsToRenew,
                fallbackClientId: primaryClientId,
                fallbackPlatform: plataforma,
                meses: confirmacion.meses,
                renewType: confirmacion.renewType
            });
            if (!resApply.ok) return window.showNotification("Error actualizando plataformas del cliente.");

            const nuevaFechaBonita = resApply.nuevaFechaBonita;
            const renewedPlatLabel = resApply.renewedPlatformLabel || plataforma;

            // 2. Desaparecemos el pedido
            await updateDoc(doc(db, "pedidos", pedidoId), { estado: "aprobado" });
            window.playAgcSound('renew');
            if (typeof window.updatePendingOrdersBellBadge === 'function') {
                window.updatePendingOrdersBellBadge();
            }

            // 3. Sumar ganancias a las estadísticas
            const precioTotalValidado = parseFloat(document.getElementById(`precio_venta_${pedidoId}`).value) || precioVenta;
            const newSalesCount = (currentUserData.storeSalesCount || 0) + 1;
            const newRevenue = (currentUserData.storeRevenue || 0) + precioTotalValidado;
            await updateDoc(doc(db, "users", currentUser.uid), {
                storeSalesCount: newSalesCount,
                storeRevenue: newRevenue
            });
            currentUserData.storeSalesCount = newSalesCount;
            currentUserData.storeRevenue = newRevenue;

            // 4. Preparamos el Mensaje
            const plan = (currentUserData.plan_actual || 'demo').toLowerCase();
            let baseMsg = currentUserData.waRenewMessage || defaultWaRenovacion;
            const cliUpdated = resApply.primaryClient;

            let finalMsg = window.applyWaVariables(baseMsg, {
                nombre: cliUpdated.name,
                plataforma: renewedPlatLabel,
                fecha: nuevaFechaBonita,
                precio: precioTotalValidado.toFixed(2),
                moneda: currentUserData.currency || globalCurrency || "S/",
                numero: cliUpdated.phone,
                codigo: cliUpdated.portalCode || 'N/A'
            });

            // 5. Enviar mensaje por bot o WA
            if (plan === 'pro' || plan === 'vip' || plan === 'elite') {
                fetch('https://bot.panelagc.com/api/confirmar-renovacion', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ distribuidorId: currentUser.uid, numeroCliente: cliUpdated.phone, plataforma: renewedPlatLabel, nuevaFecha: nuevaFechaBonita, mensajeRenovacion: finalMsg })
                });
                window.showNotification("✅ Renovación completada. El bot avisará al cliente.");
            } else {
                const numeroLimpio = cliUpdated.phone.replace(/[^\d]/g, '');
                window.open(`https://wa.me/${numeroLimpio}?text=${encodeURIComponent(finalMsg)}`, '_blank');
                window.showNotification("✅ Renovación completada en la BD.");
            }

            window.openPedidosModal(); // Refrescar modal
            loadUserClients(); // Refrescar tabla de fondo
        } catch (error) { window.showNotification("Error: " + error.message); }
    }
};

/* ========================================== MÓDULO DE CUENTAS MATRICES (ESTILO MATRIZ) ========================================== */
let variablesEnlaceMatriz = { masterId: null, profileNum: null };
let editingMasterId = null;
window.masterAlertShown = false;

// Ocultar o mostrar campos adicionales según el origen de la cuenta
window.toggleMatProviderFields = () => {
    const provider = document.getElementById('matProvider').value;
    const extFields = document.getElementById('externalProviderFields');
    if (extFields) {
        extFields.style.display = (provider === 'Proveedor Externo') ? 'flex' : 'none';
    }
};

window.toggleMatInviteFields = () => {
    const isInv = document.getElementById('matIsInvite')?.value === 'true';
    const passWrapper = document.getElementById('matPassWrapper');
    if (passWrapper) passWrapper.style.display = isInv ? 'none' : 'block';
};

// 1. ABRIR MODAL PARA NUEVA CUENTA
window.openNewMasterAccountModal = () => {
    editingMasterId = null;
    document.getElementById('matEmail').value = '';
    document.getElementById('matPass').value = '';
    window.resetSecretInputMask('matPass');
    document.getElementById('matProfiles').value = '5';
    document.getElementById('matCost').value = '0';
    document.getElementById('matProvider').value = 'Propia';
    document.getElementById('matExpiryDate').value = '';
    document.getElementById('matProviderName').value = '';
    if (document.getElementById('matIsInvite')) document.getElementById('matIsInvite').value = 'false';

    window.toggleMatProviderFields();
    window.toggleMatInviteFields();
    document.querySelector('#masterAccountModal h3').innerHTML = "<i class='bx bx-plus-circle'></i> Nueva Cuenta Matriz";
    document.getElementById('masterAccountModal').style.display = 'flex';
};

// 2. ABRIR MODAL PARA EDITAR
window.editMasterAccount = (id, platform, email, pass, maxProfiles, cost, provider, expiryDate, providerName, isInvite = false) => {
    editingMasterId = id;

    document.getElementById('matPlatform').value = platform;
    document.getElementById('matEmail').value = email;
    document.getElementById('matPass').value = pass;
    window.resetSecretInputMask('matPass');
    document.getElementById('matProfiles').value = maxProfiles;
    document.getElementById('matCost').value = cost;
    document.getElementById('matProvider').value = provider;
    document.getElementById('matExpiryDate').value = expiryDate || '';
    document.getElementById('matProviderName').value = providerName || '';
    if (document.getElementById('matIsInvite')) {
        document.getElementById('matIsInvite').value = (isInvite === true || isInvite === 'true') ? 'true' : 'false';
    }

    window.toggleMatProviderFields();
    window.toggleMatInviteFields();
    document.querySelector('#masterAccountModal h3').innerHTML = "<i class='bx bx-edit'></i> Editar Cuenta Matriz";
    document.getElementById('masterAccountModal').style.display = 'flex';
};

// 3. ELIMINAR CUENTA MATRIZ (CON LIMPIEZA TOTAL DE STOCK FANTASMA)
window.deleteMasterAccount = async (id) => {
    Swal.fire({
        title: '¿Eliminar Cuenta Matriz?',
        text: "Los clientes vinculados no se borrarán, pero perderán su enlace a esta cuenta y se limpiarán sus perfiles libres del inventario.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#FF3B30',
        confirmButtonText: 'Eliminar Matriz',
        cancelButtonText: '<span style="color:var(--mac-text-main)">Cancelar</span>',
        cancelButtonColor: 'var(--mac-gray)',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    }).then(async (result) => {
        if (result.isConfirmed) {
            try {
                // 1. Obtener datos de la matriz antes de eliminarla
                const matDocSnap = await getDoc(doc(db, "masterAccounts", id));
                if (matDocSnap.exists()) {
                    const matData = matDocSnap.data();
                    const matEmail = (matData.email || '').trim().toLowerCase();
                    const matPlatform = (matData.platform || '').trim().toLowerCase();

                    if (matEmail && matPlatform && Array.isArray(currentUserData.inventory)) {
                        const prevLen = currentUserData.inventory.length;
                        const nuevoStock = currentUserData.inventory.filter(item => {
                            const itemEmail = (item.email || '').trim().toLowerCase();
                            const itemPlatform = (item.platform || '').trim().toLowerCase();
                            return !(itemEmail === matEmail && itemPlatform === matPlatform);
                        });

                        if (nuevoStock.length !== prevLen) {
                            await updateDoc(doc(db, "users", currentUser.uid), { inventory: nuevoStock });
                            currentUserData.inventory = nuevoStock;
                            if (typeof window.renderInventory === 'function') window.renderInventory();
                        }
                    }
                }

                // 2. Eliminar documento de la matriz
                await deleteDoc(doc(db, "masterAccounts", id));
                window.showNotification("🗑️ Cuenta Matriz y stock asociado eliminados");
                window.renderMasterAccounts();
            } catch (e) { window.showNotification("Error: " + e.message); }
        }
    });
};

// 4. GUARDAR (CREAR O ACTUALIZAR), SINCRONIZAR Y AVISAR POR BOT
window.saveMasterAccount = async () => {
    const platform = document.getElementById('matPlatform').value;
    const email = document.getElementById('matEmail').value.trim();
    const isInvite = document.getElementById('matIsInvite') ? (document.getElementById('matIsInvite').value === 'true') : false;
    let pass = document.getElementById('matPass').value.trim();
    if (isInvite && !pass) pass = 'N/A';
    const maxProfiles = parseInt(document.getElementById('matProfiles').value) || 5;
    const cost = parseFloat(document.getElementById('matCost').value) || 0;
    const provider = document.getElementById('matProvider').value;
    const expiryDate = provider === 'Proveedor Externo' ? document.getElementById('matExpiryDate').value : '';
    const providerName = provider === 'Proveedor Externo' ? document.getElementById('matProviderName').value.trim() : '';

    if (!email || !pass) return window.showNotification("⚠️ Escribe el correo y clave de la cuenta.");

    try {
        const plan = (currentUserData.plan_actual || 'demo').toLowerCase();

        if (!editingMasterId) {
            const qMatCount = query(collection(db, "masterAccounts"), where("userId", "==", currentUser.uid));
            const snapMatCount = await getDocs(qMatCount);
            if (snapMatCount.size >= 20 && plan === 'basico') {
                return window.showNotification("⚠️ El Plan Básico te permite hasta 20 Cuentas Matrices. Actualiza a PRO para ilimitadas.");
            }
        }

        if (editingMasterId) {
            // 0. Leer datos previos de esta Cuenta Matriz para comparar cambios reales y coincidencias exactas
            const prevMatSnap = await getDoc(doc(db, "masterAccounts", editingMasterId));
            const prevMat = prevMatSnap.exists() ? prevMatSnap.data() : {};
            const prevEmail = String(prevMat.email || '').trim();
            const prevPass = String(prevMat.pass || '').trim();
            const prevPlat = String(prevMat.platform || platform || '').trim();

            const normStr = (v) => String(v || '').trim().toLowerCase();
            const targetPlatNorm = normStr(platform || prevPlat);
            const prevEmailNorm = normStr(prevEmail);
            const newEmailNorm = normStr(email);
            const credentialsChangedOnMaster = (prevEmail !== email) || (prevPass !== pass);

            // 1. Filtrar ÚNICAMENTE los clientes reales de ESTA matriz (excluyendo archivados y sin duplicados)
            const qCli = query(collection(db, "clients"), where("userId", "==", currentUser.uid));
            const snapCli = await getDocs(qCli);
            let clientesAfectados = [];
            const seenAffectedIds = new Set();

            snapCli.forEach(d => {
                if (seenAffectedIds.has(d.id)) return;
                const c = d.data();
                if (!c || c.archived === true) return;

                let belongsToThisMaster = false;
                let matchedMultiKey = null;
                let platName = "";
                let profileStr = "";
                let pinStr = "";
                let clientStoredEmail = "";
                let clientStoredPass = "";

                const hasMulti = Boolean(c.multiAccounts && typeof c.multiAccounts === 'object' && Object.keys(c.multiAccounts).length > 0);

                // A. Vínculo explícito por masterAccountId en multiAccounts
                if (hasMulti) {
                    for (const platKey in c.multiAccounts) {
                        const accObj = c.multiAccounts[platKey];
                        if (accObj && accObj.masterAccountId === editingMasterId) {
                            belongsToThisMaster = true;
                            matchedMultiKey = platKey;
                            platName = platKey;
                            profileStr = accObj.profile || '';
                            pinStr = accObj.pin || '';
                            clientStoredEmail = String(accObj.email || '').trim();
                            clientStoredPass = String(accObj.password || '').trim();
                            break;
                        }
                    }
                }

                // B. Vínculo explícito por linkedMasterId en raíz
                if (!belongsToThisMaster && c.linkedMasterId === editingMasterId) {
                    belongsToThisMaster = true;
                    if (hasMulti) {
                        const matchingKey = Object.keys(c.multiAccounts).find(k => normStr(k) === targetPlatNorm) || Object.keys(c.multiAccounts)[0];
                        const accObj = matchingKey ? c.multiAccounts[matchingKey] : null;
                        matchedMultiKey = matchingKey || null;
                        platName = matchingKey || c.platform || platform;
                        profileStr = accObj?.profile || c.accountProfile || '';
                        pinStr = accObj?.pin || c.accountPin || '';
                        clientStoredEmail = String(accObj?.email ?? c.accountEmail ?? '').trim();
                        clientStoredPass = String(accObj?.password ?? c.accountPassword ?? '').trim();
                    } else {
                        platName = c.platform || platform;
                        profileStr = c.accountProfile || '';
                        pinStr = c.accountPin || '';
                        clientStoredEmail = String(c.accountEmail || '').trim();
                        clientStoredPass = String(c.accountPassword || '').trim();
                    }
                }

                // C. Fallback SOLO si el cliente NO tiene linkedMasterId apuntando a otra matriz:
                //    coincidencia exacta de correo + plataforma de esta matriz
                if (!belongsToThisMaster && !c.linkedMasterId && prevEmailNorm) {
                    if (hasMulti) {
                        for (const platKey in c.multiAccounts) {
                            const accObj = c.multiAccounts[platKey];
                            if (!accObj || accObj.masterAccountId) continue; // Ya pertenece a otra matriz distinta
                            const accMailNorm = normStr(accObj.email);
                            if (normStr(platKey) === targetPlatNorm && (accMailNorm === prevEmailNorm || accMailNorm === newEmailNorm)) {
                                belongsToThisMaster = true;
                                matchedMultiKey = platKey;
                                platName = platKey;
                                profileStr = accObj.profile || '';
                                pinStr = accObj.pin || '';
                                clientStoredEmail = String(accObj.email || '').trim();
                                clientStoredPass = String(accObj.password || '').trim();
                                break;
                            }
                        }
                    } else {
                        const clientPlatsNorm = String(c.platform || '').split(',').map(p => normStr(p)).filter(Boolean);
                        const rootMailNorm = normStr(c.accountEmail);
                        if (clientPlatsNorm.includes(targetPlatNorm) && (rootMailNorm === prevEmailNorm || rootMailNorm === newEmailNorm)) {
                            belongsToThisMaster = true;
                            platName = platform || prevPlat || c.platform;
                            profileStr = c.accountProfile || '';
                            pinStr = c.accountPin || '';
                            clientStoredEmail = String(c.accountEmail || '').trim();
                            clientStoredPass = String(c.accountPassword || '').trim();
                        }
                    }
                }

                if (!belongsToThisMaster) return;

                const needsCredentialSync = credentialsChangedOnMaster || clientStoredEmail !== email || clientStoredPass !== pass;
                if (needsCredentialSync) {
                    seenAffectedIds.add(d.id);
                    clientesAfectados.push({
                        id: d.id,
                        data: c,
                        matchedMultiKey,
                        name: c.name || 'Cliente',
                        phone: c.phone || '',
                        platform: platName || platform,
                        profile: profileStr,
                        pin: pinStr
                    });
                }
            });

            let clientesParaNotificar = [];
            let opcionesEnvio = { correo: true, clave: true, perfil: true, pin: true };

            const plan = (currentUserData.plan_actual || 'demo').toLowerCase();

            // 2. Si hay clientes afectados y es PRO/VIP, lanzamos el Modal Interactivo
            if (clientesAfectados.length > 0 && (plan === 'pro' || plan === 'vip' || plan === 'elite')) {
                // Dibujamos las tarjetas de los clientes con el check activo por defecto
                let htmlClientes = clientesAfectados.map((c) => `
                    <label onclick="window.toggleSwalChk(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s; margin-bottom: 5px;">
                        <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">👤 ${c.name} <span style="font-size:11px; color:var(--mac-text-secondary); font-weight:normal;">(${c.platform})</span></span>
                        <input type="checkbox" class="swal-client-chk" value="${c.id}" checked style="display:none;">
                        <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                    </label>
                `).join('');

                const { value: confirmData, isConfirmed } = await Swal.fire({
                    title: '🔄 Notificar Actualización',
                    html: `
                        <p style="font-size:13px; color:var(--mac-text-secondary); text-align:left; margin-bottom:15px;">Has cambiado los datos de esta cuenta. Selecciona a qué clientes deseas notificarles por WhatsApp:</p>
                        <div style="max-height: 180px; overflow-y: auto; text-align: left; margin-bottom: 15px; padding-right: 5px;">
                            ${htmlClientes}
                        </div>
                        <p style="font-size:13px; color:var(--mac-text-main); text-align:left; font-weight:bold; margin-bottom:10px;">¿Qué datos enviarás en el aviso?</p>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; text-align:left;">
                            <label onclick="window.toggleSwalChk(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                                <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">📧 Correo</span>
                                <input type="checkbox" id="chk-upd-correo" checked style="display:none;">
                                <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                            </label>
                            <label onclick="window.toggleSwalChk(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                                <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">🔑 Clave</span>
                                <input type="checkbox" id="chk-upd-pass" checked style="display:none;">
                                <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                            </label>
                            <label onclick="window.toggleSwalChk(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                                <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">👤 N° Perfil</span>
                                <input type="checkbox" id="chk-upd-perfil" checked style="display:none;">
                                <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                            </label>
                            <label onclick="window.toggleSwalChk(this)" style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mac-green); background: rgba(52, 199, 89, 0.15); transition: all 0.2s;">
                                <span style="font-size: 13px; color: var(--mac-text-main); font-weight: bold;">📌 PIN</span>
                                <input type="checkbox" id="chk-upd-pin" checked style="display:none;">
                                <i class='bx bx-check-circle' style="color: var(--mac-green); font-size: 18px;"></i>
                            </label>
                        </div>
                    `,
                    showCancelButton: true,
                    confirmButtonText: '<i class="bx bx-send"></i> Guardar y Notificar',
                    cancelButtonText: 'Solo Guardar',
                    confirmButtonColor: '#34C759',
                    cancelButtonColor: '#8E8E93',
                    background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                    color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
                    preConfirm: () => {
                        const selectedClients = Array.from(document.querySelectorAll('.swal-client-chk:checked')).map(chk => chk.value);
                        return {
                            selectedClients,
                            correo: document.getElementById('chk-upd-correo').checked,
                            clave: document.getElementById('chk-upd-pass').checked,
                            perfil: document.getElementById('chk-upd-perfil').checked,
                            pin: document.getElementById('chk-upd-pin').checked
                        };
                    }
                });

                // Si presionó el botón Verde (Guardar y Notificar)
                if (isConfirmed) {
                    const idsNotificar = confirmData.selectedClients;
                    clientesParaNotificar = clientesAfectados.filter(c => idsNotificar.includes(c.id));
                    opcionesEnvio = confirmData;
                }
                // Si presionó Cancelar o la 'X', la longitud de clientesParaNotificar se queda en 0 y solo guarda silenciosamente.
            }

            // 3. AHORA PROCEDEMOS A GUARDAR EN LA BD (Haya notificación o no)
            window.showNotification("⏳ Guardando datos...");

            await updateDoc(doc(db, "masterAccounts", editingMasterId), { platform, email, pass, maxProfiles, cost, provider, expiryDate, providerName, isInvite });

            const updatePromises = [];
            clientesAfectados.forEach(clientObj => {
                const c = clientObj.data;
                let rootUpdates = {};
                let mAccounts = c.multiAccounts ? JSON.parse(JSON.stringify(c.multiAccounts)) : null;

                if (c.linkedMasterId === editingMasterId || (!c.linkedMasterId && !mAccounts)) {
                    rootUpdates.accountEmail = email;
                    rootUpdates.accountPassword = pass;
                    if (!c.linkedMasterId) rootUpdates.linkedMasterId = editingMasterId;
                }

                if (mAccounts) {
                    let touchedMulti = false;
                    for (let platKey in mAccounts) {
                        if (mAccounts[platKey].masterAccountId === editingMasterId || platKey === clientObj.matchedMultiKey) {
                            mAccounts[platKey].email = email;
                            mAccounts[platKey].password = pass;
                            mAccounts[platKey].masterAccountId = editingMasterId;
                            touchedMulti = true;
                        }
                    }
                    if (touchedMulti) rootUpdates.multiAccounts = mAccounts;
                }

                if (Object.keys(rootUpdates).length > 0) {
                    updatePromises.push(updateDoc(doc(db, "clients", clientObj.id), rootUpdates));
                }
            });

            await Promise.all(updatePromises);

            // Sincronizar inventario si la matriz editada tenía perfiles libres o redujo maxProfiles
            if (Array.isArray(currentUserData?.inventory) && currentUserData.inventory.length > 0) {
                const occupiedNumsInEdit = new Set();
                clientesAfectados.forEach(cObj => {
                    extractProfileNumbersList(cObj.profile).forEach(tok => {
                        const n = parseInt(tok, 10);
                        if (!Number.isNaN(n)) occupiedNumsInEdit.add(n);
                    });
                });
                let invMutated = false;
                const syncedInv = currentUserData.inventory.filter(item => {
                    if (!item) return false;
                    const belongsToEditedMaster = (item.masterAccountId && item.masterAccountId === editingMasterId)
                        || (normalizeEmailForInventorySync(item.email) === normalizeEmailForInventorySync(email) && accountsSharePlatformForInventory(item.platform, platform));
                    if (!belongsToEditedMaster) return true;

                    const pNums = extractProfileNumbersList(item.profile).map(t => parseInt(t, 10)).filter(n => !Number.isNaN(n));
                    if (isInvite || pNums.some(n => n > maxProfiles || occupiedNumsInEdit.has(n))) {
                        invMutated = true;
                        return false;
                    }
                    if (item.email !== email || item.pass !== pass || item.platform !== platform || item.masterAccountId !== editingMasterId) {
                        item.email = email;
                        item.pass = pass;
                        item.platform = platform;
                        item.masterAccountId = editingMasterId;
                        invMutated = true;
                    }
                    return true;
                });

                if (invMutated) {
                    currentUserData.inventory = syncedInv;
                    await updateDoc(doc(db, "users", currentUser.uid), { inventory: syncedInv }).catch(() => { });
                    if (typeof window.renderInventory === 'function') window.renderInventory();
                }
            }

            window.showNotification("✅ Cuenta Matriz y clientes actualizados");
            if (typeof loadUserClients === 'function') loadUserClients();

            // 4. LÓGICA DE NOTIFICACIÓN AL BOT (Solo enviará a los marcados con ✅ y sin teléfonos duplicados)
            if (clientesParaNotificar.length > 0) {
                const seenPhonePlat = new Set();
                let clientesFormateados = [];
                clientesParaNotificar.forEach(c => {
                    const cleanDigits = String(c.phone || '').replace(/\D/g, '');
                    if (!cleanDigits) return;
                    const dedupKey = `${cleanDigits}::${String(c.platform || '').toLowerCase()}`;
                    if (seenPhonePlat.has(dedupKey)) return;
                    seenPhonePlat.add(dedupKey);

                    let mensajePersonalizado = `🔄 *¡Actualización de Seguridad!*\n\nHola *${c.name}*, los datos de tu acceso a *${c.platform}* han sido actualizados para garantizar la estabilidad de tu servicio.\n\nAquí tienes tus nuevas credenciales activas:\n`;

                    if (opcionesEnvio.correo) mensajePersonalizado += `\n📧 *Correo:* ${email}`;
                    if (opcionesEnvio.clave) mensajePersonalizado += `\n🔑 *Clave:* ${pass}`;
                    if (opcionesEnvio.perfil) mensajePersonalizado += `\n👤 *Perfil:* ${c.profile || '1'}`;
                    if (opcionesEnvio.pin) mensajePersonalizado += `\n📌 *PIN:* ${c.pin || 'N/A'}`;

                    mensajePersonalizado += `\n\n¡Sigue disfrutando del mejor entretenimiento! 🍿`;

                    clientesFormateados.push({
                        phone: c.phone,
                        name: c.name,
                        mensaje: mensajePersonalizado
                    });
                });

                fetch('https://bot.panelagc.com/api/actualizar-credenciales', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        distribuidorId: currentUser.uid,
                        clientes: clientesFormateados
                    })
                }).catch(e => console.error("Error al contactar al bot para actualizar:", e));

                setTimeout(() => {
                    window.showNotification(`🤖 Bot avisando a ${clientesFormateados.length} cliente(s) seleccionados.`);
                }, 1500);
            }

        } else {
            // MODO CREACIÓN
            await addDoc(collection(db, "masterAccounts"), { userId: currentUser.uid, platform, email, pass, maxProfiles, cost, provider, expiryDate, providerName, isInvite, timestamp: Date.now() });
            window.showNotification("✅ Cuenta Matriz registrada con éxito");
        }

        document.getElementById('masterAccountModal').style.display = 'none';
        editingMasterId = null;
        window.renderMasterAccounts();
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};

// 5. RENDERIZAR LAS TARJETAS CON BUSCADOR EN TIEMPO REAL Y ALERTAS OPTIMIZADAS
const normalizeMasterSearchText = (val) => String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

let _masterAccountsSnapshotCache = { uid: null, masterList: null, listaClientes: null };
let _masterAccountsRenderSeq = 0;

window.invalidateMasterAccountsCache = () => {
    _masterAccountsSnapshotCache = { uid: null, masterList: null, listaClientes: null };
};

window.renderMasterAccounts = async (options = {}) => {
    const container = document.getElementById('masterAccountsList');
    if (!container) return;

    const useCache = Boolean(options && options.useCache === true);
    const renderSeq = ++_masterAccountsRenderSeq;

    let alertsContainer = document.getElementById('masterAccountsAlerts');
    if (!alertsContainer) {
        alertsContainer = document.createElement('div');
        alertsContainer.id = 'masterAccountsAlerts';
        alertsContainer.style.cssText = "display: none; flex-direction: column; gap: 8px; margin-bottom: 15px; width: 100%; max-width: 100%; box-sizing: border-box;";
        container.parentNode.insertBefore(alertsContainer, container);
    }

    try {
        let masterList = [];
        let listaClientes = [];

        if (window.isDemoMode === true) {
            masterList = (window.demoMasterAccounts || []).map(m => ({ id: m.id, data: { ...m } }));
            listaClientes = Array.isArray(clients) ? clients.filter(c => !c.archived) : [];
        } else {
            const uid = currentUser?.uid || '';
            if (!uid) {
                container.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); font-size:13px; padding:2px 0;">Inicia sesión para ver tus cuentas matrices.</p>';
                return;
            }

            const canUseWarmCache = useCache &&
                _masterAccountsSnapshotCache.uid === uid &&
                Array.isArray(_masterAccountsSnapshotCache.masterList) &&
                Array.isArray(_masterAccountsSnapshotCache.listaClientes);

            if (canUseWarmCache) {
                masterList = _masterAccountsSnapshotCache.masterList;
                listaClientes = _masterAccountsSnapshotCache.listaClientes;
            } else {
                if (!container.children.length) {
                    container.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary);">Cargando tus matrices...</p>';
                }
                const [snapMat, snapCli] = await Promise.all([
                    getDocs(query(collection(db, "masterAccounts"), where("userId", "==", uid))),
                    getDocs(query(collection(db, "clients"), where("userId", "==", uid)))
                ]);

                // Si otra llamada más reciente ya empezó, abortar este render obsoleto
                if (renderSeq !== _masterAccountsRenderSeq) return;

                masterList = snapMat.docs.map(d => ({ id: d.id, data: d.data() || {} }));
                listaClientes = snapCli.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => !c.archived);
                _masterAccountsSnapshotCache = { uid, masterList, listaClientes };
            }
        }

        if (renderSeq !== _masterAccountsRenderSeq) return;

        alertsContainer.style.display = 'none';
        alertsContainer.innerHTML = '';

        if (masterList.length === 0) {
            container.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); font-size:13px; padding:2px 0;">No tienes cuentas matrices creadas.</p>';
            return;
        }

        // Leer el texto vivo del buscador justo al momento de filtrar (sin desfases asíncronos)
        const searchInput = document.getElementById('searchInput');
        const normalizedQuery = normalizeMasterSearchText(searchInput ? searchInput.value : '');
        const searchTokens = normalizedQuery ? normalizedQuery.split(' ').filter(Boolean) : [];

        container.innerHTML = '';
        let alertasVencimiento = [];
        let alertasUnicas = new Set();
        let cuentasEncontradas = 0;

        masterList.forEach(docMat => {
            const acc = docMat.data || {};
            const accId = docMat.id;
            const accPlatform = String(acc.platform || 'Plataforma');
            const accEmail = String(acc.email || '');
            const accPass = String(acc.pass || '');
            const accProvider = String(acc.provider || 'Cuenta Propia');
            const accProviderName = String(acc.providerName || '');
            const accExpiryDate = String(acc.expiryDate || '');
            const maxProfilesNum = Math.max(1, parseInt(acc.maxProfiles, 10) || 1);
            const accCostNum = parseFloat(acc.cost) || 0;

            // Resolver todas las pestañas/entradas vinculadas a esta matriz (soporta "HBO Max" + "HBO Max (2)" en un mismo cliente)
            const ocupacionesDeEstaCuenta = [];
            const clientesUnicosMap = new Map();

            listaClientes.forEach(c => {
                let entries = [];
                if (typeof getClientEntriesLinkedToMaster === 'function') {
                    entries = getClientEntriesLinkedToMaster(c, accId, acc);
                } else if (c.multiAccounts && typeof c.multiAccounts === 'object') {
                    Object.entries(c.multiAccounts).forEach(([pKey, mAcc]) => {
                        if (mAcc && mAcc.masterAccountId === accId) {
                            entries.push({
                                source: 'multi',
                                platKey: pKey,
                                basePlatform: getBasePlatformName(pKey),
                                profileStr: String(mAcc.profile || '').trim(),
                                isCompleta: mAcc.saleType === 'Cuenta Completa' || mAcc.saleType === 'Completa',
                                accObj: mAcc
                            });
                        }
                    });
                } else if (c.linkedMasterId === accId) {
                    entries.push({
                        source: 'legacy',
                        platKey: null,
                        basePlatform: getBasePlatformName(c.platform),
                        profileStr: String(c.accountProfile || '').trim(),
                        isCompleta: c.accountSaleType === 'Cuenta Completa' || c.accountSaleType === 'Completa',
                        accObj: null
                    });
                }

                if (entries.length > 0) {
                    clientesUnicosMap.set(c.id, c);
                    entries.forEach(entry => {
                        ocupacionesDeEstaCuenta.push({ client: c, entry });
                    });
                }
            });

            const clientesDeEstaCuenta = Array.from(clientesUnicosMap.values());
            const hasFullAccountOccupant = ocupacionesDeEstaCuenta.some(o => o.entry.isCompleta);

            let cuposOcupados = 0;
            if (hasFullAccountOccupant) {
                cuposOcupados = maxProfilesNum;
            } else if (acc.isInvite) {
                cuposOcupados = ocupacionesDeEstaCuenta.length;
            } else {
                const occupiedProfileSlots = new Set();
                let nonNumericEntries = 0;
                ocupacionesDeEstaCuenta.forEach(({ entry }) => {
                    const nums = (String(entry.profileStr || '').match(/\d+/g) || [])
                        .map(n => parseInt(n, 10))
                        .filter(n => n >= 1 && n <= maxProfilesNum);
                    if (nums.length > 0) {
                        nums.forEach(n => occupiedProfileSlots.add(n));
                    } else {
                        nonNumericEntries++;
                    }
                });
                cuposOcupados = Math.min(maxProfilesNum, occupiedProfileSlots.size + nonNumericEntries);
            }
            const cuposDisponibles = Math.max(0, maxProfilesNum - cuposOcupados);

            if (searchTokens.length > 0) {
                const origenTerms = accProvider === 'Proveedor Externo'
                    ? `proveedor externo ${accProviderName}`
                    : `cuenta propia ${accProvider} ${accProviderName}`;
                const modalidadTerms = acc.isInvite
                    ? 'por invitacion cupos familiar miembro extra'
                    : 'por perfiles pantallas perfil';
                const dispTerms = cuposDisponibles > 0 ? 'disponible libre' : 'llena completa ocupada agotada';

                const assignedTerms = ocupacionesDeEstaCuenta.map(({ client: c, entry }) => {
                    const mAcc = entry.accObj;
                    const parts = [
                        c.name || '',
                        c.phone || '',
                        entry.platKey || '',
                        mAcc?.email || c.accountEmail || '',
                        entry.profileStr || '',
                        mAcc?.date || c.date || ''
                    ];
                    const nums = String(entry.profileStr || '').match(/\d+/g);
                    if (nums) nums.forEach(n => parts.push(`perfil ${parseInt(n, 10)}`));
                    return parts.join(' ');
                }).join(' ');

                const haystack = normalizeMasterSearchText([
                    accPlatform,
                    accEmail,
                    origenTerms,
                    modalidadTerms,
                    dispTerms,
                    accExpiryDate,
                    acc.notes || '',
                    assignedTerms
                ].join(' '));

                const matchesAllTokens = searchTokens.every(tok => haystack.includes(tok));
                if (!matchesAllTokens) return;
            }

            cuentasEncontradas++;

            const ingresosTotales = clientesDeEstaCuenta.reduce((sum, c) => sum + (parseFloat(c.price) || 0), 0);
            const gananciaNeta = ingresosTotales - accCostNum;

            let infoVencimientoHTML = '';
            if (accProvider === 'Proveedor Externo') {
                const nombreProv = accProviderName ? ` (${accProviderName})` : '';

                if (accExpiryDate) {
                    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
                    const [year, month, day] = accExpiryDate.split('-');
                    const fechaVenc = new Date(year, month - 1, day);
                    const diffTime = fechaVenc - hoy;
                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                    if (diffDays === 1) {
                        infoVencimientoHTML = `<br><span style="color: var(--mac-orange); font-size:12px; font-weight:bold;">📅 Vence MAÑANA: ${accExpiryDate}${nombreProv} ⏳</span>`;
                        if (!alertasUnicas.has(accId)) {
                            alertasVencimiento.push(`⚠️ Tu cuenta completa <strong>${accPlatform}</strong> (${accEmail}) vence <strong>mañana</strong>.`);
                            alertasUnicas.add(accId);
                        }
                    } else if (diffDays === 0) {
                        infoVencimientoHTML = `<br><span style="color: var(--mac-red); font-size:12px; font-weight:bold;">🚨 Vence HOY: ${accExpiryDate}${nombreProv} ⚠️</span>`;
                        if (!alertasUnicas.has(accId)) {
                            alertasVencimiento.push(`🚨 ¡ATENCIÓN! Tu cuenta completa <strong>${accPlatform}</strong> (${accEmail}) vence <strong>HOY</strong>.`);
                            alertasUnicas.add(accId);
                        }
                    } else if (diffDays < 0) {
                        infoVencimientoHTML = `<br><span style="color: var(--mac-red); font-size:12px;">❌ VENCIDA HACE ${Math.abs(diffDays)} DÍAS${nombreProv}</span>`;
                    } else {
                        infoVencimientoHTML = `<br><small style="color: var(--mac-text-secondary);">Origen: <strong>${accProvider}${nombreProv}</strong> | Vence: ${accExpiryDate}</small>`;
                    }
                } else {
                    infoVencimientoHTML = `<br><small style="color: var(--mac-text-secondary);">Origen: <strong>${accProvider}${nombreProv}</strong> | <span style="color:var(--mac-orange);">Falta fecha</span></small>`;
                }
            } else {
                const vencPropia = accExpiryDate ? ` | Vence: <strong>${accExpiryDate}</strong>` : '';
                infoVencimientoHTML = `<br><small style="color: var(--mac-text-secondary);">Origen: <strong>Cuenta Propia</strong>${vencPropia}</small>`;
            }

            const card = document.createElement('div');
            card.style.cssText = "background: var(--mac-surface); border: 1px solid var(--mac-border); border-radius: 12px; padding: 20px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); box-sizing: border-box; width: 100%; max-width: 100%;";

            const pPlat = accPlatform.replace(/'/g, "\\'");
            const pMail = accEmail.replace(/'/g, "\\'");
            const pPass = accPass.replace(/'/g, "\\'");
            const pProv = accProvider.replace(/'/g, "\\'");
            const pExp = accExpiryDate.replace(/'/g, "\\'");
            const pPName = accProviderName.replace(/'/g, "\\'");

            let headerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid var(--mac-border); padding-bottom: 12px; margin-bottom: 15px; flex-wrap: wrap; gap: 10px;">
                    <div style="flex: 1 1 200px; min-width: 0; max-width: 100%;">
                        <div style="display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 5px;">
                            <span style="background: var(--mac-blue); color: white; font-size: 11px; font-weight: bold; padding: 3px 8px; border-radius: 20px; display: inline-block;">${accPlatform}</span>
                            ${acc.isInvite ? `<span style="background: rgba(16, 185, 129, 0.14); color: var(--mac-green); border: 1px solid rgba(16, 185, 129, 0.3); font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 20px; display: inline-block;">📩 Por Invitación / Cupos</span>` : `<span style="background: rgba(0, 122, 255, 0.1); color: var(--mac-blue); border: 1px solid rgba(0, 122, 255, 0.25); font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 20px; display: inline-block;">👥 Por Perfiles</span>`}
                        </div>
                        <h4 style="margin: 0; color: var(--mac-text-main); font-size: 16px; overflow-wrap: anywhere; word-break: break-word;">📧 ${accEmail} <span style="font-weight:normal; color:var(--mac-text-secondary); font-size:13px;">(Clave: ${accPass})</span></h4>
                        <div style="overflow-wrap: anywhere; word-break: break-word;">${infoVencimientoHTML}</div>
                    </div>
                    <div style="text-align: right; min-width: 120px;">
                        <span style="color: ${cuposDisponibles > 0 ? 'var(--mac-green)' : 'var(--mac-orange)'}; font-weight: bold; font-size: 14px;">Disponibles: ${cuposDisponibles}/${maxProfilesNum}</span><br>
                        <span style="color: var(--mac-green); font-weight: 900; font-size: 13px;">Ganancia Neta: ${globalCurrency}${gananciaNeta.toFixed(2)}</span>
                        
                        <div class="master-card-actions">
                            <button type="button" class="btn-renew-master" onclick="window.renewMasterAccount('${accId}', '${pPlat}', '${pExp}')" title="Renovar fecha de vencimiento de esta matriz">
                                <i class='bx bx-refresh'></i> Renovar
                            </button>
                            <button onclick="window.editMasterAccount('${accId}', '${pPlat}', '${pMail}', '${pPass}', ${maxProfilesNum}, ${accCostNum}, '${pProv}', '${pExp}', '${pPName}', ${Boolean(acc.isInvite)})" style="background: var(--mac-gray); border: 1px solid var(--mac-border); color: var(--mac-text-main); padding: 5px 10px; border-radius: 6px; cursor: pointer; font-size: 14px; transition: 0.2s;" title="Editar Cuenta Matriz"><i class='bx bx-edit'></i></button>
                            <button onclick="window.deleteMasterAccount('${accId}')" style="background: rgba(255, 59, 48, 0.1); border: 1px solid var(--mac-red); color: var(--mac-red); padding: 5px 10px; border-radius: 6px; cursor: pointer; font-size: 14px; transition: 0.2s;" title="Eliminar Cuenta Matriz"><i class='bx bx-trash'></i></button>
                            ${!acc.isInvite ? `<button onclick="window.sendFreeProfilesToInventory('${accId}')" style="background: rgba(52, 199, 89, 0.1); border: 1px solid var(--mac-green); color: var(--mac-green); padding: 5px 10px; border-radius: 6px; cursor: pointer; font-size: 14px; transition: 0.2s;" title="Enviar perfiles libres al inventario"><i class='bx bx-archive-in'></i></button>` : ''}
                        </div>
                    </div>
                </div>
            `;

            let perfilesHTML = '';

            if (acc.isInvite) {
                const totalCupos = maxProfilesNum;
                const libresSeguros = Math.max(0, cuposDisponibles);
                const porcentajeOcupado = Math.min(100, Math.round((cuposOcupados / totalCupos) * 100));

                let listaOcupadosHTML = '';
                if (ocupacionesDeEstaCuenta.length === 0) {
                    listaOcupadosHTML = `
                        <div style="padding: 14px; text-align: center; color: var(--mac-text-secondary); font-size: 12.5px; background: var(--mac-bg); border-radius: 10px; border: 1px dashed var(--mac-border);">
                            Aún no hay clientes ocupando cupos en esta matriz.
                        </div>
                    `;
                } else {
                    listaOcupadosHTML = `
                        <div style="display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; padding-right: 4px;">
                            ${ocupacionesDeEstaCuenta.map(({ client: c, entry }) => {
                        const mAcc = entry.accObj;
                        const destEmail = (mAcc && mAcc.email) || c.accountEmail || accEmail || '-';
                        const slotDate = (mAcc && mAcc.date) || c.date || '-';
                        const dupBadgeHtml = (entry.platKey && hasDuplicatePlatformSuffix(entry.platKey))
                            ? `<span class="matrix-dup-tab-badge">${entry.platKey}</span>`
                            : '';
                        return `
                                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px; background: var(--mac-surface-elevated); border: 1px solid var(--mac-border); border-left: 3px solid var(--mac-blue); border-radius: 8px; flex-wrap: wrap;">
                                        <div style="display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; flex-wrap: wrap;">
                                            <span style="font-weight: 700; font-size: 13px; color: var(--mac-text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">👤 ${c.name}</span>
                                            ${dupBadgeHtml}
                                            <span style="font-size: 12px; color: var(--mac-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">📧 ${destEmail}</span>
                                        </div>
                                        <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                                            <small style="color: var(--mac-text-secondary); font-size: 11.5px; display: inline-flex; align-items: center; gap: 4px;"><i class='bx bx-calendar' style="color: var(--mac-blue);"></i> ${slotDate}</small>
                                            <button class="action-btn" onclick="window.editarClienteDesdeMatriz('${c.id}')" title="Editar cliente" style="background: var(--mac-gray); border: 1px solid var(--mac-border); border-radius: 6px; padding: 4px 8px; cursor: pointer; color: var(--mac-text-main); font-size: 13px; width: auto; margin: 0;"><i class='bx bx-edit-alt'></i></button>
                                        </div>
                                    </div>
                                `;
                    }).join('')}
                        </div>
                    `;
                }

                perfilesHTML = `
                    <div style="display: flex; flex-direction: column; gap: 12px;">
                        <div style="background: var(--mac-bg); border: 1px solid var(--mac-border); border-radius: 10px; padding: 12px 14px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 6px;">
                                <span style="font-size: 13px; font-weight: 700; color: var(--mac-text-main);">Cupos Disponibles: <span style="color: ${libresSeguros > 0 ? 'var(--mac-green)' : 'var(--mac-orange)'};">${libresSeguros} de ${maxProfilesNum}</span></span>
                                <span style="font-size: 12px; color: var(--mac-text-secondary); font-weight: 600;">Ocupados: ${cuposOcupados} (${porcentajeOcupado}%)</span>
                            </div>
                            <div style="width: 100%; height: 8px; background: rgba(142, 142, 147, 0.2); border-radius: 999px; overflow: hidden;">
                                <div style="width: ${porcentajeOcupado}%; height: 100%; background: ${libresSeguros > 0 ? 'linear-gradient(90deg, var(--mac-blue), var(--mac-green))' : 'var(--mac-orange)'}; border-radius: 999px; transition: width 0.3s ease;"></div>
                            </div>
                        </div>

                        ${listaOcupadosHTML}

                        <div style="display: flex; justify-content: flex-end; margin-top: 2px;">
                            <button type="button" style="font-size: 13px; padding: 10px 16px; width: 100%; margin: 0; text-align: center; background: ${libresSeguros > 0 ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 149, 0, 0.14)'}; color: ${libresSeguros > 0 ? 'var(--mac-green)' : 'var(--mac-orange)'}; border: 1px solid ${libresSeguros > 0 ? 'rgba(16, 185, 129, 0.3)' : 'rgba(255, 149, 0, 0.35)'}; font-weight: 700; border-radius: 10px; cursor: pointer; transition: all 0.2s;" onclick="window.vincularClienteAMatriz('${accId}', '${pPlat}', '${pMail}', '${pPass}', 'Invitación', ${accCostNum}, ${maxProfilesNum})">
                                ${libresSeguros > 0 ? '+ Asignar Cupo Libre' : '⇄ Reasignar Cupo (Matriz llena)'}
                            </button>
                        </div>
                    </div>
                `;
            } else {
                perfilesHTML = `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px;">`;

                for (let i = 1; i <= maxProfilesNum; i++) {
                    // Evalúa TODAS las pestañas vinculadas (ej. "HBO Max" en Perfil 1 y "HBO Max (2)" en Perfil 2 del mismo cliente)
                    const ocupacionEnPerfil = ocupacionesDeEstaCuenta.find(({ entry }) => {
                        if (entry.isCompleta) return true;
                        const pName = entry.profileStr;
                        if (!pName) return false;
                        const numerosEncontrados = String(pName).match(/\d+/g);
                        if (!numerosEncontrados) return false;
                        return numerosEncontrados.some(num => parseInt(num, 10) === i);
                    });
                    const clienteEnPerfil = ocupacionEnPerfil ? ocupacionEnPerfil.client : null;
                    const entryEnPerfil = ocupacionEnPerfil ? ocupacionEnPerfil.entry : null;
                    if (clienteEnPerfil) {
                        const slotDate = (entryEnPerfil?.accObj?.date) || clienteEnPerfil.date || '-';
                        const dupBadgeSlot = (entryEnPerfil?.platKey && hasDuplicatePlatformSuffix(entryEnPerfil.platKey))
                            ? `<span class="matrix-dup-tab-badge" title="${entryEnPerfil.platKey}">${entryEnPerfil.platKey}</span>`
                            : '';
                        perfilesHTML += `
                            <div style="background: var(--mac-surface-elevated); border: 1px solid var(--mac-border); border-left: 3px solid var(--mac-blue); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; justify-content: space-between; min-height: 88px; gap: 6px;">
                                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
                                    <span style="background: rgba(0, 122, 255, 0.12); color: var(--mac-blue); font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;">Perfil ${i}</span>
                                    <button class="action-btn" onclick="window.editarClienteDesdeMatriz('${clienteEnPerfil.id}')" title="Editar cliente" style="background:none; border:none; padding:2px 4px; cursor:pointer; color:var(--mac-text-secondary); font-size:13px; width:auto; margin:0;"><i class='bx bx-edit-alt'></i></button>
                                </div>
                                <div style="display:flex; flex-direction:column; gap:3px; min-width:0;">
                                    <span style="font-weight: 700; font-size: 13.5px; color: var(--mac-text-main); display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${clienteEnPerfil.name}</span>
                                    ${dupBadgeSlot ? `<div>${dupBadgeSlot}</div>` : ''}
                                </div>
                                <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
                                    <small style="color: var(--mac-text-secondary); font-size: 11.5px; display: inline-flex; align-items: center; gap: 4px;"><i class='bx bx-calendar' style="font-size: 13px; color: var(--mac-blue);"></i> ${slotDate}</small>
                                    <button type="button" class="btn-matrix-reassign-slot" onclick="window.vincularClienteAMatriz('${accId}', '${pPlat}', '${pMail}', '${pPass}', ${i}, ${accCostNum}, ${maxProfilesNum})" title="Reemplazar y asignar nuevo cliente en este perfil">
                                        ⇄ Reasignar
                                    </button>
                                </div>
                            </div>
                        `;
                    } else {
                        perfilesHTML += `
                            <div style="background: rgba(16, 185, 129, 0.04); border: 1px solid rgba(16, 185, 129, 0.18); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; justify-content: space-between; min-height: 88px; gap: 8px;">
                                <div style="display: flex; align-items: center; gap: 6px;">
                                    <span style="width: 7px; height: 7px; border-radius: 50%; background: var(--mac-green); display: inline-block; flex-shrink: 0;"></span>
                                    <span style="color: var(--mac-text-main); font-size: 12px; font-weight: 600;">Perfil ${i} • Disponible</span>
                                </div>
                                <button type="button" style="font-size: 12px; padding: 6px 10px; width: 100%; margin: 0; text-align: center; background: rgba(16, 185, 129, 0.12); color: var(--mac-green); border: none; font-weight: 600; border-radius: 8px; cursor: pointer; transition: all 0.2s;" onclick="window.vincularClienteAMatriz('${accId}', '${pPlat}', '${pMail}', '${pPass}', ${i}, ${accCostNum}, ${maxProfilesNum})">
                                    + Asignar
                                </button>
                            </div>
                        `;
                    }
                }

                perfilesHTML += `</div>`;
            }

            card.innerHTML = headerHTML + perfilesHTML;
            container.appendChild(card);
        });

        if (cuentasEncontradas === 0) {
            container.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); font-size:13px; padding:2px 0;">No se encontraron cuentas con esa búsqueda.</p>';
        }

        if (alertasVencimiento.length > 0) {
            alertsContainer.style.display = 'flex';
            alertasVencimiento.forEach(alerta => {
                const box = document.createElement('div');
                const esHoy = alerta.includes('HOY');
                box.style.cssText = `box-sizing: border-box; width: 100%; max-width: 100%; min-width: 0; padding: 12px 14px; border-radius: 10px; font-size: 13px; font-weight: 500; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 6px; line-height: 1.45; white-space: normal; overflow-wrap: anywhere; word-break: break-word; border: 1px solid ${esHoy ? 'var(--mac-red)' : 'var(--mac-orange)'}; background: ${esHoy ? 'rgba(255,59,48,0.12)' : 'rgba(255,149,0,0.12)'}; color: ${esHoy ? 'var(--mac-red)' : 'var(--mac-orange)'};`;
                box.innerHTML = `<span style="display: block; width: 100%; min-width: 0; overflow-wrap: anywhere; word-break: break-word;">${alerta}</span>`;
                alertsContainer.appendChild(box);
            });

            if (!window.masterAlertShown) {
                Swal.fire({
                    icon: 'warning',
                    title: 'Cuentas Matrices',
                    html: `<div style="text-align:left; font-size:14px; display:flex; flex-direction:column; gap:8px; margin-top:10px; max-width:100%; overflow-wrap:anywhere; word-break:break-word;">${alertasVencimiento.map(a => `<p style="margin:0; overflow-wrap:anywhere; word-break:break-word;">${a}</p>`).join('')}</div>`,
                    confirmButtonText: 'Entendido',
                    confirmButtonColor: '#007AFF',
                    background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                    color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
                });
                window.masterAlertShown = true;
            }
        }

    } catch (e) {
        if (typeof isFirestorePermissionError === 'function' && isFirestorePermissionError(e)) {
            container.innerHTML = buildPlanRequiredNoticeHtml("🔒 Aún no tienes un plan activo para ver cuentas matrices reales aquí. Activa tu Plan Básico o PRO para gestionar tus perfiles y cupos en vivo.");
        } else {
            container.innerHTML = `<p style="text-align:center; color:var(--mac-orange);">Error cargando matrices: ${e.message}</p>`;
        }
    }
};

// 6. RENOVACIÓN RÁPIDA DE CUENTAS MATRICES (+1 MES / MESES PERSONALIZADOS / +30 DÍAS)
window.renewMasterAccount = async (masterId, platformHint = '', currentExpiryHint = '') => {
    try {
        let currentExpiryStr = currentExpiryHint || '';
        let platformLabel = platformHint || 'Cuenta Matriz';

        if (window.isDemoMode === true) {
            const demoMat = (window.demoMasterAccounts || []).find(m => m.id === masterId);
            if (demoMat) {
                currentExpiryStr = demoMat.expiryDate || '';
                platformLabel = demoMat.platform || platformLabel;
            }
        } else {
            const snap = await getDoc(doc(db, "masterAccounts", masterId));
            if (!snap.exists()) return window.showNotification("⚠️ Cuenta Matriz no encontrada.");
            const mData = snap.data() || {};
            currentExpiryStr = mData.expiryDate || '';
            platformLabel = mData.platform || platformLabel;
        }

        let baseDate = new Date();
        baseDate.setHours(0, 0, 0, 0);
        if (currentExpiryStr && /^\d{4}-\d{2}-\d{2}$/.test(currentExpiryStr)) {
            const [y, m, d] = currentExpiryStr.split('-').map(Number);
            const parsed = new Date(y, m - 1, d);
            if (!Number.isNaN(parsed.getTime())) baseDate = parsed;
        }

        const currentPretty = currentExpiryStr
            ? baseDate.toLocaleDateString('es-ES')
            : 'Sin fecha registrada (se contará desde hoy)';

        window._matRenewMode = 'mes';
        window._matRenewBase = baseDate;

        window.updateMasterRenewPreview = () => {
            const meses = Math.max(1, parseInt(document.getElementById('swal-mat-renew-months')?.value, 10) || 1);
            const dMes = new Date(window._matRenewBase);
            dMes.setMonth(dMes.getMonth() + meses);
            const d30 = new Date(window._matRenewBase);
            d30.setDate(d30.getDate() + 30 * meses);

            const elMes = document.getElementById('mat-date-mes');
            const el30 = document.getElementById('mat-date-30d');
            if (elMes) elMes.textContent = dMes.toLocaleDateString('es-ES');
            if (el30) el30.textContent = d30.toLocaleDateString('es-ES');
        };

        window.selectMasterRenewOpt = (mode) => {
            window._matRenewMode = mode;
            const cMes = document.getElementById('optMatMes');
            const c30 = document.getElementById('optMat30d');
            if (!cMes || !c30) return;
            if (mode === 'mes') {
                cMes.style.border = '2px solid var(--mac-blue)';
                cMes.style.background = 'rgba(0, 122, 255, 0.14)';
                c30.style.border = '1px solid var(--mac-border)';
                c30.style.background = 'var(--mac-bg)';
            } else {
                c30.style.border = '2px solid var(--mac-blue)';
                c30.style.background = 'rgba(0, 122, 255, 0.14)';
                cMes.style.border = '1px solid var(--mac-border)';
                cMes.style.background = 'var(--mac-bg)';
            }
        };

        const initMes = new Date(baseDate); initMes.setMonth(initMes.getMonth() + 1);
        const init30 = new Date(baseDate); init30.setDate(init30.getDate() + 30);

        const { value: renewCfg } = await Swal.fire({
            title: `🔄 Renovar Matriz (${platformLabel})`,
            html: `
                <p style="color: var(--mac-text-secondary); font-size: 13px; margin: 0 0 14px 0;">
                    Vencimiento actual: <strong style="color: var(--mac-text-main);">${currentPretty}</strong>
                </p>
                <div style="display:flex; align-items:center; justify-content:center; gap: 10px; margin-bottom: 16px;">
                    <label style="font-size: 13.5px; font-weight: 700; color: var(--mac-text-main);">Extender por:</label>
                    <input type="number" id="swal-mat-renew-months" value="1" min="1" max="99" oninput="window.updateMasterRenewPreview()" style="width: 64px; text-align: center; font-size: 17px; font-weight: 800; padding: 7px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-blue); outline: none;">
                    <label style="font-size: 13.5px; font-weight: 700; color: var(--mac-text-main);">mes(es)</label>
                </div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; text-align: left;">
                    <div id="optMatMes" onclick="window.selectMasterRenewOpt('mes')" style="cursor: pointer; padding: 12px; border-radius: 10px; border: 2px solid var(--mac-blue); background: rgba(0, 122, 255, 0.14); transition: 0.2s;">
                        <strong style="font-size: 13px; color: var(--mac-text-main); display: block;">📅 Mes a Mes</strong>
                        <small style="color: var(--mac-text-secondary); font-size: 11px;">De fecha a fecha</small>
                        <div id="mat-date-mes" style="margin-top: 6px; font-weight: 800; color: var(--mac-blue); font-size: 14px;">${initMes.toLocaleDateString('es-ES')}</div>
                    </div>
                    <div id="optMat30d" onclick="window.selectMasterRenewOpt('30d')" style="cursor: pointer; padding: 12px; border-radius: 10px; border: 1px solid var(--mac-border); background: var(--mac-bg); transition: 0.2s;">
                        <strong style="font-size: 13px; color: var(--mac-text-main); display: block;">⏱️ +30 Días</strong>
                        <small style="color: var(--mac-text-secondary); font-size: 11px;">30 días × mes</small>
                        <div id="mat-date-30d" style="margin-top: 6px; font-weight: 800; color: var(--mac-green); font-size: 14px;">${init30.toLocaleDateString('es-ES')}</div>
                    </div>
                </div>
            `,
            showCancelButton: true,
            confirmButtonText: 'Confirmar Renovación',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#007AFF',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
            preConfirm: () => {
                const meses = Math.max(1, parseInt(document.getElementById('swal-mat-renew-months')?.value, 10) || 1);
                return { meses, mode: window._matRenewMode || 'mes' };
            }
        });

        if (!renewCfg) return;

        const targetDate = new Date(baseDate);
        if (renewCfg.mode === 'mes') {
            targetDate.setMonth(targetDate.getMonth() + renewCfg.meses);
        } else {
            targetDate.setDate(targetDate.getDate() + 30 * renewCfg.meses);
        }
        const newExpiryISO = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
        const newPretty = targetDate.toLocaleDateString('es-ES');

        if (window.isDemoMode === true) {
            const idx = (window.demoMasterAccounts || []).findIndex(m => m.id === masterId);
            if (idx !== -1) window.demoMasterAccounts[idx].expiryDate = newExpiryISO;
        } else {
            await updateDoc(doc(db, "masterAccounts", masterId), { expiryDate: newExpiryISO });
        }

        window.masterAlertShown = false;
        if (typeof window.playAgcSound === 'function') window.playAgcSound('renew');
        await window.renderMasterAccounts();
        window.showNotification(`✅ Matriz ${platformLabel} renovada hasta ${newPretty}`);
    } catch (err) {
        console.error("Error renovando cuenta matriz:", err);
        window.showNotification("❌ Error al renovar matriz: " + err.message);
    }
};

/* =========================================================
   MOTOR DE DETECCIÓN Y REEMPLAZO SEGURO DE PERFILES / CUPOS OCUPADOS EN MATRICES
   ========================================================= */
const escapeMatrixConflictHtml = (raw) => String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

async function fetchMasterAccountsAndActiveClients() {
    const masterMap = {};
    const masterList = [];
    let activeClients = [];

    if (window.isDemoMode === true) {
        (window.demoMasterAccounts || []).forEach(m => {
            if (!m || !m.id) return;
            const copy = { ...m };
            masterMap[m.id] = copy;
            masterList.push(copy);
        });
        activeClients = Array.isArray(clients) ? clients.filter(c => c && !c.archived) : [];
        return { masterMap, masterList, activeClients };
    }

    if (!currentUser?.uid) {
        return { masterMap, masterList, activeClients };
    }

    const [snapMat, snapCli] = await Promise.all([
        getDocs(query(collection(db, "masterAccounts"), where("userId", "==", currentUser.uid))),
        getDocs(query(collection(db, "clients"), where("userId", "==", currentUser.uid)))
    ]);

    snapMat.forEach(d => {
        const obj = { id: d.id, ...d.data() };
        masterMap[d.id] = obj;
        masterList.push(obj);
    });

    activeClients = snapCli.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(c => !c.archived);

    return { masterMap, masterList, activeClients };
}

function getClientEntriesLinkedToMaster(clientObj, masterId, masterData) {
    const entries = [];
    if (!clientObj || clientObj.archived || !masterId) return entries;

    const matEmailNorm = normalizeEmailForInventorySync(masterData?.email);
    const matPlat = getBasePlatformName(masterData?.platform || '');

    if (clientObj.multiAccounts && typeof clientObj.multiAccounts === 'object' && !Array.isArray(clientObj.multiAccounts)) {
        const multiEntries = Object.entries(clientObj.multiAccounts);
        multiEntries.forEach(([platKey, acc], idx) => {
            if (!acc) return;
            const profClean = String(acc.profile || '').trim();
            const isExplicitlyUnlinked = !acc.masterAccountId && (!profClean || profClean.toLowerCase() === 'sin asignar');
            const basePlatKey = getBasePlatformName(acc.platform || platKey);

            const linkedById = acc.masterAccountId === masterId;
            // Legacy root fallback solo para la primera pestaña si ninguna pestaña tiene masterAccountId propio
            const hasAnyExplicitMaster = multiEntries.some(([, a]) => Boolean(a && a.masterAccountId));
            const linkedByLegacyRoot = !hasAnyExplicitMaster && idx === 0 && !acc.masterAccountId && clientObj.linkedMasterId === masterId && accountsSharePlatformForInventory(basePlatKey, matPlat);
            const linkedByEmail = !isExplicitlyUnlinked && !acc.masterAccountId && !linkedByLegacyRoot && matEmailNorm && acc.email
                && normalizeEmailForInventorySync(acc.email) === matEmailNorm
                && accountsSharePlatformForInventory(basePlatKey, matPlat);

            if (linkedById || linkedByLegacyRoot || linkedByEmail) {
                entries.push({
                    source: 'multi',
                    platKey,
                    basePlatform: basePlatKey,
                    profileStr: profClean,
                    isCompleta: acc.saleType === 'Cuenta Completa' || acc.saleType === 'Completa',
                    accObj: acc
                });
            }
        });
        return entries;
    }

    const legacyProfClean = String(clientObj.accountProfile || '').trim();
    const legacyUnlinked = !clientObj.linkedMasterId && (!legacyProfClean || legacyProfClean.toLowerCase() === 'sin asignar');
    const legacyBasePlat = getBasePlatformName(clientObj.platform || '');
    const legacyById = clientObj.linkedMasterId === masterId;
    const legacyByEmail = !legacyUnlinked && !clientObj.linkedMasterId && matEmailNorm && clientObj.accountEmail
        && normalizeEmailForInventorySync(clientObj.accountEmail) === matEmailNorm
        && accountsSharePlatformForInventory(legacyBasePlat, matPlat);

    if (legacyById || legacyByEmail) {
        entries.push({
            source: 'legacy',
            platKey: null,
            basePlatform: legacyBasePlat,
            profileStr: legacyProfClean,
            isCompleta: clientObj.accountSaleType === 'Cuenta Completa' || clientObj.accountSaleType === 'Completa',
            accObj: null
        });
    }
    return entries;
}

function findMatrixSeatOrProfileConflict({ masterId, masterData, requestedProfile = '', isFullSale = false, excludeClientId = null, excludePlatKey = null, activeClients = [] }) {
    if (!masterId || !masterData) return { isConflict: false };
    const maxProfiles = Math.max(1, parseInt(masterData.maxProfiles, 10) || 1);
    const isInvite = Boolean(masterData.isInvite);

    const othersOnMaster = [];
    (activeClients || []).forEach(other => {
        if (!other || other.archived) return;
        const isExcludedClient = Boolean(excludeClientId && String(other.id) === String(excludeClientId));
        if (isExcludedClient && !excludePlatKey) return;

        let entries = getClientEntriesLinkedToMaster(other, masterId, masterData);
        if (isExcludedClient && excludePlatKey) {
            const cleanExclKey = String(excludePlatKey).replace(/\s+/g, ' ').trim().toLowerCase();
            entries = entries.filter(e => String(e.platKey || '').replace(/\s+/g, ' ').trim().toLowerCase() !== cleanExclKey);
        }
        if (entries.length > 0) {
            othersOnMaster.push({ client: other, entries });
        }
    });

    if (othersOnMaster.length === 0) return { isConflict: false };

    const totalOccupiedInviteSeats = othersOnMaster.reduce((sum, o) => sum + (o.entries.some(e => e.isCompleta) ? maxProfiles : o.entries.length), 0);

    if (isInvite) {
        const reqNums = (String(requestedProfile || '').match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n));
        if (reqNums.length > 0) {
            const exactSeatMatches = [];
            othersOnMaster.forEach(occ => {
                const occNums = occ.entries.flatMap(e => (String(e.profileStr || '').match(/\d+/g) || []).map(n => parseInt(n, 10)));
                const overlap = reqNums.filter(n => occNums.includes(n));
                if (overlap.length > 0) {
                    exactSeatMatches.push({ ...occ, overlappingNums: overlap });
                }
            });
            if (exactSeatMatches.length > 0) {
                const nums = [...new Set(exactSeatMatches.flatMap(x => x.overlappingNums))].sort((a, b) => a - b);
                return {
                    isConflict: true,
                    mode: 'invite_exact',
                    masterId,
                    masterData,
                    requestedProfile,
                    isFullSale,
                    seatLabel: nums.length > 1 ? `Cupos ${nums.join(', ')}` : `Cupo ${nums[0]}`,
                    overlappingNums: nums,
                    occupants: exactSeatMatches
                };
            }
        }

        if (isFullSale) {
            return {
                isConflict: true,
                mode: 'invite_full',
                masterId,
                masterData,
                requestedProfile,
                isFullSale: true,
                seatLabel: `Todos los cupos (${totalOccupiedInviteSeats} ocupado${totalOccupiedInviteSeats === 1 ? '' : 's'})`,
                overlappingNums: [],
                occupants: othersOnMaster.map(o => ({ ...o, overlappingNums: [] }))
            };
        }

        if (totalOccupiedInviteSeats >= maxProfiles) {
            const sortedOcc = [...othersOnMaster]
                .sort((a, b) => String(a.client.date || '9999-99-99').localeCompare(String(b.client.date || '9999-99-99')))
                .map(o => ({ ...o, overlappingNums: [] }));
            return {
                isConflict: true,
                mode: 'invite_capacity',
                masterId,
                masterData,
                requestedProfile,
                isFullSale: false,
                seatLabel: `Cupos llenos (${totalOccupiedInviteSeats}/${maxProfiles} ocupados)`,
                overlappingNums: [],
                occupants: sortedOcc
            };
        }

        return { isConflict: false };
    }

    // Matriz por Perfiles (1..maxProfiles)
    const allSlots = Array.from({ length: maxProfiles }, (_, idx) => idx + 1);
    const requestedNums = isFullSale
        ? allSlots
        : [...new Set((String(requestedProfile || '').match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n)))];

    if (!isFullSale && requestedNums.length === 0) return { isConflict: false };

    const conflictingOccupants = [];
    othersOnMaster.forEach(occ => {
        const occHasCompleta = occ.entries.some(e => e.isCompleta);
        const occNums = occHasCompleta
            ? allSlots
            : [...new Set(occ.entries.flatMap(e => (String(e.profileStr || '').match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n))))];

        const overlap = isFullSale
            ? (occNums.length > 0 ? occNums : [1])
            : requestedNums.filter(n => occNums.includes(n));

        if (overlap.length > 0 || occHasCompleta) {
            conflictingOccupants.push({
                ...occ,
                overlappingNums: overlap.length > 0 ? overlap : requestedNums
            });
        }
    });

    if (conflictingOccupants.length === 0) return { isConflict: false };

    const allOverlapping = [...new Set(conflictingOccupants.flatMap(o => o.overlappingNums))].sort((a, b) => a - b);
    const seatLabel = isFullSale
        ? `Cuenta Completa (perfiles ${allOverlapping.join(', ')})`
        : (allOverlapping.length > 1 ? `Perfiles ${allOverlapping.join(', ')}` : `Perfil ${allOverlapping[0] ?? requestedProfile}`);

    return {
        isConflict: true,
        mode: 'profile',
        masterId,
        masterData,
        requestedProfile,
        isFullSale,
        seatLabel,
        overlappingNums: allOverlapping,
        occupants: conflictingOccupants
    };
}

async function unlinkOccupantFromMatrixSlot(occupantRecord, { masterId, overlappingNums = [], evictAllOnMaster = false, evictSingleInviteEntry = false } = {}) {
    const oldClient = occupantRecord?.client;
    if (!oldClient || !oldClient.id || String(oldClient.id).startsWith('__')) return;

    const patch = {};

    if (oldClient.multiAccounts && typeof oldClient.multiAccounts === 'object' && !Array.isArray(oldClient.multiAccounts)) {
        const mAccs = JSON.parse(JSON.stringify(oldClient.multiAccounts));
        const allEntries = Array.isArray(occupantRecord.entries) ? occupantRecord.entries : [];
        const targetEntries = (evictSingleInviteEntry && allEntries.length > 1)
            ? [allEntries[allEntries.length - 1]]
            : allEntries;

        targetEntries.forEach(entry => {
            if (entry.source !== 'multi' || !entry.platKey || !mAccs[entry.platKey]) return;
            const cur = mAccs[entry.platKey];
            const prevNums = (String(cur.profile || '').match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n));
            const hasSpecificOverlap = overlappingNums.length > 0 && prevNums.some(n => overlappingNums.includes(n));
            if (!evictAllOnMaster && !evictSingleInviteEntry && overlappingNums.length > 0 && !entry.isCompleta && !hasSpecificOverlap) {
                return; // Conservar intactas las demás pestañas (ej. "HBO Max" en Perfil 1 cuando solo se libera "HBO Max (2)" en Perfil 2)
            }
            const remainingNums = (!evictAllOnMaster && !evictSingleInviteEntry && !entry.isCompleta && overlappingNums.length > 0)
                ? prevNums.filter(n => !overlappingNums.includes(n))
                : [];

            if (remainingNums.length > 0) {
                cur.profile = remainingNums.join(', ');
                cur.units = remainingNums.length;
                cur.masterAccountId = masterId;
            } else {
                cur.masterAccountId = null;
                cur.profile = '';
                cur.email = '';
                cur.password = '';
                cur.pin = '';
            }
        });

        patch.multiAccounts = mAccs;
        const firstPlatKey = String(oldClient.platform || '').split(',').map(p => p.trim()).find(p => mAccs[p]) || Object.keys(mAccs)[0];
        const primaryAcc = firstPlatKey ? mAccs[firstPlatKey] : null;
        if (primaryAcc) {
            patch.linkedMasterId = primaryAcc.masterAccountId || null;
            patch.accountProfile = primaryAcc.profile || '';
            patch.accountEmail = primaryAcc.email || '';
            patch.accountPassword = primaryAcc.password || '';
            patch.accountPin = primaryAcc.pin || '';
        } else if (oldClient.linkedMasterId === masterId) {
            patch.linkedMasterId = null;
            patch.accountProfile = '';
            patch.accountEmail = '';
            patch.accountPassword = '';
        }
    } else {
        const prevNums = (String(oldClient.accountProfile || '').match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n));
        const isOldCompleta = oldClient.accountSaleType === 'Cuenta Completa' || oldClient.accountSaleType === 'Completa';
        const remainingNums = (!evictAllOnMaster && !isOldCompleta && overlappingNums.length > 0)
            ? prevNums.filter(n => !overlappingNums.includes(n))
            : [];

        if (remainingNums.length > 0) {
            patch.accountProfile = remainingNums.join(', ');
            patch.accountUnits = remainingNums.length;
        } else {
            patch.linkedMasterId = null;
            patch.accountProfile = '';
            patch.accountEmail = '';
            patch.accountPassword = '';
            patch.accountPin = '';
        }
    }

    if (!window.isDemoMode && currentUser?.uid) {
        await updateDoc(doc(db, "clients", oldClient.id), patch);
    }

    const memIdx = clients.findIndex(x => x && x.id === oldClient.id);
    if (memIdx !== -1) {
        clients[memIdx] = { ...clients[memIdx], ...patch };
    }
}

window.confirmAndEvictOccupiedMatrixConflicts = async (conflictsList) => {
    const validConflicts = (Array.isArray(conflictsList) ? conflictsList : []).filter(c => c && c.isConflict);
    if (validConflicts.length === 0) return { confirmed: true, evictedCount: 0 };

    const isDark = document.body.classList.contains('dark-mode');
    const evictionPlan = [];

    for (const conflict of validConflicts) {
        const matPlat = escapeMatrixConflictHtml(conflict.masterData?.platform || 'Matriz');
        const matMail = escapeMatrixConflictHtml(conflict.masterData?.email || '');
        const seatText = escapeMatrixConflictHtml(conflict.seatLabel || 'Perfil seleccionado');
        const isMultiInviteChoice = conflict.mode === 'invite_capacity' && conflict.occupants.length > 1;

        const occupantsCardsHtml = conflict.occupants.map(occ => {
            const cName = escapeMatrixConflictHtml(occ.client?.name || 'Cliente sin nombre');
            const cPhone = escapeMatrixConflictHtml(occ.client?.phone || '');
            const cDate = escapeMatrixConflictHtml(occ.client?.date || 'Sin fecha');
            const profNote = !conflict.masterData?.isInvite && occ.overlappingNums?.length > 0
                ? `<span style="background:rgba(255,149,0,0.16); color:#FF9500; font-size:11px; font-weight:800; padding:2px 8px; border-radius:999px;">Perfil ${escapeMatrixConflictHtml(occ.overlappingNums.join(', '))}</span>`
                : `<span style="background:rgba(255,149,0,0.16); color:#FF9500; font-size:11px; font-weight:800; padding:2px 8px; border-radius:999px;">Ocupado</span>`;

            return `
                <div style="padding:10px 12px; border-radius:10px; background:var(--mac-surface-elevated, rgba(142,142,147,0.1)); border:1px solid var(--mac-border); display:flex; flex-direction:column; gap:4px; text-align:left;">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                        <strong style="font-size:13.5px; color:var(--mac-text-main); overflow-wrap:anywhere;">👤 ${cName}</strong>
                        ${profNote}
                    </div>
                    <div style="font-size:12px; color:var(--mac-text-secondary); display:flex; flex-wrap:wrap; gap:10px;">
                        ${cPhone ? `<span>📱 ${cPhone}</span>` : ''}
                        <span>📅 Vence: ${cDate}</span>
                    </div>
                </div>
            `;
        }).join('');

        const selectorHtml = isMultiInviteChoice ? `
            <div style="margin-top:10px; text-align:left;">
                <label for="swal-evict-occupant-select" style="display:block; font-size:12px; font-weight:700; color:var(--mac-text-main); margin-bottom:5px;">
                    Selecciona a qué cliente retirar para liberar 1 cupo:
                </label>
                <select id="swal-evict-occupant-select" style="width:100%; padding:10px; border-radius:8px; border:1px solid var(--mac-border); background:var(--mac-surface); color:var(--mac-text-main); font-size:13px; box-sizing:border-box;">
                    ${conflict.occupants.map((occ, idx) => `<option value="${idx}">👤 ${escapeMatrixConflictHtml(occ.client?.name || 'Cliente')} (Vence: ${escapeMatrixConflictHtml(occ.client?.date || '-')})</option>`).join('')}
                </select>
            </div>
        ` : '';

        const decision = await Swal.fire({
            icon: 'warning',
            title: '⚠️ Perfil / Espacio Ocupado',
            html: `
                <div style="text-align:left; font-size:13px; line-height:1.45; display:flex; flex-direction:column; gap:10px;">
                    <div style="padding:10px 12px; border-radius:10px; background:rgba(255,149,0,0.1); border:1px solid rgba(255,149,0,0.32);">
                        <div style="font-weight:800; color:var(--mac-text-main); margin-bottom:2px;">${matPlat} · <span style="font-weight:600; overflow-wrap:anywhere;">${matMail}</span></div>
                        <div style="color:#FF9500; font-weight:800; font-size:13.5px;">Espacio en conflicto: ${seatText}</div>
                    </div>
                    <div style="font-size:12.5px; color:var(--mac-text-secondary); font-weight:600;">
                        Actualmente ocupado por:
                    </div>
                    <div style="display:flex; flex-direction:column; gap:7px; max-height:185px; overflow-y:auto; padding-right:2px;">
                        ${occupantsCardsHtml}
                    </div>
                    ${selectorHtml}
                    <p style="margin:2px 0 0 0; font-size:12px; color:var(--mac-text-secondary);">
                        ¿Deseas desvincular al cliente actual de este espacio y asignarlo al nuevo?
                    </p>
                </div>
            `,
            showCancelButton: true,
            confirmButtonText: 'Sí, sacar al actual y asignar nuevo',
            cancelButtonText: 'No, fue un error',
            confirmButtonColor: '#FF9500',
            cancelButtonColor: '#6B7280',
            reverseButtons: false,
            customClass: {
                popup: 'swal-matrix-conflict-popup',
                actions: 'swal-matrix-conflict-actions',
                confirmButton: 'swal-matrix-conflict-confirm',
                cancelButton: 'swal-matrix-conflict-cancel'
            },
            background: isDark ? '#1c1c1e' : '#ffffff',
            color: isDark ? '#ffffff' : '#000000',
            preConfirm: () => {
                if (isMultiInviteChoice) {
                    const selIdx = parseInt(document.getElementById('swal-evict-occupant-select')?.value, 10) || 0;
                    return { selectedIdx: selIdx };
                }
                return { selectedIdx: -1 };
            }
        });

        if (!decision.isConfirmed) {
            return { confirmed: false, evictedCount: 0 };
        }

        const chosenOccupants = (isMultiInviteChoice && decision.value?.selectedIdx >= 0 && conflict.occupants[decision.value.selectedIdx])
            ? [conflict.occupants[decision.value.selectedIdx]]
            : conflict.occupants;

        evictionPlan.push({
            conflict,
            occupantsToEvict: chosenOccupants
        });
    }

    let evictedCount = 0;
    for (const step of evictionPlan) {
        const { conflict, occupantsToEvict } = step;
        const evictSingleInviteEntry = Boolean(conflict.mode === 'invite_capacity' && !conflict.isFullSale);
        const evictAllOnMaster = Boolean((conflict.masterData?.isInvite && !evictSingleInviteEntry) || conflict.isFullSale);

        for (const occ of occupantsToEvict) {
            await unlinkOccupantFromMatrixSlot(occ, {
                masterId: conflict.masterId,
                overlappingNums: conflict.overlappingNums || [],
                evictAllOnMaster,
                evictSingleInviteEntry
            });
            evictedCount++;
        }

        if (!window.isDemoMode && currentUser?.uid) {
            await updateDoc(doc(db, "masterAccounts", conflict.masterId), { lastReassignedAt: Date.now() }).catch(() => { });
        }

        await window.removeOccupiedMatrixProfilesFromInventory(
            conflict.masterData?.platform || '',
            conflict.masterData?.email || '',
            conflict.isFullSale ? 'all' : conflict.requestedProfile,
            { masterId: conflict.masterId }
        );
    }

    if (typeof window.renderTable === 'function') window.renderTable();
    if (typeof window.renderInventory === 'function') window.renderInventory();
    if (document.getElementById('matricesSection')?.classList.contains('active-section') && typeof window.renderMasterAccounts === 'function') {
        await window.renderMasterAccounts();
    }

    return { confirmed: true, evictedCount };
};

// 7. ACCIÓN PARA SALTAR AL FORMULARIO DE CLIENTE DESDE LA MATRIZ (CON VALIDACIÓN DE OCUPACIÓN Y LIMPIEZA DE STOCK)
window.vincularClienteAMatriz = async (masterId, platform, email, pass, profileNum, matCost = 0, matMaxProfiles = 1) => {
    try {
        const { masterMap, activeClients } = await fetchMasterAccountsAndActiveClients();
        const matData = masterMap[masterId] || {
            id: masterId,
            platform,
            email,
            pass,
            cost: matCost,
            maxProfiles: matMaxProfiles,
            isInvite: profileNum === 'Invitación'
        };

        const slotConflict = findMatrixSeatOrProfileConflict({
            masterId,
            masterData: matData,
            requestedProfile: String(profileNum ?? ''),
            isFullSale: false,
            excludeClientId: null,
            activeClients
        });

        if (slotConflict.isConflict) {
            if (window.checkDemo && window.checkDemo()) return;
            const evictRes = await window.confirmAndEvictOccupiedMatrixConflicts([slotConflict]);
            if (!evictRes.confirmed) return;
        }
    } catch (err) {
        console.error("Error verificando disponibilidad en matriz:", err);
    }

    variablesEnlaceMatriz.masterId = masterId;
    variablesEnlaceMatriz.profileNum = profileNum;

    editingClientId = null;
    document.getElementById('clientForm').reset();
    window.setDefaultYear2026(true);
    document.getElementById('clientName').value = (profileNum === 'Invitación' || profileNum === 'N/A') ? "Cliente Invitación" : ("Perfil " + profileNum);

    // --- LÓGICA NUEVA: CÁLCULO DE INVERSIÓN AUTOMÁTICA ---
    const costInput = document.getElementById('clientCost');
    if (costInput) {
        const costoCalculado = matMaxProfiles > 0 ? (matCost / matMaxProfiles) : 0;
        costInput.value = costoCalculado.toFixed(2); // Redondeado a 2 decimales
    }
    // -----------------------------------------------------

    const cbs = document.querySelectorAll('#checkboxDropdown input');
    cbs.forEach(cb => cb.checked = false);
    cbs.forEach(cb => { if (cb.value === platform) cb.checked = true; });
    const selectText = document.getElementById('selectText');
    if (selectText) {
        selectText.textContent = platform;
        selectText.classList.add('has-selection');
    }
    if (typeof window.updateProviderDropdown === 'function') window.updateProviderDropdown();

    multiAccData = {};
    multiAccData[platform] = window.getDefaultAccData();
    multiAccData[platform].email = email;
    multiAccData[platform].password = pass;
    multiAccData[platform].profile = profileNum.toString();
    multiAccData[platform].pin = '';
    multiAccData[platform].units = 1;
    multiAccData[platform].saleType = 'Perfil';
    multiAccData[platform].masterAccountId = masterId; // Asegura el enlace en el nuevo sistema

    // --- Detectar y dar de baja automáticamente del Inventario el perfil/cupo asignado ---
    window.removeOccupiedMatrixProfilesFromInventory(platform, email, profileNum, {
        masterId,
        assignInventoryIdTarget: multiAccData[platform]
    });

    const btnAcc = document.getElementById('btnAccountData');
    if (btnAcc) {
        btnAcc.innerText = `✅ Datos de Cuenta (1 ud)`;
        btnAcc.style.backgroundColor = "var(--mac-green)";
        btnAcc.style.color = "white";
    }

    window.switchMainTab('clientes');
    window.openClientFormMobile?.(true);
    document.getElementById('clientForm').scrollIntoView({ behavior: 'smooth' });
    window.showNotification("Completa el teléfono y el precio de venta para guardar.");
};
/* --- MODAL PARA VINCULAR CLIENTE SUELTO A MATRIZ (SOPORTA PESTAÑAS DUPLICADAS "HBO Max (2)") --- */
window.openLinkModal = async (clientId, clientPlatform) => {
    try {
        // 1. Obtenemos el cliente para respetar sus datos previos (multiAccounts)
        const c = clients.find(x => x.id === clientId);
        if (!c) return window.showNotification("Cliente no encontrado.");

        // 2. Obtenemos las Cuentas Matrices disponibles indexadas por plataforma base (con soporte Modo Demo)
        const masterDataMap = {};
        const matricesPorPlataforma = {};
        const allLoadedMatrices = [];

        const registerCandidateMatrix = (matObj) => {
            if (!matObj || !matObj.id) return;
            masterDataMap[matObj.id] = matObj;
            allLoadedMatrices.push(matObj);
            const baseKey = getBasePlatformName(matObj.platform || '').toLowerCase();
            if (baseKey) {
                if (!matricesPorPlataforma[baseKey]) matricesPorPlataforma[baseKey] = [];
                matricesPorPlataforma[baseKey].push(matObj);
            }
        };

        if (window.isDemoMode === true) {
            (window.demoMasterAccounts || []).forEach(mat => {
                registerCandidateMatrix({ ...mat });
            });
        } else {
            const qMat = query(collection(db, "masterAccounts"), where("userId", "==", currentUser.uid));
            const snapMat = await getDocs(qMat);
            snapMat.forEach(docSnap => {
                registerCandidateMatrix({ id: docSnap.id, ...docSnap.data() });
            });
        }

        window.onSwalLinkMatrixChange = (idx) => {
            const sel = document.getElementById(`swal-matriz-${idx}`);
            const inp = document.getElementById(`swal-perfil-${idx}`);
            if (!sel || !inp) return;
            const mId = sel.value;
            const isInviteMat = Boolean(mId && masterDataMap[mId]?.isInvite);
            inp.style.display = (!mId || isInviteMat) ? 'none' : 'block';
        };

        // 3. Construir lista única de pestañas (ej. ["HBO Max", "HBO Max (2)"]) respetando multiAccounts
        const plataformas = buildUniqueClientPlatformTabs(c, clientPlatform || c.platform);
        const escapeLinkHtml = (s) => String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

        let htmlContenido = `<p style="font-size: 13px; color: var(--mac-text-secondary); text-align: left; margin-bottom: 15px;">Este cliente tiene <b>${plataformas.length}</b> plataforma(s) / perfil(es). Puedes vincular cada pestaña de forma independiente a su Cuenta Matriz.</p>`;

        let hasAnyMatrix = false;

        plataformas.forEach((plat, index) => {
            const basePlatName = getBasePlatformName(plat);
            const basePlatKey = basePlatName.toLowerCase();
            let matricesDisponibles = matricesPorPlataforma[basePlatKey] ? [...matricesPorPlataforma[basePlatKey]] : [];
            if (matricesDisponibles.length === 0 && basePlatName) {
                matricesDisponibles = allLoadedMatrices.filter(m => accountsSharePlatformForInventory(m.platform, basePlatName));
            }

            const isDupTab = hasDuplicatePlatformSuffix(plat);
            const dupHintHtml = isDupTab
                ? ` <span class="matrix-dup-tab-badge">Base: ${escapeLinkHtml(basePlatName)}</span>`
                : '';

            htmlContenido += `<div style="background: var(--mac-gray); padding: 12px; border-radius: 8px; margin-bottom: 15px; border: 1px solid var(--mac-border); text-align: left;">`;
            htmlContenido += `<h4 style="margin: 0 0 10px 0; color: var(--mac-blue); font-size: 14px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px;"><i class='bx bx-tv'></i> <span>${escapeLinkHtml(plat)}</span>${dupHintHtml}</h4>`;

            if (matricesDisponibles.length > 0) {
                hasAnyMatrix = true;

                // Preselección independiente por pestaña en multiAccounts
                let matrizActual = '';
                let perfilActual = '';
                if (c.multiAccounts && c.multiAccounts[plat]) {
                    matrizActual = c.multiAccounts[plat].masterAccountId || '';
                    perfilActual = c.multiAccounts[plat].profile || '';
                } else if (!c.multiAccounts && index === 0 && c.linkedMasterId) {
                    matrizActual = c.linkedMasterId;
                    perfilActual = c.accountProfile || '';
                }

                let optionsHTML = '<option value="">-- No vincular esta plataforma --</option>';
                matricesDisponibles.forEach(mat => {
                    const selected = matrizActual === mat.id ? 'selected' : '';
                    const tagTipo = mat.isInvite ? ' [Invitación]' : '';
                    optionsHTML += `<option value="${escapeLinkHtml(mat.id)}" ${selected}>${escapeLinkHtml(mat.platform)} - ${escapeLinkHtml(mat.email)}${tagTipo}</option>`;
                });

                const hideProfileInitially = !matrizActual || Boolean(masterDataMap[matrizActual]?.isInvite);

                htmlContenido += `
                    <select id="swal-matriz-${index}" data-tab-index="${index}" onchange="window.onSwalLinkMatrixChange(${index})" style="width: 100%; padding: 10px; border-radius: 6px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-main); outline:none; box-sizing: border-box;">
                        ${optionsHTML}
                    </select>
                    <input id="swal-perfil-${index}" value="${escapeLinkHtml(perfilActual)}" placeholder="N° de Perfil (Ej: 1, 2, J3)" style="display: ${hideProfileInitially ? 'none' : 'block'}; margin-top: 8px; width: 100%; padding: 10px; border-radius: 6px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-main); box-sizing: border-box; outline:none;">
                `;
            } else {
                htmlContenido += `<p style="margin: 0; font-size: 12px; color: var(--mac-orange);">⚠️ No tienes cuentas matrices creadas para ${escapeLinkHtml(basePlatName || plat)}.</p>`;
            }
            htmlContenido += `</div>`;
        });

        if (!hasAnyMatrix) {
            return window.showNotification("No tienes Cuentas Matrices creadas para las plataformas de este cliente.");
        }

        const { value: formValues } = await Swal.fire({
            title: '🔗 Vincular a Matrices',
            html: `<div style="max-height: 60vh; overflow-y: auto; overflow-x: hidden; padding-right: 5px;">${htmlContenido}</div>`,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Guardar Vínculos',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#007AFF',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
            preConfirm: () => {
                const resultados = [];
                const slotsUsedPerMaster = {};
                const inviteCountPerMaster = {};

                for (let i = 0; i < plataformas.length; i++) {
                    const matSelect = document.getElementById(`swal-matriz-${i}`);
                    const perfInput = document.getElementById(`swal-perfil-${i}`);
                    const tabName = plataformas[i];

                    if (matSelect) {
                        const matrizId = matSelect.value;
                        const matObj = matrizId ? masterDataMap[matrizId] : null;
                        const isInviteMat = Boolean(matObj?.isInvite);
                        let perfil = perfInput ? perfInput.value.trim() : '';

                        if (matrizId !== "" && isInviteMat && !perfil) {
                            perfil = 'Invitación';
                        } else if (matrizId !== "" && !isInviteMat && (!perfil || !/\d/.test(perfil))) {
                            Swal.showValidationMessage(`El perfil para ${tabName} debe contener al menos un NÚMERO (Ej: 1, 2, J3).`);
                            return false;
                        }

                        if (matrizId !== "" && matObj) {
                            if (isInviteMat) {
                                inviteCountPerMaster[matrizId] = (inviteCountPerMaster[matrizId] || 0) + 1;
                                const maxCap = Math.max(1, parseInt(matObj.maxProfiles, 10) || 1);
                                if (inviteCountPerMaster[matrizId] > maxCap) {
                                    Swal.showValidationMessage(`La matriz ${matObj.platform} (${matObj.email}) solo tiene ${maxCap} cupo(s) en total.`);
                                    return false;
                                }
                            } else {
                                const reqNums = (perfil.match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n));
                                if (!slotsUsedPerMaster[matrizId]) slotsUsedPerMaster[matrizId] = new Map();
                                for (const n of reqNums) {
                                    if (slotsUsedPerMaster[matrizId].has(n)) {
                                        const prevTab = slotsUsedPerMaster[matrizId].get(n);
                                        Swal.showValidationMessage(`⚠️ El Perfil ${n} de ${matObj.email} está repetido entre "${prevTab}" y "${tabName}". Asigna un perfil distinto a cada pestaña.`);
                                        return false;
                                    }
                                    slotsUsedPerMaster[matrizId].set(n, tabName);
                                }
                            }
                        }

                        resultados.push({
                            plataforma: tabName,
                            matrizId: matrizId,
                            perfil: perfil
                        });
                    }
                }
                return resultados;
            }
        });

        if (formValues && formValues.length > 0) {
            if (window.checkDemo && window.checkDemo()) return;

            // Verificar conflictos contra otros clientes activos y contra pestañas previas de este mismo cliente sin pisar el primer perfil
            const { activeClients: linkActiveClients } = await fetchMasterAccountsAndActiveClients();
            const simulatedActiveClients = linkActiveClients.filter(cl => String(cl.id) !== String(clientId));
            const linkConflicts = [];

            for (let idxV = 0; idxV < formValues.length; idxV++) {
                const vinculo = formValues[idxV];
                if (!vinculo.matrizId) continue;
                const matrizSeleccionada = masterDataMap[vinculo.matrizId];
                if (!matrizSeleccionada) continue;
                const existingAccForPlat = (c.multiAccounts && c.multiAccounts[vinculo.plataforma]) ? c.multiAccounts[vinculo.plataforma] : {};
                const isFullSale = existingAccForPlat.saleType === 'Cuenta Completa' || existingAccForPlat.saleType === 'Completa';

                const conflict = findMatrixSeatOrProfileConflict({
                    masterId: vinculo.matrizId,
                    masterData: matrizSeleccionada,
                    requestedProfile: vinculo.perfil,
                    isFullSale,
                    excludeClientId: null,
                    activeClients: simulatedActiveClients
                });
                if (conflict.isConflict) {
                    linkConflicts.push(conflict);
                }

                // Registrar la pestaña procesada en el estado simulado para recalcular cupos de forma exacta en las siguientes pestañas
                simulatedActiveClients.push({
                    id: `__linking_${clientId}_${idxV}`,
                    name: `${c.name || 'Cliente'} (${vinculo.plataforma})`,
                    phone: c.phone || '',
                    date: existingAccForPlat.date || c.date || '',
                    archived: false,
                    multiAccounts: {
                        [vinculo.plataforma]: {
                            ...existingAccForPlat,
                            masterAccountId: vinculo.matrizId,
                            profile: vinculo.perfil,
                            saleType: existingAccForPlat.saleType || 'Perfil'
                        }
                    }
                });
            }

            if (linkConflicts.length > 0) {
                const evictRes = await window.confirmAndEvictOccupiedMatrixConflicts(linkConflicts);
                if (!evictRes.confirmed) {
                    return;
                }
            }

            let multiAccounts = (c.multiAccounts && typeof c.multiAccounts === 'object')
                ? JSON.parse(JSON.stringify(c.multiAccounts))
                : {};

            if (!c.multiAccounts || Object.keys(multiAccounts).length === 0) {
                plataformas.forEach((p, idxP) => {
                    multiAccounts[p] = {
                        ...window.getDefaultAccData(),
                        email: idxP === 0 ? (c.accountEmail || '') : '',
                        password: idxP === 0 ? (c.accountPassword || '') : '',
                        profile: idxP === 0 ? (c.accountProfile || '') : '',
                        pin: idxP === 0 ? (c.accountPin || '') : '',
                        units: 1,
                        months: c.accountMonths || 1,
                        deviceName: idxP === 0 ? (c.accountDeviceName || '') : '',
                        deviceType: idxP === 0 ? (c.accountDeviceType || '') : '',
                        saleType: c.accountSaleType || 'Perfil',
                        date: c.date || ''
                    };
                });
            }

            const rootUpdates = {};
            const syncedPlatformStr = plataformas.join(', ');
            if (syncedPlatformStr && syncedPlatformStr !== c.platform) {
                rootUpdates.platform = syncedPlatformStr;
            }

            formValues.forEach((vinculo, idxV) => {
                const tabKey = vinculo.plataforma;
                if (!multiAccounts[tabKey]) {
                    multiAccounts[tabKey] = {
                        ...window.getDefaultAccData(),
                        date: c.date || ''
                    };
                }

                if (vinculo.matrizId === "") {
                    multiAccounts[tabKey].masterAccountId = null;
                    if (idxV === 0) {
                        rootUpdates.linkedMasterId = null;
                    }
                } else {
                    const matrizSeleccionada = masterDataMap[vinculo.matrizId];
                    multiAccounts[tabKey].masterAccountId = vinculo.matrizId;
                    multiAccounts[tabKey].profile = vinculo.perfil;
                    if (!matrizSeleccionada.isInvite) {
                        multiAccounts[tabKey].email = matrizSeleccionada.email;
                        multiAccounts[tabKey].password = matrizSeleccionada.pass;
                    }

                    if (idxV === 0) {
                        rootUpdates.linkedMasterId = vinculo.matrizId;
                        rootUpdates.accountProfile = vinculo.perfil;
                        if (!matrizSeleccionada.isInvite) {
                            rootUpdates.accountEmail = matrizSeleccionada.email;
                            rootUpdates.accountPassword = matrizSeleccionada.pass;
                        }
                    }
                }
            });

            // Guardar todas las pestañas de forma independiente en Firestore
            await updateDoc(doc(db, "clients", clientId), {
                multiAccounts: multiAccounts,
                ...rootUpdates
            });

            // Actualizar copia local inmediata antes de recalcular ocupación e inventario
            const localClientIdx = clients.findIndex(cl => cl && cl.id === clientId);
            if (localClientIdx !== -1) {
                clients[localClientIdx] = {
                    ...clients[localClientIdx],
                    multiAccounts,
                    ...rootUpdates
                };
            }

            // Sincronizar marca de actualización en matrices vinculadas y dar de baja del inventario los perfiles ocupados
            const refreshedActiveClients = clients.filter(cl => cl && !cl.archived);
            for (const vinculo of formValues) {
                if (!vinculo.matrizId) continue;
                const matrizSeleccionada = masterDataMap[vinculo.matrizId];
                if (!matrizSeleccionada) continue;
                await updateDoc(doc(db, "masterAccounts", vinculo.matrizId), { lastAssignedAt: Date.now() }).catch(() => { });

                const accLinked = multiAccounts[vinculo.plataforma] || {};
                const isFullSale = accLinked.saleType === 'Cuenta Completa' || accLinked.saleType === 'Completa';
                let slotsToClean = isFullSale ? 'all' : vinculo.perfil;

                if (matrizSeleccionada.isInvite) {
                    const currentOccupied = refreshedActiveClients.reduce(
                        (sum, cl) => sum + getClientEntriesLinkedToMaster(cl, vinculo.matrizId, matrizSeleccionada).length,
                        0
                    );
                    if (currentOccupied >= (parseInt(matrizSeleccionada.maxProfiles, 10) || 1)) {
                        slotsToClean = 'all';
                    }
                }

                await window.removeOccupiedMatrixProfilesFromInventory(
                    matrizSeleccionada.platform || getBasePlatformName(vinculo.plataforma),
                    matrizSeleccionada.email,
                    slotsToClean,
                    { masterId: vinculo.matrizId }
                );
            }

            if (typeof window.invalidateMasterAccountsCache === 'function') {
                window.invalidateMasterAccountsCache();
            }
            window.showNotification("✅ Vínculos guardados y datos actualizados.");
            await loadUserClients();
            if (typeof window.renderInventory === 'function') window.renderInventory();
            if (typeof window.renderMasterAccounts === 'function' && document.getElementById('masterAccountsList')) {
                window.renderMasterAccounts();
            }
        }

    } catch (e) {
        window.showNotification("Error al vincular: " + e.message);
    }
};
/* --- EDITAR CLIENTE DIRECTO DESDE LA MATRIZ --- */
window.editarClienteDesdeMatriz = (clientId) => {
    // 1. Cambiamos a la vista de "Mis Clientes"
    window.switchMainTab('clientes');

    // 2. Ejecutamos tu función original de edición
    window.startEdit(clientId);

    // 3. Expandimos en móvil y hacemos scroll suave hacia el formulario
    window.openClientFormMobile?.(true);
    document.getElementById('clientForm').scrollIntoView({ behavior: 'smooth' });

    window.showNotification("✏️ Modo edición activado.");
};

// Ejecutamos el detector apenas se lee el archivo
checkPublicStore();

/* --- FUNCIONES DEL MODAL DEL BOT (ADMIN GLOBAL) --- */
window.abrirModalAdminBot = () => {
    document.getElementById('adminBotModal').style.display = 'flex';
    document.getElementById('adminBotStatus').innerText = "Haz clic en Generar QR para empezar.";
    document.getElementById('adminBotStatus').style.color = "var(--mac-text-secondary)";
    document.getElementById('adminBotQrImage').style.display = 'none';
};

window.generarQrAdmin = async () => {
    const statusEl = document.getElementById('adminBotStatus');
    const qrImgEl = document.getElementById('adminBotQrImage');

    statusEl.innerText = "⏳ Generando código QR...";
    statusEl.style.color = "var(--mac-orange)";
    qrImgEl.style.display = 'none';

    try {
        // 🔥 CORRECCIÓN: Ahora usa tu UID real para que el cron job de cobranza te reconozca
        const response = await fetch(`https://bot.panelagc.com/api/conectar/${currentUser.uid}`);

        const data = await response.json().catch(() => null);

        if (!response.ok && data?.status !== 'error') {
            throw new Error(`Error HTTP: ${response.status}`);
        }

        if (data?.status === 'qr') {
            qrImgEl.src = data.qr;
            qrImgEl.style.display = 'block';
            statusEl.innerText = "📱 Escanea este código con el WhatsApp administrador.";
            statusEl.style.color = "var(--mac-text-main)";
        } else if (data?.status === 'conectado') {
            qrImgEl.style.display = 'none';
            statusEl.innerText = "✅ " + data.message;
            statusEl.style.color = "var(--mac-green)";
        } else if (data?.status === 'error') {
            qrImgEl.style.display = 'none';
            statusEl.innerText = `❌ ${data.message || 'No se pudo generar el QR. Intenta nuevamente.'}`;
            statusEl.style.color = "var(--mac-red)";
        } else {
            qrImgEl.style.display = 'none';
            statusEl.innerText = "⚠️ Respuesta inesperada del servidor.";
            statusEl.style.color = "var(--mac-orange)";
        }

    } catch (error) {
        qrImgEl.style.display = 'none';
        statusEl.innerText = "❌ Error al contactar al servidor. Revisa la consola.";
        statusEl.style.color = "var(--mac-red)";
        console.error("Error en generarQrAdmin:", error);
    }
};

function collectMasterOccupiedProfileNumbers(masterId, matData, activeClients) {
    const maxProfiles = Math.max(1, parseInt(matData?.maxProfiles, 10) || 1);
    const occupiedSet = new Set();
    let fullAccountOccupied = false;

    (activeClients || []).forEach(c => {
        if (!c || c.archived) return;
        const entries = getClientEntriesLinkedToMaster(c, masterId, matData);
        entries.forEach(entry => {
            if (entry.isCompleta) {
                fullAccountOccupied = true;
                return;
            }
            const nums = String(entry.profileStr || '').match(/\d+/g) || [];
            nums.forEach(n => {
                const parsed = parseInt(n, 10);
                if (parsed >= 1 && parsed <= maxProfiles) occupiedSet.add(parsed);
            });
        });
    });

    if (fullAccountOccupied) {
        for (let i = 1; i <= maxProfiles; i++) occupiedSet.add(i);
    }

    return occupiedSet;
}

window.sendFreeProfilesToInventory = async (masterId) => {
    if (window.checkDemo && window.checkDemo()) return;
    try {
        const docSnap = await getDoc(doc(db, "masterAccounts", masterId));
        if (!docSnap.exists()) return;
        const mat = docSnap.data();
        const maxProfiles = Math.max(1, parseInt(mat.maxProfiles, 10) || 1);

        // Consultar TODOS los clientes activos del vendedor para detectar vínculos en multiAccounts, linkedMasterId y correo+plataforma
        const qCli = query(collection(db, "clients"), where("userId", "==", currentUser.uid));
        const snapCli = await getDocs(qCli);
        const activeClients = snapCli.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .filter(c => !c.archived);

        const occupiedSet = collectMasterOccupiedProfileNumbers(masterId, mat, activeClients);

        const originalStock = Array.isArray(currentUserData.inventory) ? [...currentUserData.inventory] : [];
        // Si en inventario había quedado algún perfil ahora ocupado de esta matriz, lo depuramos al mismo tiempo
        const cleanedStock = occupiedSet.size > 0
            ? filterOutOccupiedMatrixSlotsFromStock(originalStock, {
                platform: mat.platform,
                email: mat.email,
                occupiedSlotsOrAll: Array.from(occupiedSet),
                masterId
            })
            : [...originalStock];

        const matEmailNorm = normalizeEmailForInventorySync(mat.email);
        let alreadyInStockCount = 0;
        const profilesToMove = [];

        for (let i = 1; i <= maxProfiles; i++) {
            if (occupiedSet.has(i)) continue;

            const alreadyExistsInStock = cleanedStock.some(item => {
                if (!item) return false;
                const sameMaster = (item.masterAccountId && item.masterAccountId === masterId)
                    || (normalizeEmailForInventorySync(item.email) === matEmailNorm && accountsSharePlatformForInventory(item.platform, mat.platform));
                if (!sameMaster) return false;
                return extractProfileNumbersList(item.profile).includes(String(i));
            });

            if (alreadyExistsInStock) {
                alreadyInStockCount++;
                continue;
            }

            profilesToMove.push({
                id: 'acc_' + Date.now() + '_' + i,
                masterAccountId: masterId,
                platform: mat.platform,
                type: 'Perfil',
                months: 1,
                email: mat.email,
                pass: mat.pass,
                profile: String(i),
                pin: 'N/A',
                status: 'libre'
            });
        }

        if (profilesToMove.length > 0) {
            // 🛑 INTERCEPCIÓN MASIVA DEL MOTOR DE MAPPING
            const canSave = await window.checkAndLinkStockRules(profilesToMove);
            if (!canSave) {
                window.showNotification("Operación cancelada. Debes vincular el stock.");
                return;
            }

            const finalStock = [...cleanedStock, ...profilesToMove];
            await updateDoc(doc(db, "users", currentUser.uid), { inventory: finalStock });
            currentUserData.inventory = finalStock;
            const omittedNote = occupiedSet.size > 0 ? ` (se omitieron ${occupiedSet.size} ocupado${occupiedSet.size === 1 ? '' : 's'})` : '';
            window.showNotification(`📦 Se enviaron ${profilesToMove.length} perfil(es) libre(s) de ${mat.platform} al inventario${omittedNote}.`);
            window.renderInventory();
        } else {
            if (cleanedStock.length !== originalStock.length) {
                await updateDoc(doc(db, "users", currentUser.uid), { inventory: cleanedStock });
                currentUserData.inventory = cleanedStock;
                window.renderInventory();
            }
            if (alreadyInStockCount > 0) {
                window.showNotification(`ℹ️ Los ${alreadyInStockCount} perfil(es) libre(s) de esta matriz ya están en tu inventario.`);
            } else {
                window.showNotification(`⚠️ Todos los perfiles (${maxProfiles}/${maxProfiles}) de esta matriz ya están ocupados.`);
            }
        }
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};
/* ==========================================================================
   MOTOR DE GRÁFICOS ANALÍTICOS (APEXCHARTS)
   ========================================================================== */
let revenueChartInst = null;
let platformChartInst = null;
let funnelChartInst = null;

window.renderCharts = (totalIncome, totalCost, totalProfit, filter = 'proyeccion') => {
    const isDark = document.body.classList.contains('dark-mode');
    const textColor = isDark ? '#9CA3AF' : '#6B7280';
    const textMainColor = isDark ? '#F9FAFB' : '#111827';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)';
    const strokeColor = isDark ? '#1C1F26' : '#FFFFFF';
    const commonOptions = { theme: { mode: isDark ? 'dark' : 'light' }, tooltip: { theme: isDark ? 'dark' : 'light' } };

    // --- 1. RADAR INTELIGENTE DE SECCIÓN ---
    const isFinance = document.getElementById('financeSection') && document.getElementById('financeSection').classList.contains('active-section');

    const revChartId = isFinance ? '#revenueChartFin' : '#revenueChart';
    const platChartId = isFinance ? '#platformChartFin' : '#platformChart';
    const funChartId = isFinance ? '#funnelChartFin' : '#funnelChart';

    const lblTitleId = isFinance ? 'chartHeaderLabelFin' : 'chartHeaderLabel';
    const lblTagId = isFinance ? 'chartHeaderTagFin' : 'chartHeaderTag';
    const lblTotalId = isFinance ? 'chartHeaderTotalFin' : 'chartHeaderTotal';

    const today = new Date(); today.setHours(0, 0, 0, 0);
    let catLabels = [];
    let chartData = [];
    let labelTitle = '';
    let tagHtml = '';

    // CONSTRUCTOR DE EJES Y DATOS SEGÚN EL FILTRO
    if (filter === 'proyeccion') {
        labelTitle = 'Dinero por cobrar (Próx. 14 Días)';
        tagHtml = `+ Proyección <i class='bx bx-trending-up'></i>`;
        for (let i = 0; i < 14; i++) {
            let d = new Date(today); d.setDate(today.getDate() + i);
            catLabels.push(d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }));
            let sum = 0;
            clients.forEach(c => {
                const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
                if (exp.getTime() === d.getTime()) sum += (c.price || 0) * (c.accountUnits || 1);
            });
            chartData.push(sum);
        }
    } else if (filter === 'hoy') {
        labelTitle = 'Ingresos de Hoy';
        tagHtml = `Solo Hoy <i class='bx bx-check'></i>`;
        catLabels = ['Ayer', 'Hoy'];
        let sumAyer = 0, sumHoy = 0;
        let ayer = new Date(today); ayer.setDate(today.getDate() - 1);
        clients.forEach(c => {
            const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
            const fechaPago = new Date(exp); fechaPago.setMonth(fechaPago.getMonth() - (c.accountMonths || 1));
            if (fechaPago.getTime() === today.getTime()) sumHoy += (c.price || 0) * (c.accountUnits || 1);
            if (fechaPago.getTime() === ayer.getTime()) sumAyer += (c.price || 0) * (c.accountUnits || 1);
        });
        chartData = [sumAyer, sumHoy];
    } else if (filter === 'semana') {
        labelTitle = 'Ingresos (Últimos 7 días)';
        tagHtml = `Esta Semana <i class='bx bx-calendar'></i>`;
        for (let i = 6; i >= 0; i--) {
            let d = new Date(today); d.setDate(today.getDate() - i);
            catLabels.push(d.toLocaleDateString('es-ES', { weekday: 'short' }));
            let sum = 0;
            clients.forEach(c => {
                const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
                const fechaPago = new Date(exp); fechaPago.setMonth(fechaPago.getMonth() - (c.accountMonths || 1));
                if (fechaPago.getTime() === d.getTime()) sum += (c.price || 0) * (c.accountUnits || 1);
            });
            chartData.push(sum);
        }
    } else if (filter === 'mes') {
        labelTitle = 'Ingresos del Mes (Por Semanas)';
        tagHtml = `Este Mes <i class='bx bx-bar-chart'></i>`;
        catLabels = ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4'];
        let weeks = [0, 0, 0, 0];
        clients.forEach(c => {
            const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
            const fechaPago = new Date(exp); fechaPago.setMonth(fechaPago.getMonth() - (c.accountMonths || 1));
            if (fechaPago.getMonth() === today.getMonth() && fechaPago.getFullYear() === today.getFullYear()) {
                let w = Math.floor((fechaPago.getDate() - 1) / 7);
                if (w > 3) w = 3;
                weeks[w] += (c.price || 0) * (c.accountUnits || 1);
            }
        });
        chartData = weeks;
    } else if (filter === 'anio') {
        labelTitle = 'Ingresos del Año (Por Meses)';
        tagHtml = `Este Año <i class='bx bx-line-chart'></i>`;
        catLabels = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
        let months = new Array(12).fill(0);
        clients.forEach(c => {
            const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
            const fechaPago = new Date(exp); fechaPago.setMonth(fechaPago.getMonth() - (c.accountMonths || 1));
            if (fechaPago.getFullYear() === today.getFullYear()) {
                months[fechaPago.getMonth()] += (c.price || 0) * (c.accountUnits || 1);
            }
        });
        chartData = months;
    }

    // Actualización de textos DOM usando las variables detectadas
    if (document.getElementById(lblTitleId)) document.getElementById(lblTitleId).innerText = labelTitle;
    if (document.getElementById(lblTagId)) document.getElementById(lblTagId).innerHTML = tagHtml;
    let headerTotal = chartData.reduce((a, b) => a + b, 0);
    if (document.getElementById(lblTotalId)) document.getElementById(lblTotalId).innerText = `${globalCurrency}${headerTotal.toFixed(2)}`;

    // DONUT PLATAFORMAS DINÁMICO
    let platCounts = {};
    clients.forEach(c => {
        const exp = new Date(c.date); exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset()); exp.setHours(0, 0, 0, 0);
        const fechaPago = new Date(exp); fechaPago.setMonth(fechaPago.getMonth() - (c.accountMonths || 1));
        const dVenc = Math.ceil((exp - today) / 86400000);

        let entra = false;
        if (filter === 'proyeccion') { if (dVenc >= 0 && dVenc <= 14) entra = true; }
        else if (filter === 'hoy') { if (fechaPago.getTime() === today.getTime()) entra = true; }
        else if (filter === 'semana') { let w = new Date(today); w.setDate(w.getDate() - 6); if (fechaPago >= w && fechaPago <= today) entra = true; }
        else if (filter === 'mes') { if (fechaPago.getMonth() === today.getMonth() && fechaPago.getFullYear() === today.getFullYear()) entra = true; }
        else if (filter === 'anio') { if (fechaPago.getFullYear() === today.getFullYear()) entra = true; }

        if (entra) {
            const u = c.accountUnits || 1;
            c.platform.split(', ').forEach(p => { platCounts[p] = (platCounts[p] || 0) + u; });
        }
    });
    const sortedPlats = Object.entries(platCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const platLabels = sortedPlats.length ? sortedPlats.map(x => x[0]) : ['Sin Datos'];
    const platData = sortedPlats.length ? sortedPlats.map(x => x[1]) : [1];

    // DIBUJAR CURVA
    if (revenueChartInst) revenueChartInst.destroy();
    revenueChartInst = new ApexCharts(document.querySelector(revChartId), {
        ...commonOptions,
        series: [{ name: `Monto (${globalCurrency})`, data: chartData }],
        chart: { type: 'area', height: 250, background: 'transparent', toolbar: { show: false }, animations: { enabled: true, easing: 'easeinout', speed: 800 } },
        colors: ['#0066FF'], dataLabels: { enabled: false }, stroke: { curve: 'smooth', width: 3.5 }, fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.04, stops: [0, 100] } },
        xaxis: { categories: catLabels, labels: { style: { colors: textColor } }, axisBorder: { show: false }, axisTicks: { show: false } },
        yaxis: { labels: { style: { colors: textColor }, formatter: (val) => globalCurrency + val.toFixed(0) } },
        grid: { show: true, borderColor: gridColor, strokeDashArray: 0, xaxis: { lines: { show: false } }, yaxis: { lines: { show: true } } }
    });
    revenueChartInst.render();

    // DIBUJAR DONUT
    if (platformChartInst) platformChartInst.destroy();
    platformChartInst = new ApexCharts(document.querySelector(platChartId), {
        ...commonOptions, series: platData, labels: platLabels,
        chart: { type: 'donut', height: 260, background: 'transparent', animations: { enabled: true, easing: 'easeinout', speed: 800 } },
        colors: ['#0066FF', '#10B981', '#F59E0B', '#5856D6', '#EF4444'],
        plotOptions: { pie: { donut: { size: '72%', labels: { show: true, name: { color: textColor }, value: { color: textMainColor, fontSize: '20px', fontWeight: 'bold', formatter: (val) => val + " ud" }, total: { show: true, showAlways: true, label: 'Cuentas', color: textColor } } } } },
        dataLabels: { enabled: false }, stroke: { show: true, colors: [strokeColor], width: 3 }, legend: { position: 'right', labels: { colors: textMainColor } }
    });
    platformChartInst.render();

    // DIBUJAR EMBUDO
    if (funnelChartInst) funnelChartInst.destroy();
    funnelChartInst = new ApexCharts(document.querySelector(funChartId), {
        ...commonOptions, series: [{ name: 'Monto', data: [totalIncome, totalCost, totalProfit] }],
        chart: { type: 'bar', height: 180, background: 'transparent', toolbar: { show: false }, animations: { enabled: true, easing: 'easeinout', speed: 800 } },
        plotOptions: { bar: { borderRadius: 6, horizontal: true, distributed: true, dataLabels: { position: 'bottom' } } },
        colors: ['#0066FF', '#EF4444', '#10B981'],
        dataLabels: { enabled: true, textAnchor: 'start', style: { colors: ['#fff'], fontSize: '13px', fontWeight: 'bold' }, formatter: function (val, opt) { return opt.w.globals.labels[opt.dataPointIndex] + ": " + globalCurrency + val.toFixed(2); }, offsetX: 10, dropShadow: { enabled: true, top: 1, left: 1, blur: 1, opacity: 0.5 } },
        stroke: { width: 0 }, xaxis: { categories: ['1. Ingresos Brutos', '2. Inversión Total', '3. Ganancia Neta'], labels: { show: false }, axisBorder: { show: false }, axisTicks: { show: false } }, yaxis: { labels: { show: false } }, grid: { show: false }
    });
    funnelChartInst.render();
};
/* ==========================================================================
   MÓDULO DE COMPRESIÓN DEL PANEL LATERAL
   ========================================================================== */
window.toggleSidebar = () => {
    const sidebar = document.getElementById('mainSidebar');
    if (sidebar) {
        sidebar.classList.toggle('collapsed');

        // Guardamos su estado en la memoria local del navegador
        const isCollapsed = sidebar.classList.contains('collapsed');
        localStorage.setItem('agc_sidebar_collapsed', isCollapsed);

        // 🪄 MAGIA: Disparamos un evento "falso" de redimensionamiento de ventana
        // Esto obliga a tus gráficos ApexCharts a recalcular su tamaño al instante
        // y adaptarse suavemente al nuevo espacio gigante que se liberó.
        setTimeout(() => {
            window.dispatchEvent(new Event('resize'));
        }, 350);
    }
};

// Se ejecuta automáticamente al arrancar la página para recordar la preferencia
document.addEventListener("DOMContentLoaded", () => {
    const isCollapsed = localStorage.getItem('agc_sidebar_collapsed') === 'true';
    if (isCollapsed) {
        const sidebar = document.getElementById('mainSidebar');
        if (sidebar) sidebar.classList.add('collapsed');
    }
});
/* =========================================================
   LÓGICA DEL PORTAL PÚBLICO DE CLIENTES (REDiseño PREMIUM + SEGURIDAD)
========================================================= */
let portalStoreData = null;

window.checkClientPortal = async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const portalId = urlParams.get('portal');
    const clientId = urlParams.get('client');

    if (!portalId) return false;

    if (document.getElementById('authView')) document.getElementById('authView').style.display = 'none';
    if (document.getElementById('appView')) document.getElementById('appView').style.display = 'none';
    if (document.getElementById('adminView')) document.getElementById('adminView').style.display = 'none';
    if (document.getElementById('publicStoreView')) document.getElementById('publicStoreView').style.display = 'none';

    const portalView = document.getElementById('clientPortalView');
    if (portalView) portalView.style.display = 'block';

    try {
        portalStoreData = await window.resolveUserByAliasOrUid(portalId);

        if (!portalStoreData) {
            document.getElementById('portalStoreName').innerText = "Portal no encontrado";
            return true;
        }

        document.getElementById('portalStoreName').innerText = portalStoreData.name || "Mi Portal";

        const logo = document.getElementById('portalStoreLogo');
        if (logo) {
            if (portalStoreData.logoUrl) {
                logo.src = portalStoreData.logoUrl;
                logo.style.display = 'block';
            } else {
                logo.style.display = 'none';
            }
        }

        const vendorPhone = portalStoreData.phone ? portalStoreData.phone.replace(/[^\d+]/g, '') : '';
        const supportLink = document.getElementById('portalSupportWaBtn');
        if (supportLink && vendorPhone) {
            supportLink.href = `https://wa.me/${vendorPhone}?text=${encodeURIComponent('Hola, necesito ayuda con mis servicios del portal.')}`;
        }

        if (clientId) {
            const clientDoc = await getDoc(doc(db, "clients", clientId));
            if (clientDoc.exists() && clientDoc.data().userId === portalStoreData.uid) {
                const baseClient = clientDoc.data();

                // Buscar si tiene otros servicios con el mismo código y teléfono
                const cleanInputPhone = baseClient.phone ? baseClient.phone.replace(/[^\d]/g, '') : '';
                const codeInput = baseClient.portalCode;

                const qAll = query(collection(db, "clients"), where("userId", "==", portalStoreData.uid));
                const snapAll = await getDocs(qAll);

                let matchedClients = [];
                snapAll.forEach(d => {
                    const c = d.data();
                    c.id = d.id; // <-- FIX: Atrapa el ID secreto del cliente
                    const cleanDbPhone = c.phone ? c.phone.replace(/[^\d]/g, '') : '';
                    if ((cleanDbPhone === cleanInputPhone || cleanDbPhone.endsWith(cleanInputPhone)) && c.portalCode === codeInput) {
                        matchedClients.push(c);
                    }
                });

                document.getElementById('portalSearchCard').style.display = 'none';
                window.renderClientPortalData(matchedClients, portalStoreData);
            }
        }

        // Sensei Arcade Companion retirado en Portal de Clientes
        const compPortal = document.getElementById('arcadeCompanion');
        if (compPortal) {
            compPortal.classList.remove('active', 'show', 'in-public-view', 'assistant-right', 'assistant-left');
        }

        return true;
    } catch (e) {
        console.error("Error cargando portal:", e);
        return false;
    }
};

window.searchPortalByPhone = async () => {
    const phoneInput = document.getElementById('portalPhoneSearchInput').value.trim();
    const codeInput = document.getElementById('portalCodeSearchInput').value.trim().toUpperCase();

    if (!phoneInput || !codeInput) return window.showNotification("⚠️ Ingresa tu WhatsApp y el Código del portal.");

    const btn = document.querySelector('#portalSearchCard .btn-primary');
    const origText = btn.innerHTML;
    btn.innerHTML = "Buscando... <i class='bx bx-loader-alt bx-spin'></i>";
    btn.disabled = true;

    try {
        const cleanInputPhone = phoneInput.replace(/[^\d]/g, '');
        const q = query(collection(db, "clients"), where("userId", "==", portalStoreData.uid));
        const snap = await getDocs(q);

        let matchedClients = [];
        snap.forEach(d => {
            const c = d.data();
            c.id = d.id; // <-- FIX: Atrapa el ID secreto del cliente
            const cleanDbPhone = c.phone ? c.phone.replace(/[^\d]/g, '') : '';
            // Validar teléfono y código para apilar todas sus compras
            if ((cleanDbPhone === cleanInputPhone || cleanDbPhone.endsWith(cleanInputPhone)) && c.portalCode === codeInput) {
                matchedClients.push(c);
            }
        });

        if (matchedClients.length > 0) {
            document.getElementById('portalSearchCard').style.display = 'none';
            window.renderClientPortalData(matchedClients, portalStoreData);
        } else {
            window.showNotification("❌ Datos incorrectos. Revisa tu número y código.");
        }
    } catch (e) {
        console.error(e);
        window.showNotification("Error: " + e.message);
    } finally {
        btn.innerHTML = origText;
        btn.disabled = false;
    }
};

window.copyToClipboard = (text, label) => {
    if (!text || text === '-') return window.showNotification("Sin datos para copiar");
    navigator.clipboard.writeText(text).then(() => {
        window.showNotification(`📋 ${label} copiado`);
    }).catch(() => {
        const input = document.createElement("input");
        input.value = text;
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
        window.showNotification(`📋 ${label} copiado`);
    });
};

window.openPortalManagerModal = () => {
    document.getElementById('globalPortalUrlInput').value = window.getPortalUrl();
    document.getElementById('portalManagerModal').style.display = 'flex';
};

window.copyGlobalPortalUrl = () => {
    const url = document.getElementById('globalPortalUrlInput').value;
    window.copyToClipboard(url, "Enlace del Portal");
};

// Se actualizó para que le envíe el código automáticamente al cliente usando la plantilla personalizada
window.sendClientPortalWa = (phone, clientId) => {
    const c = clients.find(x => x.id === clientId);
    if (!c) return window.showNotification("Cliente no encontrado.");

    const cleanPhone = phone.replace(/[^\d+]/g, '');

    let dateStr = c.date || '';
    if (c.date) {
        const exp = new Date(c.date);
        exp.setMinutes(exp.getMinutes() + exp.getTimezoneOffset());
        if (!isNaN(exp)) dateStr = exp.toLocaleDateString('es-ES');
    }

    const basePortalMsg = currentUserData.waPortalMessage || defaultPortal;
    const msg = window.applyWaVariables(basePortalMsg, {
        nombre: c.name || 'Cliente',
        plataforma: c.platform || 'Streaming',
        fecha: dateStr,
        numero: c.phone || phone,
        codigo: c.portalCode || 'N/A'
    });

    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
};

window.openPlatformRulesPortalModal = (platName, ruleText) => {
    const isDark = document.body.classList.contains('dark-mode');
    const safePlat = String(platName || 'Plataforma').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeRules = String(ruleText || 'Uso personal exclusivo en el perfil asignado. No modificar los datos de la cuenta.')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    Swal.fire({
        title: `📜 Reglas de Uso (${safePlat})`,
        html: `<div style="text-align: left; font-size: 13.5px; line-height: 1.6; color: ${isDark ? '#e5e5ea' : '#1c1c1e'}; background: ${isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)'}; border: 1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}; border-radius: 14px; padding: 16px; white-space: pre-wrap; max-height: 55vh; overflow-y: auto;">${safeRules}</div>`,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#007AFF',
        background: isDark ? '#1c1c1e' : '#ffffff',
        color: isDark ? '#ffffff' : '#000000'
    });
};

window.renderClientPortalData = (clientsArray, storeUserData) => {
    const container = document.getElementById('portalClientResults');
    container.innerHTML = '';

    if (!clientsArray || clientsArray.length === 0) return;

    window._portalPlatformRulesMap = {};
    window._activePortalSellerData = storeUserData || null;

    const parsePortalDate = (rawDate) => {
        if (!rawDate) return null;
        const str = String(rawDate).trim();
        const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (isoMatch) {
            const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
            d.setHours(0, 0, 0, 0);
            return d;
        }
        const parsed = new Date(str);
        if (isNaN(parsed.getTime())) return null;
        parsed.setMinutes(parsed.getMinutes() + parsed.getTimezoneOffset());
        parsed.setHours(0, 0, 0, 0);
        return parsed;
    };

    const resolveCatalogIndividualPrice = (platName, acc, catalog) => {
        const basePlat = getBasePlatformName(platName).toLowerCase();
        const cleanPlat = basePlat.replace(/\(.*?\)/g, '').trim();
        const matchedCat = (catalog || []).find(item => {
            if (item.type === 'Combo') return false;
            const itemBase = getBasePlatformName(item.platform || '').toLowerCase();
            const itemPlat = itemBase.replace(/\(.*?\)/g, '').trim();
            return itemBase === basePlat || itemPlat === cleanPlat || accountsSharePlatformForInventory(item.platform, basePlat);
        });
        if (!matchedCat) return null;

        const saleTypeNorm = String(acc?.saleType || '').toLowerCase();
        const wantCompleta = saleTypeNorm.includes('completa');
        const tabs = (Array.isArray(matchedCat.storeTabs) && matchedCat.storeTabs.length > 0)
            ? matchedCat.storeTabs
            : (Array.isArray(matchedCat.pricingOptions) ? [{ name: '1 Mes', options: matchedCat.pricingOptions }] : []);

        for (const tab of tabs) {
            const opts = Array.isArray(tab.options) ? tab.options : [];
            const optMatch = opts.find(o => {
                const lbl = String(o.label || '').toLowerCase();
                return wantCompleta ? lbl.includes('completa') : lbl.includes('perfil');
            });
            if (optMatch && !isNaN(parseFloat(optMatch.price))) {
                return parseFloat(optMatch.price);
            }
        }

        const basePrice = parseFloat(matchedCat.price);
        return Number.isFinite(basePrice) ? basePrice : null;
    };

    const resolvePlatformPrice = (clientObj, platName, acc, platCount) => {
        if (acc && acc.price !== undefined && acc.price !== null && String(acc.price).trim() !== '' && !isNaN(Number(acc.price))) {
            return Number(acc.price);
        }
        const clientTotal = parseFloat(clientObj.price);
        if (platCount <= 1) return Number.isFinite(clientTotal) ? clientTotal : 0;

        const catalog = (storeUserData && Array.isArray(storeUserData.storeCatalog)) ? storeUserData.storeCatalog : [];
        const catPrice = resolveCatalogIndividualPrice(platName, acc, catalog);
        if (catPrice !== null) {
            return catPrice;
        }
        return Number.isFinite(clientTotal) ? Number((clientTotal / platCount).toFixed(2)) : 0;
    };

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const rulesDB = (storeUserData && storeUserData.platformRules) ? storeUserData.platformRules : {};
    const connections = (storeUserData && Array.isArray(storeUserData.apiConnections)) ? storeUserData.apiConnections : [];

    // Agrupamos todas las plataformas encontradas para este cliente para adaptar la grilla (1, 2, 3 o many)
    const platformEntries = [];
    clientsArray.forEach((clientObj) => {
        const platformsList = (clientObj.multiAccounts && Object.keys(clientObj.multiAccounts).length > 0)
            ? Object.keys(clientObj.multiAccounts)
            : (clientObj.platform ? clientObj.platform.split(',').map(p => p.trim()).filter(Boolean) : ['Servicio']);

        platformsList.forEach((platName) => {
            const acc = (clientObj.multiAccounts && clientObj.multiAccounts[platName])
                ? clientObj.multiAccounts[platName]
                : {
                    email: clientObj.accountEmail || '-',
                    password: clientObj.accountPassword || '-',
                    profile: clientObj.accountProfile || '-',
                    pin: clientObj.accountPin || '-'
                };

            const rawExpDate = acc.date || acc.expiryDate || acc.expirationDate || acc.vencimiento || clientObj.date;
            const expDateObj = parsePortalDate(rawExpDate) || now;
            const expDateStr = `${expDateObj.getFullYear()}-${String(expDateObj.getMonth() + 1).padStart(2, '0')}-${String(expDateObj.getDate()).padStart(2, '0')}`;
            const expFormatted = expDateObj.toLocaleDateString('es-ES');
            const diffDays = Math.ceil((expDateObj.getTime() - now.getTime()) / 86400000);
            const platPrice = resolvePlatformPrice(clientObj, platName, acc, platformsList.length);

            platformEntries.push({
                key: `${clientObj.id}::${platName}`,
                clientId: clientObj.id,
                clientObj,
                platName,
                acc,
                expDateObj,
                expDateStr,
                expFormatted,
                diffDays,
                platPrice,
                docTotalPlats: platformsList.length,
                docTotalPrice: Number.isFinite(parseFloat(clientObj.price)) ? parseFloat(clientObj.price) : 0
            });
        });
    });

    window._portalRenewalContext = {
        storeUserData,
        allEntries: platformEntries,
        renewableEntries: platformEntries.filter(e => e.diffDays <= 3)
    };

    if (platformEntries.length === 0) return;

    const totalCount = platformEntries.length;
    const countAttr = totalCount >= 4 ? 'many' : String(totalCount);

    const expiredCount = platformEntries.filter(e => e.diffDays < 0).length;
    const warningCount = platformEntries.filter(e => e.diffDays >= 0 && e.diffDays <= 3).length;
    const minDiffDays = Math.min(...platformEntries.map(e => e.diffDays));

    let heroBadgeClass = 'active';
    let heroBadgeIcon = 'bx-check-circle';
    let heroBadgeText = totalCount === 1
        ? `Activo (${minDiffDays} días restantes)`
        : `Activos · ${totalCount} servicios`;

    if (expiredCount === totalCount) {
        heroBadgeClass = 'expired';
        heroBadgeIcon = 'bx-x-circle';
        heroBadgeText = totalCount === 1 ? '¡SERVICIO VENCIDO!' : '¡SERVICIOS VENCIDOS!';
    } else if (expiredCount > 0 || warningCount > 0) {
        heroBadgeClass = 'warning';
        heroBadgeIcon = 'bx-time-five';
        if (totalCount === 1) {
            heroBadgeText = minDiffDays === 0 ? '⚠️ Por vencer (Vence hoy)' : `⚠️ Por vencer (${minDiffDays} días restantes)`;
        } else if (expiredCount > 0) {
            heroBadgeText = `⚠️ ${expiredCount} vencido(s) · Revisar renovación`;
        } else {
            heroBadgeText = `⚠️ ${warningCount} servicio(s) por vencer`;
        }
    }

    let accountsHtml = '';
    platformEntries.forEach((entry, idx) => {
        const { clientObj, platName, acc, expDateObj, diffDays, platPrice } = entry;

        const basePlatSearch = getBasePlatformName(platName).toLowerCase();
        const platformRuleText = getPlatformUsageRule(
            rulesDB,
            platName,
            "Uso personal exclusivo en el perfil asignado. No modificar los datos de la cuenta."
        );

        const ruleMapKey = `rule_${idx}`;
        window._portalPlatformRulesMap[ruleMapKey] = { platName, ruleText: platformRuleText };
        const safeRulePreview = platformRuleText.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const safePlatArg = platName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const safeNameArg = (clientObj.name || 'Cliente').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const safeEmailArg = String(acc.email || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const safePassArg = String(acc.password || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const safePhoneArg = String(clientObj.phone || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

        const expFormatted = expDateObj.toLocaleDateString('es-ES');
        let platStatusClass = 'active';
        let platStatusLabel = `Activo · ${diffDays}d`;
        if (diffDays < 0) {
            platStatusClass = 'expired';
            platStatusLabel = 'Vencida';
        } else if (diffDays === 0) {
            platStatusClass = 'warning';
            platStatusLabel = 'Vence hoy';
        } else if (diffDays <= 3) {
            platStatusClass = 'warning';
            platStatusLabel = `Vence en ${diffDays}d`;
        }

        const expiryMetaHtml = `
            <div class="portal-plat-expiry-row">
                <span class="portal-plat-expiry-date"><i class='bx bx-calendar'></i> Vence: <b>${expFormatted}</b></span>
                <span class="portal-plat-status ${platStatusClass}">${platStatusLabel}</span>
            </div>
        `;

        const renewBtnHtml = diffDays <= 3
            ? `<button type="button" onclick="window.openRenewFromPortal('${clientObj.id}', '${safePlatArg}', ${platPrice})" class="btn-primary portal-btn-renew"><i class='bx bx-refresh'></i> Solicitar Renovación</button>`
            : '';

        if (diffDays < 0) {
            accountsHtml += `
                <div class="portal-platform-card is-expired">
                    <div class="portal-plat-header">
                        <div class="portal-plat-title">🎬 ${platName.toUpperCase()}</div>
                        ${expiryMetaHtml}
                    </div>
                    <div class="portal-locked-box">
                        <i class='bx bxs-lock-alt'></i>
                        <strong>Acceso Temporalmente Bloqueado</strong>
                        <p>Tu suscripción ha vencido. Renueva este servicio para desbloquear y visualizar nuevamente tus credenciales de acceso.</p>
                    </div>
                    <div class="portal-card-actions">
                        ${renewBtnHtml}
                    </div>
                </div>
            `;
        } else {
            const connInfo = connections.find(c => {
                const connPlatNorm = String(c.platform || '').trim().toLowerCase();
                const connBaseNorm = getBasePlatformName(c.platform || '').toLowerCase();
                return connPlatNorm === platName.trim().toLowerCase()
                    || (basePlatSearch && (connPlatNorm === basePlatSearch || connBaseNorm === basePlatSearch));
            });
            const hasConfiguredMailboxes = (typeof extractMigratedImapMailboxes === 'function')
                ? extractMigratedImapMailboxes(storeUserData).length > 0
                : (Array.isArray(storeUserData?.imapMailboxes) && storeUserData.imapMailboxes.length > 0);
            const hasSellerImapEngine = Boolean(
                storeUserData &&
                storeUserData.uid &&
                (hasConfiguredMailboxes || (storeUserData.imapEmail && storeUserData.imapPassword))
            );

            let requestCodeBtnHtml = '';
            if (hasSellerImapEngine || (connInfo && connInfo.email && connInfo.token)) {
                const isFullAccount = connInfo ? (connInfo.permission === 'Modificación y Alertas') : String(acc?.saleType || '').toLowerCase().includes('completa');
                const accessLevel = isFullAccount ? 'Cuenta Completa' : 'Perfil';
                requestCodeBtnHtml = `
                    <button type="button" onclick="window.openPortalCodeSelectorModal('${safeEmailArg || '-'}', '${safePlatArg}', '${accessLevel}')" class="btn-primary portal-btn-code">
                        <i class='bx bx-mobile-landscape'></i> Solicitar Código
                    </button>`;
            }

            accountsHtml += `
                <div class="portal-platform-card">
                    <div class="portal-plat-header">
                        <div class="portal-plat-title">🎬 ${platName.toUpperCase()}</div>
                        ${expiryMetaHtml}
                    </div>

                    <div class="credential-card" style="margin-bottom: 10px; padding: 10px 14px;">
                        <div class="credential-info"><span class="credential-label">Correo</span><span class="credential-value">${acc.email || '-'}</span></div>
                        <button type="button" class="btn-copy-chip" style="white-space: nowrap; padding: 6px 10px;" onclick="window.copyToClipboard('${safeEmailArg}', 'Correo')"><i class='bx bx-copy'></i></button>
                    </div>

                    <div class="credential-card" style="margin-bottom: 12px; padding: 10px 14px;">
                        <div class="credential-info"><span class="credential-label">Contraseña</span><span class="credential-value">${acc.password || '-'}</span></div>
                        <button type="button" class="btn-copy-chip" style="white-space: nowrap; padding: 6px 10px;" onclick="window.copyToClipboard('${safePassArg}', 'Clave')"><i class='bx bx-copy'></i></button>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px;">
                        <div class="credential-card" style="margin: 0; padding: 10px; text-align: center; justify-content: center;">
                            <div class="credential-info" style="padding: 0; align-items: center;"><span class="credential-label">Perfil</span><span class="credential-value" style="font-size: 16px; color: var(--mac-orange);">${acc.profile || '-'}</span></div>
                        </div>
                        <div class="credential-card" style="margin: 0; padding: 10px; text-align: center; justify-content: center;">
                            <div class="credential-info" style="padding: 0; align-items: center;"><span class="credential-label">PIN</span><span class="credential-value" style="font-size: 16px; color: var(--mac-orange);">${acc.pin || '-'}</span></div>
                        </div>
                    </div>

                    <div class="portal-rules-box">
                        <div class="portal-rules-title">
                            <i class='bx bx-error-circle'></i> Reglas de Uso (${platName})
                        </div>
                        <div class="portal-rules-text">${safeRulePreview}</div>
                    </div>

                    <div class="portal-card-actions">
                        <button type="button" onclick="window.openPlatformRulesPortalModal(window._portalPlatformRulesMap['${ruleMapKey}'].platName, window._portalPlatformRulesMap['${ruleMapKey}'].ruleText)" class="btn-secondary portal-btn-terms">
                            📜 Ver Términos y Condiciones de Uso
                        </button>
                        ${requestCodeBtnHtml}
                        <button type="button" onclick="window.openReviewModal('${clientObj.id}', '${safePlatArg}', '${safeNameArg}', '${safePhoneArg}')" class="btn-secondary portal-btn-review">
                            <i class='bx bxs-star'></i> Calificar
                        </button>
                        ${renewBtnHtml}
                    </div>
                </div>
            `;
        }
    });

    const primaryClient = clientsArray[0];
    const fullHtml = `
        <div class="portal-hero-card" style="margin-bottom: 24px; text-align: center; display: flex; flex-direction: column; align-items: center;">
            <span class="portal-badge ${heroBadgeClass}" style="margin: 0 auto 10px auto;"><i class='bx ${heroBadgeIcon}'></i> ${heroBadgeText}</span>
            <h2 style="margin: 0 0 6px 0; font-size: 24px; font-weight: 800; text-align: center; color: var(--mac-text-main);">${primaryClient.name}</h2>
            <p style="font-size: 13px; color: var(--mac-text-secondary); margin: 0 auto 22px auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px;">
                <i class='bx bx-layer' style="color: var(--mac-blue); font-size: 15px;"></i>
                <b>${totalCount}</b> ${totalCount === 1 ? 'servicio activo en tu portal' : 'servicios en tu portal'}
            </p>

            <div class="portal-platforms-grid" data-platform-count="${countAttr}">
                ${accountsHtml}
            </div>
        </div>
    `;

    container.innerHTML = fullHtml;
    container.style.display = 'block';
};

document.addEventListener('DOMContentLoaded', () => { window.checkClientPortal(); });

// 📱 CONTROLADOR DEL MENÚ LATERAL EN MÓVIL ESTILO SPOTIFY
window.toggleMobileMenu = () => {
    const sidebar = document.getElementById('mainSidebar');
    const overlay = document.getElementById('mobileSidebarOverlay');
    if (sidebar) sidebar.classList.toggle('mobile-open');
    if (overlay) {
        if (overlay.classList.contains('active')) {
            overlay.classList.remove('active');
            setTimeout(() => overlay.style.display = 'none', 300);
        } else {
            overlay.style.display = 'block';
            setTimeout(() => overlay.classList.add('active'), 10);
        }
    }
};

// Auto-Cerrar menú móvil al hacer clic en cualquier opción
document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
        document.querySelectorAll('.sidebar-item').forEach(item => {
            item.addEventListener('click', () => {
                if (window.innerWidth <= 768) window.closeMobileMenu();
            });
        });
    }, 1000);
});

/* ==========================================================================
   ⚙️ MÓDULO: GESTIÓN DE SERVICIOS PERSONALIZADOS & MIGRACIÓN TRANSPARENTE
   ========================================================================== */
const DEFAULT_SERVICES = ["Netflix", "Disney+", "Spotify Premium", "HBO Max", "Paramount", "Amazon Prime", "YouTube Premium", "Crunchyroll", "IPTV", "Flujo TV", "Apple TV", "Gemini Pro", "ChatGPT", "Canva Pro", "CapCut Pro", "Directv GO", "Movistar"];

window.syncUserServices = async () => {
    if (!currentUserData) return;
    let userServices = currentUserData.customServices || [];

    // 🚀 AUTO-DETECTABLE: Si es su primera vez, jalamos sus servicios viejos
    if (userServices.length === 0) {
        const foundServices = new Set(DEFAULT_SERVICES);
        if (typeof clients !== 'undefined') { clients.forEach(c => { if (c.platform) c.platform.split(', ').forEach(p => foundServices.add(p.trim())); }); }
        if (currentUserData.inventory) { currentUserData.inventory.forEach(i => { if (i.platform) foundServices.add(i.platform.trim()); }); }
        userServices = Array.from(foundServices);
        currentUserData.customServices = userServices;
        await updateDoc(doc(db, "users", currentUser.uid), { customServices: userServices });
    }

    window.populateAllServiceSelects();
    window.renderCustomServicesChips();
};

window.populateAllServiceSelects = () => {
    const services = currentUserData.customServices || DEFAULT_SERVICES;

    // A) Checkboxes en Nuevo Cliente
    const chkDropdown = document.getElementById('checkboxDropdown');
    if (chkDropdown) {
        chkDropdown.innerHTML = '';
        services.forEach(s => {
            const label = document.createElement('label');
            label.innerHTML = `<input type="checkbox" value="${s}"> ${s}`;
            chkDropdown.appendChild(label);
        });
        document.querySelectorAll('#checkboxDropdown input').forEach(cb => {
            cb.addEventListener('change', () => {
                const checked = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value);
                const el = document.getElementById('selectText');
                if (checked.length) { el.textContent = checked.join(', '); el.classList.add('has-selection'); }
                else { el.textContent = 'Plataforma(s)...'; el.classList.remove('has-selection'); }
            });
        });
    }

    // B) Selects Simples (Inventario, Matrices, Reglas)
    const selectIds = [{ id: 'invPlatform', defaultOpt: 'Plataforma...' }, { id: 'matPlatform', defaultOpt: null }, { id: 'rulePlatformSelect', defaultOpt: null }, { id: 'refPlatformSelect', defaultOpt: 'Selecciona Plataforma...' }, { id: 'campaignPlatformFilter', defaultOpt: 'Cualquier Plataforma' }];
    selectIds.forEach(item => {
        const select = document.getElementById(item.id);
        if (select) {
            select.innerHTML = item.defaultOpt ? `<option value="">${item.defaultOpt}</option>` : '';
            services.forEach(s => { select.innerHTML += `<option value="${s}">${s}</option>`; });
        }
    });
};

window.renderCustomServicesChips = () => {
    const container = document.getElementById('customServicesChips');
    if (!container) return;
    container.innerHTML = '';
    const services = currentUserData.customServices || DEFAULT_SERVICES;

    services.forEach((s, index) => {
        const chip = document.createElement('div');
        chip.style.cssText = "background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 13px; font-weight: 600; padding: 6px 12px; border-radius: 20px; display: flex; align-items: center; gap: 8px;";
        chip.innerHTML = `<span>${s}</span> <i class='bx bx-x' style='cursor:pointer; color:var(--mac-red); font-size:18px;' onclick="window.removeCustomService(${index})"></i>`;
        container.appendChild(chip);
    });
};

window.addCustomService = async () => {
    const input = document.getElementById('newCustomServiceInput');
    const name = input.value.trim();
    if (!name) return window.showNotification("Escribe el nombre del servicio");

    let services = currentUserData.customServices || DEFAULT_SERVICES;
    if (services.some(s => s.toLowerCase() === name.toLowerCase())) return window.showNotification("Ese servicio ya está en tu lista.");

    services.push(name);
    currentUserData.customServices = services;
    input.value = '';

    await updateDoc(doc(db, "users", currentUser.uid), { customServices: services });
    window.populateAllServiceSelects();
    window.renderCustomServicesChips();
    window.showNotification("✅ Servicio añadido");
};

window.removeCustomService = async (index) => {
    let services = currentUserData.customServices || DEFAULT_SERVICES;
    services.splice(index, 1);
    currentUserData.customServices = services;

    await updateDoc(doc(db, "users", currentUser.uid), { customServices: services });
    window.populateAllServiceSelects();
    window.renderCustomServicesChips();
    window.showNotification("🗑️ Servicio eliminado de tu lista");
};


/* =========================================================
   LÓGICA PÚBLICA DE PLANES Y LICENCIAS (?planes=true)
========================================================= */
window.checkPlanesView = () => {
    const urlParams = new URLSearchParams(window.location.search);
    if (!urlParams.get('planes')) return false;

    // Ocultar vistas privadas y login
    if (document.getElementById('authView')) document.getElementById('authView').style.display = 'none';
    if (document.getElementById('appView')) document.getElementById('appView').style.display = 'none';
    if (document.getElementById('adminView')) document.getElementById('adminView').style.display = 'none';
    if (document.getElementById('publicStoreView')) document.getElementById('publicStoreView').style.display = 'none';
    if (document.getElementById('clientPortalView')) document.getElementById('clientPortalView').style.display = 'none';

    // Mostrar vista de planes
    const planesView = document.getElementById('planesPublicView');
    if (planesView) planesView.style.display = 'block';

    // Número de WhatsApp Administrador para recibir las compras
    const adminPhone = "+51961341323"; // 👈 PON AQUÍ TU NÚMERO DE WHATSAPP CON CÓDIGO DE PAÍS
    const cleanPhone = adminPhone.replace(/[^\d+]/g, '');

    const basicMsg = encodeURIComponent("¡Hola! 👋 Quisiera adquirir el *PLAN BÁSICO* de A.G.C. (S/ 35.00 / $10 USD - Pago Permanente). ¿Cómo realizo el pago?");
    const proMsg = encodeURIComponent("¡Hola! 👋 Quisiera adquirir el *PLAN PRO* de A.G.C. (S/ 25.00 / $7.15 USD - Mensual) con Bot de WhatsApp. ¿Cómo realizo la activación?");
    const vipMsg = encodeURIComponent("¡Hola! 👑 Quisiera adquirir el *PLAN VIP PLATINO* de A.G.C. (S/ 45.00 / $12.85 USD - Mensual) con Bot + Agente de Ventas y Soporte IA 24/7. ¿Cómo realizo la activación?");
    const helpMsg = encodeURIComponent("¡Hola! 👋 Tengo dudas sobre los Planes de A.G.C. ¿Me podrías brindar información?");

    const btnBasic = document.getElementById('btnBuyBasicPlan');
    const btnPro = document.getElementById('btnBuyProPlan');
    const btnVip = document.getElementById('btnBuyVipPlan');
    const btnHelp = document.getElementById('btnPlanesContactWa');

    if (btnBasic) btnBasic.href = `https://wa.me/${cleanPhone}?text=${basicMsg}`;
    if (btnPro) btnPro.href = `https://wa.me/${cleanPhone}?text=${proMsg}`;
    if (btnVip) btnVip.href = `https://wa.me/${cleanPhone}?text=${vipMsg}`;
    if (btnHelp) btnHelp.href = `https://wa.me/${cleanPhone}?text=${helpMsg}`;

    return true;
};

window.startTutorial = () => {
    const driver = window.driver.js.driver;
    const isDark = document.body.classList.contains('dark-mode');

    const driverObj = driver({
        showProgress: true,
        nextBtnText: 'Siguiente &rarr;',
        prevBtnText: '&larr; Atrás',
        doneBtnText: '¡Comenzar a Vender! 🚀',
        popoverClass: 'driverjs-theme-dark',
        steps: [
            { popover: { title: '¡Bienvenido a A.G.C.!', description: 'Vamos a dar un paseo rápido por tu nuevo panel de control.' } },
            { element: '#homeSection .header-top', popover: { title: 'Finanzas', description: 'Aquí podrás ver tu utilidad neta y métricas clave en tiempo real.' } },
            { element: '#clientForm', popover: { title: 'Registrar Clientes', description: 'Usa este formulario para añadir clientes y vincularles sus plataformas.' } },
            { element: '#btnTabCuentas', popover: { title: 'Cuentas Matrices', description: 'Un área especial para llevar el control del stock de tus Cuentas Completas.' } },
            { element: '#mainSidebar', popover: { title: 'Menú Lateral', description: 'Desde aquí accedes a tu Inventario, tu Tiendita Web y la configuración de tu Bot.' } }
        ],
        onDestroyStarted: async () => {
            if (driverObj.hasNextStep()) { driverObj.destroy(); return; }
            await updateDoc(doc(db, "users", currentUser.uid), { tutorialVisto: true });
            currentUserData.tutorialVisto = true;
            driverObj.destroy();
        }
    });
    driverObj.drive();
};

/* --- CONTROL DE TÉRMINOS Y CONDICIONES --- */
window.openTermsModal = () => {
    const modal = document.getElementById('termsModal');
    if (modal) modal.style.display = 'flex';
};

window.closeTermsModal = () => {
    const modal = document.getElementById('termsModal');
    if (modal) modal.style.display = 'none';
};

// Actualiza visualmente las tarjetas de Conectar Inventario y Venta por Invitación
window.updateStoreToggleUI = (labelEl, inputId) => {
    setTimeout(() => {
        const chk = document.getElementById(inputId);
        const icon = labelEl.querySelector('.store-toggle-icon');
        if (!chk || !icon) return;

        // Define colores: Azul para Inventario, Naranja para Invitación
        const isStock = inputId === 'storeAutoStock';
        const activeColor = isStock ? 'var(--mac-blue)' : 'var(--mac-orange)';
        const activeBg = isStock ? 'rgba(0, 122, 255, 0.15)' : 'rgba(255, 149, 0, 0.15)';

        if (chk.checked) {
            labelEl.style.border = `1px solid ${activeColor}`;
            labelEl.style.background = activeBg;
            icon.className = 'bx bx-check-circle store-toggle-icon';
            icon.style.color = activeColor;
        } else {
            labelEl.style.border = '1px solid var(--mac-border)';
            labelEl.style.background = 'var(--mac-surface)';
            icon.className = 'bx bx-circle store-toggle-icon';
            icon.style.color = 'var(--mac-text-secondary)';
        }
    }, 10);
};

window.currentClientNote = '';
// --- VER NOTA DEL CLIENTE (TIPO PAPELITO) ---
window.viewClientNote = (id) => {
    const c = clients.find(x => x.id === id);
    if (c && c.notes) {
        Swal.fire({
            title: '📝 Nota del Cliente',
            html: `
                <div style="text-align: left; white-space: pre-wrap; font-size: 14px; line-height: 1.6; background: var(--mac-bg); padding: 15px; border-radius: 12px; border: 1px dashed var(--mac-border); color: var(--mac-text-main); font-style: italic;">
                    ${c.notes}
                </div>
            `,
            confirmButtonText: 'Cerrar',
            confirmButtonColor: 'var(--mac-blue)',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        });
    }
};
window.openNotesModal = async () => {
    const { value: text } = await Swal.fire({
        title: 'Notas del Cliente',
        input: 'textarea',
        inputValue: window.currentClientNote,
        inputPlaceholder: 'Escribe aquí los detalles (Soporta saltos de línea)...',
        showCancelButton: true,
        confirmButtonText: 'Guardar Nota',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#000',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    if (text !== undefined) {
        window.currentClientNote = text;
        window.showNotification("Nota temporal guardada.");
    }
};

window.toggleClientMenu = (e, menuId) => {
    e.stopPropagation();

    // 1. Cerramos otros menús y reseteamos la profundidad de TODAS las filas
    document.querySelectorAll('.client-action-menu').forEach(menu => {
        if (menu.id !== menuId) menu.classList.remove('show');
    });

    document.querySelectorAll('#tableBody tr').forEach(tr => {
        tr.style.zIndex = '1';
        tr.style.position = 'relative'; // Fundamental para que el z-index haga efecto
    });

    // 2. Abrimos o cerramos el menú que el usuario clickeó
    const menuSeleccionado = document.getElementById(menuId);
    menuSeleccionado.classList.toggle('show');

    // 3. 🪄 LA MAGIA: Si el menú se abrió, traemos TODA su fila al frente
    if (menuSeleccionado.classList.contains('show')) {
        const filaActual = menuSeleccionado.closest('tr');
        if (filaActual) {
            filaActual.style.zIndex = '9999';
        }
    }
};

// Cierra el menú de opciones si el usuario hace clic fuera de la tabla
document.addEventListener('click', () => {
    document.querySelectorAll('.client-action-menu').forEach(menu => menu.classList.remove('show'));

    // También devolvemos todas las filas a su lugar normal al hacer clic fuera
    document.querySelectorAll('#tableBody tr').forEach(tr => {
        tr.style.zIndex = '1';
    });
});

/* =========================================================
   🤖 ASISTENTE INTELIGENTE CONTEXTUAL + COPILOTO GEMINI IA
========================================================= */
window.aiChatHistory = [];

window.detectActiveAssistantSection = () => {
    if (document.getElementById('adminView')?.style.display === 'block') return 'admin';
    if (document.getElementById('inventoryModal')?.classList.contains('active-section') || document.getElementById('inventoryModal')?.style.display === 'flex') return 'inventory';
    if (document.getElementById('storeModal')?.classList.contains('active-section') || document.getElementById('storeModal')?.style.display === 'flex') return 'store';
    if (document.getElementById('pedidosModal')?.classList.contains('active-section') || document.getElementById('pedidosModal')?.style.display === 'flex') return 'pedidos';
    if (document.getElementById('profileSection')?.classList.contains('active-section')) return 'profile';
    if (document.getElementById('financeSection')?.classList.contains('active-section')) return 'finanzas';
    if (document.getElementById('campaignsSection')?.classList.contains('active-section')) return 'campanas';
    if (document.getElementById('accountsTableContainer')?.style.display === 'block') return 'matrices';
    return 'clientes';
};

window.openAssistant = () => {
    const panel = document.getElementById('aiAssistantPanel');
    const msgEl = document.getElementById('aiContextMessage');

    if (panel?.classList.contains('active')) {
        window.closeAssistant();
        return;
    }

    const activeSection = window.detectActiveAssistantSection();

    const baseConocimientos = {
        'clientes': `<b>📍 Estás en: Mis Clientes</b><br><br>Aquí administras a tus clientes finales.<br><br>💡 <b>Tip:</b> Usa <b>"⚙️ Opciones"</b> para renovar meses, copiar credenciales o enviar su Link de Portal Web. ¡Pregúntame abajo sobre tus métricas o pídeme un mensaje de venta!`,
        'matrices': `<b>📍 Estás en: Cuentas Matrices</b><br><br>Aquí organizas el stock de tus pantallas.<br><br>💡 <b>Tip:</b> Añade una cuenta completa (ej: Netflix de 5 perfiles) y usa <b>"Asignar"</b> para vincular un perfil libre directamente a un cliente.`,
        'inventory': `<b>📍 Estás en: Inventario</b><br><br>Esta es tu bodega de cuentas libres.<br><br>💡 <b>Tip:</b> Usa el botón verde <i class="bx bx-send"></i> para enviar una cuenta al formulario de clientes automáticamente.`,
        'store': `<b>📍 Estás en: Mi Tiendita Web</b><br><br>Tu catálogo público para vender en automático.<br><br>💡 <b>Tip:</b> Si marcas <b>"Conectar al Inventario"</b>, el producto mostrará su stock en vivo y se agotará solo.`,
        'pedidos': `<b>📍 Estás en: Ventas Pendientes</b><br><br>Aquí llegan los pagos de tu Tiendita.<br><br>💡 <b>Tip:</b> Revisa el comprobante y presiona <b>"Aprobar"</b> para elegir si envías credenciales directas, acceso al Portal Web o ambos.`,
        'profile': `<b>📍 Estás en: Mi Perfil & Bot</b><br><br>Configura tu marca blanca y tu Bot Anti-Ban.<br><br>💡 <b>Tip:</b> Enlaza tu WhatsApp escaneando el QR para cobrar renovaciones y entregar pedidos en piloto automático.`,
        'finanzas': `<b>📍 Estás en: Finanzas</b><br><br>Analiza tu utilidad neta, ingresos y costos.<br><br>💡 <b>Tip:</b> Pregúntame aquí mismo cuánto llevas ganado o cómo optimizar tus márgenes.`,
        'campanas': `<b>📍 Estás en: Campañas Masivas</b><br><br>Envía promociones con Spintax Anti-Ban.<br><br>💡 <b>Tip:</b> Pídeme que te redacte una promo con formato Spintax <code>{Hola|Qué tal}</code> lista para usar.`,
        'admin': `<b>📍 Estás en: Panel Global (Admin)</b><br><br>Control total de tu negocio SaaS.<br><br>💡 <b>Tip:</b> Gestiona licencias, demos y publica novedades para todos los vendedores.`
    };

    if (msgEl) {
        msgEl.innerHTML = baseConocimientos[activeSection] || baseConocimientos['clientes'];
    }
    if (panel) {
        panel.classList.add('active');
        setTimeout(() => {
            document.getElementById('aiUserPromptInput')?.focus();
        }, 150);
    }
};

window.closeAssistant = () => {
    document.getElementById('aiAssistantPanel')?.classList.remove('active');
};

window.buildBusinessContextForAi = () => {
    const activeClientsList = (clients || []).filter(c => !c.archived);
    let activos = 0;
    let porVencer = 0;
    let vencidos = 0;
    let ingresosBrutos = 0;
    let costoTotal = 0;

    activeClientsList.forEach(c => {
        const days = typeof getDaysLeft === 'function' ? getDaysLeft(c.expirationDate) : 10;
        if (days < 0) vencidos++;
        else if (days <= 3) porVencer++;
        else activos++;

        ingresosBrutos += parseFloat(c.price) || 0;
        costoTotal += parseFloat(c.cost) || 0;
    });

    const utilidadNeta = ingresosBrutos - costoTotal;
    const moneda = typeof globalCurrency !== 'undefined' ? globalCurrency : (currentUserData?.currency || 'S/');

    const stockLibre = ((currentUserData && currentUserData.inventory) || []).filter(i => i.status === 'libre');
    const conteoPorPlat = {};
    stockLibre.forEach(item => {
        const p = item.platform || 'Otro';
        conteoPorPlat[p] = (conteoPorPlat[p] || 0) + 1;
    });
    const detalleStock = Object.entries(conteoPorPlat).map(([k, v]) => `${k}: ${v}`).join(', ');

    return {
        nombreVendedor: currentUserData?.name || 'Vendedor',
        planActual: currentUserData?.plan_actual || currentUserData?.plan || 'basico',
        moneda,
        totalClientes: activeClientsList.length,
        totalClientesRegistrados: activeClientsList.length,
        activos,
        clientesActivos: activos,
        porVencer,
        clientesPorVencer: porVencer,
        vencidos,
        clientesVencidos: vencidos,
        stockLibre: stockLibre.length,
        cuentasLibresEnStock: stockLibre.length,
        resumenStock: detalleStock || 'Sin cuentas libres en inventario',
        detalleStockLibre: detalleStock || 'Sin cuentas libres en inventario',
        ingresos: ingresosBrutos.toFixed(2),
        ingresosBrutos: `${moneda}${ingresosBrutos.toFixed(2)}`,
        inversion: costoTotal.toFixed(2),
        costoTotal: `${moneda}${costoTotal.toFixed(2)}`,
        utilidadNeta: utilidadNeta.toFixed(2)
    };
};

window.formatAiMarkdown = (text) => {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
        .replace(/\*(.*?)\*/g, '<i>$1</i>')
        .replace(/`([^`]+)`/g, '<code style="background:rgba(0,122,255,0.12); padding:2px 5px; border-radius:4px; font-family:monospace;">$1</code>')
        .replace(/\n/g, '<br>');
};

window.sendAiMessage = async () => {
    const inputEl = document.getElementById('aiUserPromptInput');
    const chatContainer = document.getElementById('aiChatMessages');
    const sendBtn = document.getElementById('btnSendAiMessage');
    if (!inputEl || !chatContainer) return;

    const pregunta = inputEl.value.trim();
    if (!pregunta) return;

    inputEl.value = '';
    if (sendBtn) sendBtn.disabled = true;

    // 1. Agregar globo del usuario
    const userBubble = document.createElement('div');
    userBubble.className = 'ai-chat-bubble ai-bubble-user';
    userBubble.textContent = pregunta;
    chatContainer.appendChild(userBubble);
    chatContainer.scrollTop = chatContainer.scrollHeight;

    // 2. Mostrar indicador "Escribiendo..."
    const typingBubble = document.createElement('div');
    typingBubble.className = 'ai-chat-bubble ai-bubble-bot ai-bubble-typing';
    typingBubble.innerHTML = `<i class='bx bx-loader-alt bx-spin'></i> Escribiendo...`;
    chatContainer.appendChild(typingBubble);
    chatContainer.scrollTop = chatContainer.scrollHeight;

    try {
        const seccionActual = window.detectActiveAssistantSection();
        const contextoNegocio = window.buildBusinessContextForAi();

        const response = await fetch('https://bot.panelagc.com/api/asistente-ia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pregunta,
                seccionActual,
                contextoNegocio,
                historial: window.aiChatHistory.slice(-8)
            })
        });

        const data = await response.json();
        typingBubble.remove();

        const botBubble = document.createElement('div');
        botBubble.className = 'ai-chat-bubble ai-bubble-bot';

        if (response.ok && data.status === 'success' && data.respuesta) {
            botBubble.innerHTML = window.formatAiMarkdown(data.respuesta);
            window.aiChatHistory.push({ role: 'user', text: pregunta });
            window.aiChatHistory.push({ role: 'model', text: data.respuesta });
        } else {
            botBubble.innerHTML = `⚠️ ${data.message || 'No pude procesar tu consulta en este momento. Intenta de nuevo en unos segundos.'}`;
        }

        chatContainer.appendChild(botBubble);
        chatContainer.scrollTop = chatContainer.scrollHeight;
    } catch (error) {
        console.error('Error en sendAiMessage:', error);
        typingBubble.remove();
        const errBubble = document.createElement('div');
        errBubble.className = 'ai-chat-bubble ai-bubble-bot';
        errBubble.innerHTML = `⚠️ Error de conexión con el Copiloto IA. Verifica tu internet o intenta nuevamente.`;
        chatContainer.appendChild(errBubble);
        chatContainer.scrollTop = chatContainer.scrollHeight;
    } finally {
        if (sendBtn) sendBtn.disabled = false;
        inputEl.focus();
    }
};

/* =========================================================
   MÓDULO: PESTAÑAS Y CONFIGURACIÓN DE TIENDA (ADMIN)
========================================================= */
window.switchStoreAdminTab = (tabId, element) => {
    // Cambiar vista
    document.querySelectorAll('.store-admin-tab').forEach(tab => tab.style.display = 'none');
    document.getElementById(tabId).style.display = 'block';
    // Cambiar color de pestaña
    document.querySelectorAll('#storeModal .chrome-tab').forEach(tab => tab.classList.remove('active'));
    element.classList.add('active');

    // Si entra a ajustes, cargar datos
    if (tabId === 'tabDescuentos') {
        const d = currentUserData.storeDiscounts || { qty2: 0, qty3: 0, qty4: 0 };
        document.getElementById('descCombo2').value = d.qty2 || '';
        document.getElementById('descCombo3').value = d.qty3 || '';
        document.getElementById('descCombo4').value = d.qty4 || '';
        window.renderStoreCoupons();
    }
};

window.saveStoreSettings = async () => {
    try {
        const qty2 = parseFloat(document.getElementById('descCombo2').value) || 0;
        const qty3 = parseFloat(document.getElementById('descCombo3').value) || 0;
        const qty4 = parseFloat(document.getElementById('descCombo4').value) || 0;

        const storeDiscounts = { qty2, qty3, qty4 };

        await updateDoc(doc(db, "users", currentUser.uid), { storeDiscounts });
        currentUserData.storeDiscounts = storeDiscounts;
        window.showNotification("✅ Descuentos guardados correctamente");
    } catch (e) { window.showNotification("Error: " + e.message); }
};

window.addStoreCoupon = async () => {
    const code = document.getElementById('newCouponCode').value.trim().toUpperCase();
    const percent = parseFloat(document.getElementById('newCouponPercent').value) || 0;
    const targetEl = document.getElementById('newCouponTarget');
    const target = targetEl ? targetEl.value : 'global';

    if (!code || percent <= 0) return window.showNotification("⚠️ Ingresa un código y un descuento válido.");

    let coupons = currentUserData.storeCoupons || [];
    if (coupons.some(c => c.code === code)) return window.showNotification("Ese código ya existe.");

    coupons.push({ code, percent, target });
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { storeCoupons: coupons });
        currentUserData.storeCoupons = coupons;
        document.getElementById('newCouponCode').value = '';
        document.getElementById('newCouponPercent').value = '';
        if (targetEl) targetEl.value = 'global';
        window.renderStoreCoupons();
        window.showNotification("🎟️ Cupón creado");
    } catch (e) { }
};

window.renderStoreCoupons = () => {
    const list = document.getElementById('storeCouponsList');
    list.innerHTML = '';
    const coupons = currentUserData.storeCoupons || [];

    coupons.forEach((c, index) => {
        const targetText = (c.target && c.target !== 'global') ? `<span style="font-size: 10px; color: var(--mac-blue); display: block; margin-top: 2px;">Solo: ${c.target}</span>` : `<span style="font-size: 10px; color: var(--mac-text-secondary); display: block; margin-top: 2px;">Global</span>`;
        list.innerHTML += `
            <div style="display: flex; justify-content: space-between; align-items: center; background: var(--mac-surface); border: 1px dashed var(--mac-green); padding: 10px 15px; border-radius: 8px; margin-bottom: 5px;">
                <div style="display: flex; flex-direction: column;">
                    <span style="font-weight: 900; color: var(--mac-green); letter-spacing: 1px;">${c.code} <span style="font-size: 11px; color: var(--mac-text-main);">(-${c.percent}%)</span></span>
                    ${targetText}
                </div>
                <button class="action-btn btn-del" style="padding: 4px; font-size: 14px;" onclick="window.deleteStoreCoupon(${index})"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });
};

window.deleteStoreCoupon = async (index) => {
    let coupons = currentUserData.storeCoupons || [];
    coupons.splice(index, 1);
    await updateDoc(doc(db, "users", currentUser.uid), { storeCoupons: coupons });
    currentUserData.storeCoupons = coupons;
    window.renderStoreCoupons();
};


/* =========================================================
   MÓDULO: CALCULADORA DE CARRITO (PÚBLICO)
========================================================= */
let activeCoupon = null;

window.applyCoupon = () => {
    const code = document.getElementById('cartCouponInput').value.trim().toUpperCase();
    const feedback = document.getElementById('couponFeedbackMessage');

    if (!code) {
        if (feedback) feedback.style.display = 'none';
        return;
    }

    const storeCoupons = window.publicStoreDataCache.storeCoupons || [];
    const validCoupon = storeCoupons.find(c => c.code === code);

    if (validCoupon) {
        activeCoupon = validCoupon;
        if (feedback) {
            feedback.innerHTML = "✅ Cupón aplicado";
            feedback.style.color = "var(--mac-green)";
            feedback.style.display = "block";
        }
        window.renderCartItems(); // Recalcular todo
    } else {
        activeCoupon = null;
        if (feedback) {
            feedback.innerHTML = "❌ Cupón inválido";
            feedback.style.color = "var(--mac-red)";
            feedback.style.display = "block";
        }
        window.renderCartItems();
    }
};

window.renderCartItems = () => {
    const container = document.getElementById('cartItemsContainer');
    const data = window.publicStoreDataCache;
    container.innerHTML = '';

    if (window.storeCart.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--mac-text-secondary); margin-top: 50px;"><i class="bx bx-shopping-bag" style="font-size: 64px; opacity: 0.3; margin-bottom: 15px;"></i><p style="font-weight: bold; font-size: 16px;">Tu carrito está vacío</p></div>';
        document.getElementById('cartTotalPrice').innerText = window.formatStorePrice(0);
        document.getElementById('floatingCartBtn').style.display = 'none';
        document.getElementById('cartComboDiscountRow').style.display = 'none';
        document.getElementById('cartCouponRow').style.display = 'none';
        return;
    }

    let subtotal = 0;
    window.storeCart.forEach((item, index) => {
        subtotal += item.price;
        const imgHTML = item.imgUrl ? `<img src="${item.imgUrl}">` : `<div style="width:65px; height:65px; border-radius:12px; background:var(--mac-gray); display:flex; align-items:center; justify-content:center; border: 1px solid var(--mac-border);"><i class="bx bx-play-circle" style="color:var(--mac-text-secondary); font-size:24px;"></i></div>`;
        container.innerHTML += `
            <div class="cart-item">
                ${imgHTML}
                <div class="cart-item-info">
                    <div class="cart-item-title">${item.platform}</div>
                    <div class="cart-item-price">${window.formatStorePrice(item.price)}</div>
                </div>
                <button class="cart-item-remove" onclick="window.removeFromCart(${index})" title="Quitar"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });

    // CÁLCULO DE DESCUENTOS DINÁMICOS POR COMBO
    let qty = window.storeCart.length;
    let comboDiscountPercent = 0;
    const dynamicDisc = data.storeDiscounts || { qty2: 0, qty3: 0, qty4: 0 };

    if (qty >= 4 && dynamicDisc.qty4) comboDiscountPercent = dynamicDisc.qty4;
    else if (qty === 3 && dynamicDisc.qty3) comboDiscountPercent = dynamicDisc.qty3;
    else if (qty === 2 && dynamicDisc.qty2) comboDiscountPercent = dynamicDisc.qty2;

    let comboDiscountAmount = subtotal * (comboDiscountPercent / 100);
    let afterComboPrice = subtotal - comboDiscountAmount;

    // CÁLCULO DE CUPÓN
    let couponDiscountAmount = 0;
    if (activeCoupon) {
        couponDiscountAmount = afterComboPrice * (activeCoupon.percent / 100);
    }

    let finalTotal = afterComboPrice - couponDiscountAmount;

    // ACTUALIZAR INTERFAZ DEL CARRITO
    document.getElementById('cartSubtotalPrice').innerText = window.formatStorePrice(subtotal);

    if (comboDiscountAmount > 0) {
        document.getElementById('cartComboDiscountRow').style.display = 'flex';
        document.getElementById('cartComboDiscountLabel').innerText = `Combo Armado (-${comboDiscountPercent}%):`;
        document.getElementById('cartComboDiscountAmount').innerText = `- ${window.formatStorePrice(comboDiscountAmount)}`;
    } else {
        document.getElementById('cartComboDiscountRow').style.display = 'none';
    }

    if (couponDiscountAmount > 0) {
        document.getElementById('cartCouponRow').style.display = 'flex';
        document.getElementById('cartCouponAmount').innerText = `- ${window.formatStorePrice(couponDiscountAmount)} (-${activeCoupon.percent}%)`;
    } else {
        document.getElementById('cartCouponRow').style.display = 'none';
    }

    document.getElementById('cartTotalPrice').innerText = window.formatStorePrice(finalTotal);

    // Guardar el total en una variable global para el checkout
    window.currentCartFinalTotal = finalTotal;
};

// ==========================================
// 🚀 MOTOR DE CONVERSIÓN DE MONEDA (LOCAL / USDT)
// ==========================================
window.storeDisplayCurrency = 'local'; // Por defecto muestra moneda local

window.formatStorePrice = (priceLocal) => {
    // Lee la data de la tienda o del portal
    const data = window.publicStoreDataCache || (typeof portalStoreData !== 'undefined' ? portalStoreData : null);
    if (!data) return `${priceLocal.toFixed(2)}`;

    // Si el interruptor está en USDT y el vendedor configuró la tasa
    if (window.storeDisplayCurrency === 'USDT' && data.binanceExchangeRate) {
        const rate = parseFloat(data.binanceExchangeRate);
        if (rate > 0) {
            return `USDT ${(priceLocal / rate).toFixed(2)}`;
        }
    }
    // Si no, muestra la moneda local normal
    return `${data.currency || 'S/'}${priceLocal.toFixed(2)}`;
};

window.toggleStoreCurrency = () => {
    const btn = document.getElementById('storeCurrencyToggleBtn');
    const data = window.publicStoreDataCache || portalStoreData;

    if (!data.binanceExchangeRate || parseFloat(data.binanceExchangeRate) <= 0) {
        return window.showNotification("⚠️ El vendedor no ha configurado el tipo de cambio para USDT.");
    }

    // Intercambia el estado y cambia el texto del botón
    if (window.storeDisplayCurrency === 'local') {
        window.storeDisplayCurrency = 'USDT';
        if (btn) btn.innerHTML = `<i class='bx bx-transfer-alt'></i> Mostrar en ${data.currency || 'S/'}`;
    } else {
        window.storeDisplayCurrency = 'local';
        if (btn) btn.innerHTML = `<i class='bx bx-transfer-alt'></i> Mostrar en USDT`;
    }

    // Recarga las pantallas al instante para que se vea la magia
    if (document.getElementById('publicStoreView').style.display === 'block') window.renderPublicCatalog();
    if (document.getElementById('cartPanel').classList.contains('active')) window.renderCartItems();
    if (document.getElementById('checkoutModal').style.display === 'flex' && typeof currentCheckoutItem !== 'undefined') {
        document.getElementById('checkoutItemPrice').innerText = window.formatStorePrice(currentCheckoutItem.price);
    }
};

/* =========================================================
   MÓDULO: RENDERIZADO DE TIENDA POR "VENTANAS" (SECCIONES FLOTANTES)
========================================================= */
const escapeStoreUiHtml = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

window.updateDynamicCategoryTitleUI = (overrideCat) => {
    const titleContainer = document.getElementById('dynamicCategoryTitle');
    if (!titleContainer) return;

    const searchInput = document.getElementById('publicStoreSearchInput');
    const rawSearch = searchInput ? searchInput.value.trim() : '';
    const typeF = window.currentStoreTypeFilter || 'Todos';
    const catF = overrideCat || window.currentStoreCatFilter || 'Todas';

    titleContainer.classList.toggle('has-search-term', Boolean(rawSearch));

    if (rawSearch) {
        titleContainer.innerHTML = `
            <div class="dynamic-cat-title-wrap">
                <span class="dynamic-cat-icon"><i class='bx bx-search-alt-2'></i></span>
                <h2 class="dynamic-cat-heading">
                    <span class="dynamic-cat-prefix">RESULTADOS:</span> "${escapeStoreUiHtml(rawSearch)}"
                </h2>
            </div>
        `;
        return;
    }

    const isSpecificCat = catF && catF !== 'Todas';
    const titlePrefix = typeF === 'Combo'
        ? 'COMBOS ·'
        : (typeF === 'Servicio' ? 'SERVICIOS ·' : (isSpecificCat ? 'CATEGORÍA ·' : 'EXPLORAR ·'));
    const rawCat = isSpecificCat ? String(catF) : 'TODO EL CATÁLOGO';

    const emojiRegex = /([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g;
    const emojiMatch = rawCat.match(emojiRegex);
    const iconHtml = emojiMatch ? escapeStoreUiHtml(emojiMatch[0]) : "<i class='bx bx-category'></i>";
    const cleanText = (rawCat.replace(emojiRegex, '').trim() || rawCat.trim()).toUpperCase();

    titleContainer.innerHTML = `
        <div class="dynamic-cat-title-wrap">
            <span class="dynamic-cat-icon">${iconHtml}</span>
            <h2 class="dynamic-cat-heading">
                <span class="dynamic-cat-prefix">${titlePrefix}</span> ${escapeStoreUiHtml(cleanText)}
            </h2>
        </div>
    `;
};

window.renderPublicCatalog = () => {
    const catalogBox = document.getElementById('publicStoreCatalog');
    if (!catalogBox) return;
    catalogBox.innerHTML = '';

    const catalog = window.publicCatalogCache || [];
    const data = window.publicStoreDataCache;
    if (!data) return;

    const isStoreOpen = data.storeActive !== false;
    const searchTerm = document.getElementById('publicStoreSearchInput') ? document.getElementById('publicStoreSearchInput').value.toLowerCase().trim() : '';

    // Valores por defecto seguros para evitar que se quede en blanco
    const typeF = window.currentStoreTypeFilter || 'Todos';
    const catF = window.currentStoreCatFilter || 'Todas';

    // 1. Extraemos las categorías ÚNICAS de todo el catálogo para dibujar los botones
    const allCategories = [...new Set(catalog.map(i => i.category).filter(c => c && c !== ''))];
    const catContainer = document.getElementById('publicStoreCategoryFilters');

    if (catContainer && allCategories.length > 0) {
        catContainer.style.display = 'flex';
        const catsSignature = allCategories.join('\u0001');
        if (catContainer.dataset.catsSig !== catsSignature || catContainer.children.length !== allCategories.length + 1) {
            catContainer.dataset.catsSig = catsSignature;
            catContainer.innerHTML = '';

            const buildChip = (val, label) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `spotify-chip-btn ${catF === val ? 'active' : ''}`;
                btn.dataset.catChip = val;
                btn.textContent = label;
                btn.addEventListener('click', (ev) => window.filterStoreCategory(val, ev));
                return btn;
            };

            catContainer.appendChild(buildChip('Todas', 'Todo el Catálogo'));
            allCategories.forEach(cat => {
                catContainer.appendChild(buildChip(cat, cat));
            });
        } else {
            catContainer.querySelectorAll('.spotify-chip-btn').forEach(btn => {
                const chipVal = btn.dataset.catChip || (btn.textContent === 'Todo el Catálogo' ? 'Todas' : btn.textContent);
                btn.classList.toggle('active', chipVal === catF);
            });
        }
    } else if (catContainer) {
        catContainer.style.display = 'none';
    }

    // 2. Generamos el Título Dinámico con alto contraste claro/oscuro
    window.updateDynamicCategoryTitleUI(catF);

    // 3. Renderizar las Secciones Flotantes por Categoría (sin cajas contenedoras)
    let activeCategoriesToRender = catF === 'Todas' ? [...new Set(catalog.map(i => i.category || 'Otros'))] : [catF];
    let itemsMostrados = 0;

    activeCategoriesToRender.forEach(categoriaActual => {
        // Filtramos los items de esta categoría que también cumplan con Type y Búsqueda
        const itemsEnCategoria = catalog.filter(item => {
            const itemCat = item.category || 'Otros';
            const matchCat = itemCat === categoriaActual;
            const matchType = typeF === 'Todos' || item.type === typeF;
            const matchSearch = item.platform.toLowerCase().includes(searchTerm) || (item.desc && item.desc.toLowerCase().includes(searchTerm));
            return matchCat && matchType && matchSearch;
        });

        if (itemsEnCategoria.length === 0) return;
        itemsMostrados += itemsEnCategoria.length;

        const sectionDiv = document.createElement('div');
        sectionDiv.className = 'store-category-section';
        sectionDiv.dataset.category = categoriaActual;

        sectionDiv.innerHTML = `
            <div class="store-category-header">
                <span class="store-category-icon"><i class='bx bx-category'></i></span>
                <h2 class="store-category-title">${escapeStoreUiHtml(categoriaActual.toUpperCase())}</h2>
            </div>
            <div class="category-items-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 20px;"></div>
        `;

        const gridDiv = sectionDiv.querySelector('.category-items-grid');

        // Renderizar las tarjetas
        itemsEnCategoria.forEach(item => {
            const priceStr = window.formatStorePrice(item.price);
            let isAgotado = item.status === 'agotado';
            let stockHtml = '';

            // Lógica de Etiquetas de Stock
            if (item.badgeOption === 'a_pedido') {
                stockHtml = `<span style="font-size:10px; color:var(--mac-blue); display:block; margin-top:6px; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><i class='bx bx-package'></i> Disponible a pedido</span>`;
            } else if (item.autoStock && item.stockPlatforms && item.stockPlatforms.length > 0 && data.inventory) {
                const stock = data.inventory || [];
                if (item.type === 'Combo') {
                    const counts = item.stockPlatforms.map(p => stock.filter(i => i.status === 'libre' && i.platform === p).length);
                    const comboDisponible = Math.min(...counts);
                    if (comboDisponible === 0) isAgotado = true;
                    const colorStock = comboDisponible > 2 ? 'var(--mac-green)' : (comboDisponible > 0 ? 'var(--mac-orange)' : 'var(--mac-red)');
                    stockHtml = `<span style="font-size:10px; color:var(--mac-text-secondary); display:block; margin-top:6px; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><i class='bx bx-box'></i> Stock Combo: <span style="color:${colorStock};">${comboDisponible} disp.</span></span>`;
                } else {
                    const cantidadLibre = stock.filter(i => i.status === 'libre' && i.platform === item.stockPlatforms[0]).length;
                    if (cantidadLibre === 0) isAgotado = true;
                    const colorStock = cantidadLibre > 2 ? 'var(--mac-green)' : (cantidadLibre > 0 ? 'var(--mac-orange)' : 'var(--mac-red)');
                    stockHtml = `<span style="font-size:10px; color:var(--mac-text-secondary); display:block; margin-top:6px; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><i class='bx bx-box'></i> Stock en vivo: <span style="color:${colorStock};">${cantidadLibre} disp.</span></span>`;
                }
            }

            let typeBadgeHtml = item.type === 'Combo' ? `<div class="store-vibrant-badge badge-combo"><i class='bx bx-gift'></i> Combo</div>` : '';
            if (item.requiresInvite) typeBadgeHtml += `<div class="store-vibrant-badge" style="background:var(--mac-orange); color:white;"><i class='bx bx-envelope'></i> Invitación</div>`;
            if (item.badgeOption) {
                if (item.badgeOption === 'oferta') typeBadgeHtml += `<div class="store-vibrant-badge badge-oferta"><i class='bx bxs-flame'></i> Oferta Especial</div>`;
                else if (item.badgeOption === 'poco_stock') typeBadgeHtml += `<div class="store-vibrant-badge badge-oferta" style="background: linear-gradient(135deg, #FF9500 0%, #FF5E00 100%);"><i class='bx bx-error-alt'></i> Poco Stock</div>`;
                else if (item.badgeOption === 'tiempo_limitado') typeBadgeHtml += `<div class="store-vibrant-badge badge-oferta" style="background: linear-gradient(135deg, #AF52DE 0%, #5856D6 100%);"><i class='bx bxs-time-five'></i> Tiempo Limitado</div>`;
                else if (item.badgeOption === 'nuevo') typeBadgeHtml += `<div class="store-vibrant-badge badge-oferta" style="background: linear-gradient(135deg, #34C759 0%, #28CD41 100%);"><i class='bx bxs-star'></i> Nuevo Ingreso</div>`;
                else if (item.badgeOption === 'a_pedido' && !item.requiresInvite) typeBadgeHtml += `<div class="store-vibrant-badge badge-oferta" style="background: linear-gradient(135deg, #007AFF 0%, #0056b3 100%);"><i class='bx bx-package'></i> A Pedido</div>`;
            }
            const badgesWrapperHtml = typeBadgeHtml ? `<div class="store-card-badges-row">${typeBadgeHtml}</div>` : '';
            // --- INICIO NUEVO BADGE DE RESEÑAS ---
            let ratingHtml = '';
            const productReviews = (window.publicReviewsCache || []).filter(r => (r.platform || r.plataforma || r.originalPlatform) === item.platform);
            if (productReviews.length > 0) {
                const sum = productReviews.reduce((acc, r) => acc + (r.rating || 5), 0);
                const avg = (sum / productReviews.length).toFixed(1);
                ratingHtml = `<div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 13px; color: #FFD700; font-weight: bold; margin-bottom: 12px;"><i class='bx bxs-star'></i> ${avg} <span style="color: var(--mac-text-secondary); font-size: 11px;">(${productReviews.length})</span></div>`;
            }

            const titleSafe = item.platform.replace(/'/g, "\\'").replace(/"/g, '&quot;');
            const descSafe = item.desc ? item.desc.replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/\n/g, '\\n').replace(/\r/g, '') : 'Sin detalles adicionales.';
            const imgHTML = item.imgUrl ? `<img src="${item.imgUrl}" alt="${item.platform}">` : `<div style="width:100%; height:100%; background:var(--mac-gray); display:flex; align-items:center; justify-content:center;"><i class='bx bx-play-circle' style='font-size:48px; color:var(--mac-text-secondary); opacity:0.3;'></i></div>`;

            // --- INICIO GENERADOR DE PESTAÑAS PÚBLICAS ---
            let tabsData = item.storeTabs || [];
            if (tabsData.length === 0) { // Retrocompatibilidad para productos viejos
                const opts = item.pricingOptions && item.pricingOptions.length > 0 ? item.pricingOptions : [{ label: '1 Mes', price: item.price }];
                tabsData = [{ name: 'General', options: opts }];
            }

            const showTabs = tabsData.length > 1 || (tabsData.length === 1 && tabsData[0].name !== 'General' && tabsData[0].name !== 'Opciones' && tabsData[0].name !== '');
            let tabsHtml = '';

            if (showTabs) {
                tabsHtml += `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:18px; padding-bottom:4px;">`;
                tabsData.forEach((t, i) => {
                    const isSelected = i === 0;
                    const bg = isSelected ? 'var(--mac-blue)' : 'var(--mac-surface)';
                    const color = isSelected ? 'white' : 'var(--mac-text-secondary)';
                    const border = isSelected ? 'var(--mac-blue)' : 'var(--mac-border)';
                    tabsHtml += `<div id="pub_tab_${item.id}_${i}" onclick="window.selectPubTab('${item.id}', ${i})" class="pub-tab-${item.id}" style="background:${bg}; color:${color}; border: 1px solid ${border}; padding:6px 14px; border-radius:20px; font-size:12px; font-weight:bold; cursor:pointer; white-space:nowrap; transition: 0.2s;">${t.name}</div>`;
                });
                tabsHtml += `</div>`;
            }

            let optionsHtml = `<div id="pub_options_${item.id}" style="display:flex; flex-direction:column; gap:8px; width:100%; margin-bottom:20px;">`;
            // Dibujamos las opciones de la Primera Pestaña por defecto
            tabsData[0].options.forEach((opt, i) => {
                const isSelected = i === 0;
                const borderColor = isSelected ? 'var(--mac-blue)' : 'var(--mac-border)';
                const bg = isSelected ? 'rgba(0, 122, 255, 0.1)' : 'var(--mac-surface)';
                optionsHtml += `
                    <label id="opt_label_${item.id}_${i}" onclick="window.selectPubOption('${item.id}', 0, ${i}, ${opt.price}, '${opt.label.replace(/'/g, "\\'")}')" class="pub-opt-${item.id}" style="display:flex; justify-content:space-between; align-items:center; padding:12px 15px; border-radius:12px; border:1px solid ${borderColor}; background:${bg}; cursor:pointer; transition:all 0.2s;">
                        <span style="font-size:14px; font-weight:600; color:var(--mac-text-main);">${opt.label}</span>
                        <span style="font-size:15px; font-weight:800; color:var(--mac-text-main);">${window.formatStorePrice(opt.price)}</span>
                    </label>
                `;
            });
            optionsHtml += `</div>`;

            if (!window.storeItemsTabsData) window.storeItemsTabsData = {};
            window.storeItemsTabsData[item.id] = tabsData;
            window.storeSelectedOptions[item.id] = { price: tabsData[0].options[0].price, label: (tabsData[0].name !== 'General' && showTabs ? tabsData[0].name + ' - ' : '') + tabsData[0].options[0].label, tabName: tabsData[0].name, variantName: tabsData[0].options[0].label };

            let pricingHtml = `
                ${tabsHtml}
                ${optionsHtml}
            `;
            // --- FIN GENERADOR DE PESTAÑAS PÚBLICAS ---

            let btnHTML = '';
            if (!isStoreOpen) {
                btnHTML = `<button type="button" disabled class="store-add-to-cart-btn" style="width:100%; padding:14px; border-radius:14px; font-weight:800; font-size:15px; background: var(--mac-gray); color: var(--mac-text-secondary); border:none;"><i class='bx bx-store-alt'></i> Tienda Cerrada</button>`;
            } else if (isAgotado) {
                btnHTML = `<button type="button" disabled class="store-add-to-cart-btn" style="width:100%; padding:14px; border-radius:14px; font-weight:800; font-size:15px; background: var(--mac-red); color: white; border:none;">Agotado</button>`;
            } else {
                btnHTML = `<button type="button" class="store-add-to-cart-btn" onclick="window.addToCartWithOptions('${item.id}')" style="width:100%; padding:14px; border-radius:14px; font-weight:800; font-size:15px; background: linear-gradient(135deg, #007AFF 0%, #5856D6 100%); color: white; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; box-shadow: 0 4px 15px rgba(0, 122, 255, 0.3); transition: transform 0.2s;" onmouseover="this.style.transform='scale(1.02)'" onmouseout="this.style.transform='scale(1)'">
                    Añadir al carrito <i class='bx bx-cart-add' style="font-size:20px;"></i>
                </button>`;
            }

            const detailsChipText = productReviews.length > 0
                ? `Ver detalles y reseñas (${productReviews.length})`
                : `Ver detalles y reseñas`;

            const card = document.createElement('div');
            card.className = `store-product-card ${isAgotado || !isStoreOpen ? 'is-agotado' : ''}`;

            card.innerHTML = `
                ${badgesWrapperHtml}
                <button type="button" class="store-share-btn" onclick="event.stopPropagation(); window.shareProduct('${item.id}')" title="Compartir Oferta"><i class='bx bx-share-alt'></i></button>
                <div class="store-product-visual" onclick="window.openProductDesc('${titleSafe}', '${descSafe}')">
                    ${imgHTML}
                    <div class="store-product-visual-overlay"><span class="view-desc-hint"><i class='bx bx-zoom-in'></i> Detalles y reseñas</span></div>
                </div>
                <div class="store-product-glass-footer" style="padding: 15px; display: flex; flex-direction: column;">
                    <div class="store-card-body">
                        ${ratingHtml}
                        <strong class="store-product-title" style="display:block; font-size:18px; line-height:1.3; color: var(--mac-text-main); word-break: break-word; text-align: center; margin-bottom: 6px;">${item.platform}</strong>
                        <div class="store-details-row">
                            <button type="button" class="store-details-trigger" onclick="event.stopPropagation(); window.openProductDesc('${titleSafe}', '${descSafe}')">
                                <i class='bx bx-info-circle'></i> <span>${detailsChipText}</span>
                            </button>
                        </div>
                        ${stockHtml ? `<div class="store-stock-line" style="text-align:center; margin-top:4px; margin-bottom:14px;">${stockHtml}</div>` : ''}
                        ${pricingHtml}
                    </div>
                    <div class="store-card-cta-area">
                        <div class="store-price-summary" style="text-align: center; margin-top: 4px; margin-bottom: 14px; font-size: 24px; font-weight: 900; color: var(--mac-green);" id="priceDisplay_${item.id}">
                            ${window.formatStorePrice(tabsData[0].options[0].price)}
                        </div>
                        ${btnHTML}
                    </div>
                </div>
            `;
            gridDiv.appendChild(card);
        });

        catalogBox.appendChild(sectionDiv);
    });

    if (itemsMostrados === 0) {
        catalogBox.innerHTML = '<p style="text-align:center; color:var(--mac-text-secondary); width: 100%; grid-column: 1/-1; padding: 40px 0; font-weight: 500;">No hay productos que coincidan con la búsqueda o filtro.</p>';
    }
};

// Pequeño parche para el Checkout (Enviamos el total ya con descuento)
const originalOpenCheckout = window.openCheckoutFromCart;
window.openCheckoutFromCart = () => {
    originalOpenCheckout();
    const data = window.publicStoreDataCache;
    // Sobrescribir el precio con el total calculado
    if (document.getElementById('checkoutItemPrice')) {
        document.getElementById('checkoutItemPrice').innerText = `${data.currency || 'S/'}${window.currentCartFinalTotal.toFixed(2)}`;
    }
    if (currentCheckoutItem) currentCheckoutItem.price = window.currentCartFinalTotal; // Para que pase a la BD
};
/* =========================================================
   MÓDULO: EXPORTADOR DE CATÁLOGO A ESTADOS (IMÁGENES HD)
========================================================= */
window.generateCatalogImages = async () => {
    const catalog = currentUserData.storeCatalog || [];
    const availableItems = catalog.filter(i => i.status !== 'agotado');

    if (availableItems.length === 0) {
        return window.showNotification("⚠️ No tienes productos disponibles en el catálogo para exportar.");
    }

    // Modal de espera
    Swal.fire({
        title: '📸 Preparando Estudio Fotográfico',
        html: '<p style="color:var(--mac-text-secondary); font-size:14px;">Estamos agrupando tus productos y generando las imágenes en alta calidad (1080x1920). Esto puede tomar unos segundos.</p>',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); },
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    try {
        // 1. Agrupar productos por categoría
        const categories = {};
        availableItems.forEach(item => {
            const cat = item.category || 'VARIOS';
            if (!categories[cat]) categories[cat] = [];
            categories[cat].push(item);
        });

        // 2. Pre-cargar el Logo y Banner del usuario (Conversión a Base64 para evitar errores CORS en html2canvas)
        const loadImgToBase64 = async (url) => {
            if (!url) return null;
            return new Promise((resolve) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.src = url + (url.includes('?') ? '&' : '?') + 'cb=' + new Date().getTime();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width; canvas.height = img.height;
                    canvas.getContext('2d').drawImage(img, 0, 0);
                    resolve(canvas.toDataURL('image/png'));
                };
                img.onerror = () => resolve(null);
            });
        };

        const safeLogoBase64 = await loadImgToBase64(currentUserData.logoUrl);
        const safeBannerBase64 = await loadImgToBase64(currentUserData.bannerUrl);

        // Referencias de la plantilla DOM
        const template = document.getElementById('statusExportTemplate');
        template.style.left = '0px'; // Lo traemos al frente visiblemente invisible (z-index negativo)

        document.getElementById('statusBrandName').innerText = currentUserData.name || 'Mi Marca';

        const logoEl = document.getElementById('statusLogo');
        if (safeLogoBase64) {
            logoEl.src = safeLogoBase64;
            logoEl.style.display = 'block';
        } else {
            logoEl.style.display = 'none';
        }

        const bannerEl = document.getElementById('statusBannerBg');
        if (safeBannerBase64) {
            bannerEl.style.backgroundImage = `url(${safeBannerBase64})`;
        } else {
            bannerEl.style.backgroundImage = 'none';
        }

        // Llenar métodos de pago
        const pmContainer = document.getElementById('statusPaymentMethods');
        pmContainer.innerHTML = '';
        const methods = currentUserData.paymentMethods || [];
        if (methods.length > 0) {
            methods.forEach(m => {
                pmContainer.innerHTML += `<span style="background: rgba(255,255,255,0.1); border: 2px solid rgba(255,255,255,0.2); padding: 10px 20px; border-radius: 15px; font-size: 20px; font-weight: bold;">🏦 ${m.bank}</span>`;
            });
        } else {
            pmContainer.innerHTML = `<span style="background: rgba(255,255,255,0.1); border: 2px solid rgba(255,255,255,0.2); padding: 10px 20px; border-radius: 15px; font-size: 20px; font-weight: bold;">💳 Pregunta por nuestros medios de pago</span>`;
        }

        // 3. Crear imágenes página por página
        let generatedImagesUrls = [];
        const itemsPerPage = 4; // Máximo 4 productos por estado para que se vea legible

        for (const cat in categories) {
            const items = categories[cat];
            document.getElementById('statusCategoryTitle').innerText = cat;

            for (let i = 0; i < items.length; i += itemsPerPage) {
                const chunk = items.slice(i, i + itemsPerPage);

                // Llenar los productos en el contenedor
                const itemsContainer = document.getElementById('statusItemsContainer');
                itemsContainer.innerHTML = '';

                for (const item of chunk) {
                    // Cargar imagen del producto si tiene
                    let prodImgHtml = `<div style="width: 220px; height: 220px; background: rgba(255,255,255,0.05); border-radius: 30px; display:flex; align-items:center; justify-content:center; border: 2px dashed rgba(255,255,255,0.2);"><i class='bx bx-play-circle' style='font-size:80px; color:rgba(255,255,255,0.2);'></i></div>`;
                    if (item.imgUrl) {
                        const safeProdImg = await loadImgToBase64(item.imgUrl);
                        if (safeProdImg) {
                            prodImgHtml = `<img src="${safeProdImg}" style="width: 220px; height: 220px; border-radius: 30px; object-fit: cover; box-shadow: 0 10px 30px rgba(0,0,0,0.5);">`;
                        }
                    }

                    // Armar los precios (máximo mostrar 2 para no romper el diseño)
                    let preciosHtml = '';
                    const opciones = item.pricingOptions && item.pricingOptions.length > 0 ? item.pricingOptions : [{ label: '1 Mes', price: item.price }];

                    opciones.slice(0, 2).forEach(opt => {
                        preciosHtml += `
                            <div style="background: rgba(255,255,255,0.1); padding: 12px 25px; border-radius: 20px; display: inline-flex; flex-direction: column; justify-content: center; border: 1px solid rgba(255,255,255,0.15);">
                                <span style="font-size: 16px; color: #86868b; font-weight: bold; text-transform: uppercase;">${opt.label}</span>
                                <span style="font-size: 28px; color: #fff; font-weight: 900;">${currentUserData.currency || 'S/'}${opt.price.toFixed(2)}</span>
                            </div>
                        `;
                    });

                    // Etiqueta destacada
                    let tagHtml = '';
                    if (item.badgeOption === 'oferta') tagHtml = `<span style="background: #FF2D55; color: white; font-size: 18px; padding: 6px 15px; border-radius: 12px; font-weight: bold; margin-left: 15px;">🔥 OFERTA</span>`;
                    else if (item.badgeOption === 'nuevo') tagHtml = `<span style="background: #34C759; color: white; font-size: 18px; padding: 6px 15px; border-radius: 12px; font-weight: bold; margin-left: 15px;">✨ NUEVO</span>`;

                    // Ensamblar tarjeta horizontal
                    itemsContainer.innerHTML += `
                        <div style="background: rgba(255,255,255,0.03); border: 2px solid rgba(255,255,255,0.08); border-radius: 40px; padding: 30px; display: flex; gap: 40px; align-items: center; box-shadow: 0 10px 40px rgba(0,0,0,0.2);">
                            ${prodImgHtml}
                            <div style="flex: 1;">
                                <h3 style="margin: 0 0 15px 0; font-size: 42px; color: #ffffff; line-height: 1.1; font-weight: 800;">${item.platform} ${tagHtml}</h3>
                                <div style="display: flex; gap: 15px; flex-wrap: wrap;">
                                    ${preciosHtml}
                                </div>
                            </div>
                        </div>
                    `;
                }

                // Dar tiempo al DOM para renderizar
                await new Promise(r => setTimeout(r, 200));

                // Tomar la foto
                const canvas = await html2canvas(template, {
                    backgroundColor: '#1c1c1e',
                    scale: 1, // Escala 1 = 1080x1920 nativo
                    useCORS: true,
                    logging: false
                });

                generatedImagesUrls.push({
                    url: canvas.toDataURL('image/png'),
                    name: `Estado_${cat.replace(/\s+/g, '_')}_Parte_${(i / itemsPerPage) + 1}.png`
                });
            }
        }

        template.style.left = '-9999px'; // Ocultar plantilla nuevamente

        // 4. Descargar imágenes automáticamente en secuencia
        Swal.fire({
            icon: 'success',
            title: '¡Listo!',
            text: `Se generaron ${generatedImagesUrls.length} imagen(es). Comenzando la descarga...`,
            timer: 2000,
            showConfirmButton: false,
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        });

        // Loop de descarga con pausa para que el navegador no bloquee los popups
        for (let i = 0; i < generatedImagesUrls.length; i++) {
            const imgData = generatedImagesUrls[i];
            const link = document.createElement('a');
            link.download = imgData.name;
            link.href = imgData.url;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            await new Promise(r => setTimeout(r, 800)); // Pausa de 800ms entre descargas
        }

    } catch (error) {
        console.error("Error generando estados:", error);
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Ocurrió un problema al generar las imágenes. Intenta subir tu logo y banner nuevamente.',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        });
        document.getElementById('statusExportTemplate').style.left = '-9999px';
    }
};
/* =========================================================
   🤖 TUTORIAL CONTEXTUAL DINÁMICO (DRIVER.JS)
========================================================= */
window.startContextTutorial = () => {
    // 1. Detectamos la sección exacta usando la misma lógica del Asistente
    let activeSection = 'clientes';

    if (document.getElementById('adminView').style.display === 'block') {
        activeSection = 'admin';
    } else if (document.getElementById('inventoryModal').classList.contains('active-section') || document.getElementById('inventoryModal').style.display === 'flex') {
        activeSection = 'inventory';
    } else if (document.getElementById('storeModal').classList.contains('active-section') || document.getElementById('storeModal').style.display === 'flex') {
        activeSection = 'store';
    } else if (document.getElementById('pedidosModal').classList.contains('active-section') || document.getElementById('pedidosModal').style.display === 'flex') {
        activeSection = 'pedidos';
    } else if (document.getElementById('profileSection').classList.contains('active-section')) {
        activeSection = 'profile';
    } else if (document.getElementById('accountsTableContainer').style.display === 'block') {
        activeSection = 'matrices';
    }

    // 2. Cerramos el panel del asistente para que no estorbe visualmente
    window.closeAssistant();

    // 3. Diccionario maestro de recorridos por sección
    const tutorialSteps = {
        'clientes': [
            { popover: { title: 'Gestión de Clientes', description: 'Aquí puedes registrar, editar y administrar todos tus clientes.' } },
            { element: '#homeSection .header-top', popover: { title: 'Acciones Rápidas', description: 'Accede al Portal de Clientes, Finanzas o Auto-WA desde aquí.' } },
            { element: '#clientForm', popover: { title: 'Registrar Cliente', description: 'Llena este formulario para registrar una nueva venta o renovación.' } },
            { element: '#topControlsBar', popover: { title: 'Buscador y Filtros', description: 'Busca clientes por nombre, teléfono o fíltralos por su estado.' } },
            { element: '#mainTable', popover: { title: 'Lista de Clientes', description: 'Tus clientes aparecerán aquí. Haz clic en "⚙️ Opciones" para WhatsApp, Portal o Renovar.' } }
        ],
        'matrices': [
            { popover: { title: 'Cuentas Matrices', description: 'Aquí gestionas tus cuentas completas y controlas la disponibilidad de sus perfiles.' } },
            { element: '#accountsTableContainer button', popover: { title: 'Nueva Matriz', description: 'Haz clic aquí para agregar una cuenta proveedora o propia al sistema.' } },
            { element: '#masterAccountsList', popover: { title: 'Lista de Matrices', description: 'Visualiza el estado de cada cuenta, sus ganancias y asigna perfiles libres a tus clientes.' } }
        ],
        'inventory': [
            { popover: { title: 'Inventario de Cuentas', description: 'Tu bodega privada de cuentas libres, listas para ser vendidas.' } },
            { element: '#invPlatform', popover: { title: 'Añadir al Stock', description: 'Ingresa los datos de una nueva cuenta aquí para tenerla lista cuando alguien te compre.' } },
            { element: '#inventoryList', popover: { title: 'Cuentas Disponibles', description: 'Usa el botón verde de "Entregar" para enviar rápidamente una cuenta a un cliente nuevo.' } }
        ],
        'store': [
            { popover: { title: 'Mi Tiendita Web', description: 'Configura tu catálogo público para vender en automático 24/7.' } },
            { element: '.chrome-tabs-container', popover: { title: 'Pestañas de Configuración', description: 'Navega fácilmente entre tu Catálogo, Cupones de descuento y Ajustes Generales.' } },
            { element: '#storePlatform', popover: { title: 'Agregar Producto', description: 'Añade nuevos servicios o combos a tu tienda desde este formulario.' } },
            { element: '#storeActiveToggle', popover: { title: 'Interruptor de Tienda', description: 'Controla si tu tienda está ABIERTA o CERRADA para el público.' } }
        ],
        'pedidos': [
            { popover: { title: 'Ventas Pendientes', description: 'Aquí llegarán todas las compras y comprobantes de pago de tu Tiendita Web.' } },
            { element: '#pedidosList', popover: { title: 'Revisar y Aprobar', description: 'Verifica la captura de pago y aprueba la entrega para que el sistema le asigne la cuenta al cliente.' } }
        ],
        'profile': [
            { popover: { title: 'Mi Perfil & Bot', description: 'Configura la identidad visual de tu negocio y la automatización de WhatsApp.' } },
            { element: '#editLogoUpload', popover: { title: 'Marca Blanca', description: 'Sube tu logo y banner para personalizar tu Tiendita y tus recibos.' } },
            { element: '#newCustomServiceInput', popover: { title: 'Servicios Personalizados', description: 'Agrega las plataformas exactas que tú vendes para que aparezcan en todo tu panel.' } },
            { element: '#paymentMethodsContainer', popover: { title: 'Métodos de Pago', description: 'Configura Yape, Plin o Binance para que tus clientes te paguen en la tienda.' } },
            { element: '#qrContainer', popover: { title: 'Bot de WhatsApp', description: 'Escanea el QR para que tu número envíe los mensajes automáticos de cobro y entregas.' } }
        ],
        'admin': [
            { popover: { title: 'Panel Global A.G.C.', description: 'Control total de todos los distribuidores del sistema.' } },
            { element: '#adminFilterPlan', popover: { title: 'Filtros y Búsqueda', description: 'Busca distribuidores rápidamente por su estado o nivel de plan.' } },
            { element: '#btnSubmitNews', popover: { title: 'Novedades', description: 'Publica noticias, actualizaciones o avisos importantes para todos los paneles.' } }
        ]
    };

    // 4. Lanzamos Driver.js
    const driver = window.driver.js.driver;
    const driverObj = driver({
        showProgress: true,
        nextBtnText: 'Siguiente &rarr;',
        prevBtnText: '&larr; Atrás',
        doneBtnText: '¡Entendido! 🚀',
        popoverClass: 'driverjs-theme-dark',
        // Seleccionamos los pasos de la sección activa (o por defecto, la de clientes)
        steps: tutorialSteps[activeSection] || tutorialSteps['clientes']
    });

    driverObj.drive();
};


// Función para el efecto sorpresa visual (Cambia el precio verde grande en vivo)
window.updateCardPrice = (itemId, selectEl) => {
    const option = selectEl.options[selectEl.selectedIndex];
    const price = parseFloat(option.getAttribute('data-price'));
    const displayEl = document.getElementById('price_display_' + itemId);
    if (displayEl) {
        displayEl.innerText = `${window.publicStoreDataCache.currency || 'S/'}${price.toFixed(2)}`;
        // Pequeño efecto de latido para que el cliente note el cambio
        displayEl.style.transform = 'scale(1.1)';
        setTimeout(() => displayEl.style.transform = 'scale(1)', 150);
    }
};

// Función para atrapar el precio exacto y agregarlo al carrito
window.addToCartConDuracion = (itemId) => {
    const catalog = window.publicCatalogCache || [];
    const originalItem = catalog.find(i => i.id === itemId);
    if (!originalItem) return;

    const selectElement = document.getElementById('duracion_' + itemId);
    const meses = parseInt(selectElement.value) || 1;
    const option = selectElement.options[selectElement.selectedIndex];
    const finalPrice = parseFloat(option.getAttribute('data-price'));

    // Clonamos para no alterar la BD original
    const cartItem = { ...originalItem };
    cartItem.price = finalPrice;
    cartItem.basePlatform = originalItem.platform;
    cartItem.saleType = cartItem.type === 'Completa' ? 'Completa' : 'Perfil';
    cartItem.months = meses;

    // Personalizamos el nombre en el carrito
    if (meses > 1) {
        cartItem.platform = `${originalItem.platform} (${meses} Meses)`;
    }

    window.storeCart.push(cartItem);
    document.getElementById('cartBadge').innerText = window.storeCart.length;
    document.getElementById('floatingCartBtn').style.display = 'flex';

    document.getElementById('cartPanelOverlay').classList.add('active');
    document.getElementById('cartPanel').classList.add('active');
    window.renderCartItems();
};

// Ilumina la opción seleccionada y apaga las demás
window.selectPricingOption = (itemId, index) => {
    const labels = document.querySelectorAll(`[id^="opt_label_${itemId}_"]`);
    labels.forEach((lbl, i) => {
        if (i === index) {
            lbl.style.borderColor = 'var(--mac-blue)';
            lbl.style.background = 'rgba(0, 122, 255, 0.1)';
            lbl.querySelector('input').checked = true;
        } else {
            lbl.style.borderColor = 'var(--mac-border)';
            lbl.style.background = 'var(--mac-surface)';
            lbl.querySelector('input').checked = false;
        }
    });
};

// Manda al carrito leyendo el radio button invisible
const originalOpenStoreModal = window.openStoreModal;
window.openStoreModal = () => {
    originalOpenStoreModal();
    const builder = document.getElementById('builder-crear');
    if (builder && builder.children.length === 0) {
        window.addTabToBuilder('builder-crear', '1 Mes', [{ label: 'Perfil', price: '' }]);
    }
};

window.addToCartWithOptions = (itemId) => {
    const catalog = window.publicCatalogCache || [];
    const originalItem = catalog.find(i => i.id === itemId);
    if (!originalItem) return;

    // Recupera la opción seleccionada por la función de Pestañas
    const selectedOpt = window.storeSelectedOptions[itemId] || { price: originalItem.price, label: '' };

    const cartItem = { ...originalItem };
    cartItem.price = selectedOpt.price;
    if (selectedOpt.label && selectedOpt.label !== '1 Mes' && selectedOpt.label !== 'General') {
        cartItem.platform = `${originalItem.platform} (${selectedOpt.label})`;
    }

    window.storeCart.push(cartItem);
    document.getElementById('cartBadge').innerText = window.storeCart.length;
    document.getElementById('floatingCartBtn').style.display = 'flex';
    document.getElementById('cartPanelOverlay').classList.add('active');
    document.getElementById('cartPanel').classList.add('active');
    window.renderCartItems();
};

/* =========================================================
   SOPORTE PREMIUM: SCROLL HORIZONTAL EN PC (ARRASTRAR Y RUEDA)
========================================================= */
document.addEventListener('DOMContentLoaded', () => {
    // Atrapamos las dos barras horizontales de la tiendita
    const scrollContainers = [
        document.getElementById('publicStoreCategoryFilters'),
        document.getElementById('publicStoreFilters')
    ];

    scrollContainers.forEach(container => {
        if (!container) return;

        // 1. MODO RUEDA DEL RATÓN
        container.addEventListener('wheel', (evt) => {
            // Solo activamos la rueda horizontal si hay suficientes categorías para scrollear
            if (container.scrollWidth > container.clientWidth) {
                evt.preventDefault(); // Evita que la página baje
                container.scrollLeft += evt.deltaY; // Mueve la barra de lado a lado
            }
        });

        // 2. MODO "CLIC Y ARRASTRAR" (Como si fuera táctil en celular)
        let isDown = false;
        let startX;
        let scrollLeft;

        container.addEventListener('mousedown', (e) => {
            isDown = true;
            container.style.cursor = 'grabbing'; // Cambia el cursor a una manito cerrada
            startX = e.pageX - container.offsetLeft;
            scrollLeft = container.scrollLeft;
        });

        container.addEventListener('mouseleave', () => {
            isDown = false;
            container.style.cursor = 'pointer'; // Vuelve al cursor normal
        });

        container.addEventListener('mouseup', () => {
            isDown = false;
            container.style.cursor = 'pointer';
        });

        container.addEventListener('mousemove', (e) => {
            if (!isDown) return; // Si no está haciendo clic, no hace nada
            e.preventDefault();
            const x = e.pageX - container.offsetLeft;
            const walk = (x - startX) * 2; // El "2" es la velocidad de arrastre
            container.scrollLeft = scrollLeft - walk;
        });
    });
});

// --- CONTROLADOR DE PESTAÑAS DE FINANZAS ---
window.switchFinanceTab = (tabId, element) => {
    // 1. Ocultar todos los contenidos de las pestañas
    document.querySelectorAll('.finance-tab').forEach(tab => {
        tab.style.display = 'none';
    });

    // 2. Mostrar el contenido seleccionado
    document.getElementById(tabId).style.display = 'block';

    // 3. Quitar el color azul a todas las pestañas y ponérselo a la cliqueada
    document.querySelectorAll('#financeSection .chrome-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    element.classList.add('active');

    // 4. Parche mágico para ApexCharts (Fuerza a redibujar los gráficos si estaban ocultos)
    if (tabId === 'tabTendencias') {
        window.dispatchEvent(new Event('resize'));
    }
};

/* =========================================================
   MODO PREVISUALIZACIÓN DEMO (SIN REGISTRO)
========================================================= */
window.isDemoMode = false;

window.checkDemo = () => {
    if (window.isUserAdmin()) return false;
    if (window.isDemoMode) {
        Swal.fire({
            icon: 'info',
            title: 'Modo Previsualización',
            text: 'Estás viendo una demo interactiva. Para guardar cambios, vincular clientes y usar las herramientas, debes crear tu cuenta.',
            confirmButtonText: 'Crear mi cuenta gratis',
            showCancelButton: true,
            cancelButtonText: 'Seguir mirando',
            confirmButtonColor: '#007AFF',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        }).then(r => {
            if (r.isConfirmed) {
                window.location.reload(); // Quita la demo y lo regresa al registro
            }
        });
        return true;
    }
    return false;
};

window.chooseDemoMode = async () => {
    const { value: planElegido } = await Swal.fire({
        title: 'Probar Demo (3 Horas)',
        html: `
            <p style="font-size:13px; color:var(--mac-text-secondary); margin:0 0 10px 0; line-height:1.45;">
                Explora la interfaz sin registro en una sesión interactiva de <b>3 horas</b> (elige Básico, PRO o VIP Platino).
            </p>
            <a href="javascript:void(0)" onclick="Swal.close(); window.openPublicPlanesView();" style="font-size:12.5px; font-weight:700; color:var(--mac-blue); text-decoration:underline;">Ver Planes y Licencias completas</a>
        `,
        input: 'select',
        inputOptions: {
            'basico': 'Demo Plan Básico (3 horas)',
            'pro': 'Demo Plan PRO (3 horas)',
            'vip': 'Demo Plan VIP — Platino + IA 24/7 (3 horas)'
        },
        inputPlaceholder: 'Elige una interfaz demo',
        showCancelButton: true,
        confirmButtonText: 'Entrar a la Demo',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#007AFF',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    if (planElegido) {
        window.startVisualDemo(planElegido);
    }
};

window.startVisualDemo = (plan) => {
    window.isDemoMode = true;
    const formatDemoDate = (offsetDays) => {
        const d = new Date(Date.now() + offsetDays * 86400000);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    // Inyectar datos falsos realistas en memoria local (no toca Firebase)
    currentUser = { uid: 'demo_user' };
    currentUserData = {
        name: 'Usuario Demo',
        country: 'Perú',
        phone: '+51999888777',
        role: 'user',
        active: true,
        activeUntil: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        plan_actual: plan,
        botConfig: {
            agenteActivo: plan === 'vip',
            agenteModo: 'mixto',
            agenteTono: 'cercano'
        },
        currency: 'S/',
        storeAlias: 'demo-store',
        inventory: [
            { id: 'inv1', platform: 'Netflix', type: 'Perfil', months: 1, email: 'demo@netflix.com', pass: '123456', profile: '1', pin: '0000', status: 'libre' },
            { id: 'inv2', platform: 'Disney+', type: 'Completa', months: 1, email: 'disney@demo.com', pass: 'demo123', profile: '', pin: '', status: 'libre' }
        ],
        storeCatalog: [
            { id: 'item1', platform: 'Netflix (1 Mes)', price: 15, pricingOptions: [{ label: '1 Mes', price: 15 }], category: 'Streaming', desc: 'Pantalla 4K Demo', imgUrl: '', type: 'Servicio', status: 'disponible', autoStock: false },
            { id: 'item2', platform: 'Combo Premium', price: 25, pricingOptions: [{ label: '1 Mes', price: 25 }], category: 'Combos', desc: 'Netflix + Disney', imgUrl: '', type: 'Combo', status: 'disponible', autoStock: false }
        ],
        storeCategories: ['Streaming', 'Combos'],
        customServices: ['Netflix', 'Disney+', 'HBO Max', 'Spotify Premium', 'Prime Video'],
        imapEmail: '',
        imapWindowMinutes: 15,
        imapMailboxes: [
            {
                id: 'mbox_demo_1',
                email: 'tucorreo@gmail.com',
                appPassword: 'demo xxxx xxxx xxxx',
                imapHost: ''
            },
            {
                id: 'mbox_demo_2',
                email: 'otrocorreo@gmail.com',
                appPassword: 'demo yyyy yyyy yyyy',
                imapHost: ''
            }
        ],
        codeEmailBindings: [
            {
                id: 'demo_bind_domain',
                email: '@tudominio.com',
                mailboxId: 'mbox_demo_1',
                mailboxEmail: 'tucorreo@gmail.com',
                allPlatforms: false,
                platforms: ['Prime Video', 'Disney+']
            },
            {
                id: 'demo_bind_all',
                email: 'tu.correo@gmail.com',
                mailboxId: 'mbox_demo_2',
                mailboxEmail: 'otrocorreo@gmail.com',
                allPlatforms: true,
                platforms: ['__all__']
            }
        ],
        codeRules: [
            {
                id: 'demo_rule_prime',
                enabled: true,
                nombre: 'Prime Video - Inicio de Sesión',
                plataforma: 'Prime Video',
                remitenteFiltro: 'amazon',
                frasesObligatorias: 'Alguien que conoce tu contraseña quiere acceder',
                frasesBloqueadas: 'cambiar contraseña, restablecer, password reset, cambiar correo, actualizar email, passwort',
                longitudCodigo: '6'
            },
            {
                id: 'demo_rule_netflix',
                enabled: true,
                nombre: 'Netflix - Código Temporal / Hogar',
                plataforma: 'Netflix',
                remitenteFiltro: 'netflix.com',
                frasesObligatorias: 'código de acceso temporal\nactualizar tu Hogar con Netflix',
                frasesBloqueadas: 'cambiar contraseña, restablecer, password reset, cambiar correo, actualizar email, passwort',
                longitudCodigo: '4'
            }
        ],
        financialGoal: 1500
    };
    globalCurrency = 'S/';

    window.demoMasterAccounts = [
        {
            id: 'mat_demo_1',
            userId: 'demo_user',
            platform: 'Netflix',
            email: 'matriz.netflix@demo.com',
            pass: 'DemoNF2026',
            maxProfiles: 5,
            cost: 35,
            provider: 'Proveedor Externo',
            providerName: 'Mayorista Streaming',
            expiryDate: formatDemoDate(14),
            isInvite: false
        },
        {
            id: 'mat_demo_2',
            userId: 'demo_user',
            platform: 'Spotify Premium',
            email: 'familia.spotify@demo.com',
            pass: 'N/A',
            maxProfiles: 6,
            cost: 22,
            provider: 'Cuenta Propia',
            providerName: '',
            expiryDate: formatDemoDate(20),
            isInvite: true
        }
    ];

    clients = [
        {
            id: 'c1', name: 'Juan Pérez', platform: 'Netflix', phone: '+51999888777', date: formatDemoDate(15), cost: 7, price: 15, accountUnits: 1, renovations: 2, portalCode: 'DM12', statusCat: 'active',
            linkedMasterId: 'mat_demo_1', accountEmail: 'matriz.netflix@demo.com', accountPassword: 'DemoNF2026', accountProfile: '1', accountPin: '1234',
            multiAccounts: { 'Netflix': { email: 'matriz.netflix@demo.com', password: 'DemoNF2026', profile: '1', pin: '1234', saleType: 'Perfil', units: 1, months: 1, masterAccountId: 'mat_demo_1' } }
        },
        {
            id: 'c2', name: 'Lucía Paredes', platform: 'Spotify Premium', phone: '+51988777555', date: formatDemoDate(2), cost: 3.67, price: 12, accountUnits: 1, renovations: 1, portalCode: 'DM45', statusCat: 'warning',
            linkedMasterId: 'mat_demo_2', accountEmail: 'lucia.cliente@gmail.com', accountPassword: 'N/A', accountProfile: 'Invitación', accountPin: '',
            multiAccounts: { 'Spotify Premium': { email: 'lucia.cliente@gmail.com', password: 'N/A', profile: 'Invitación', pin: '', saleType: 'Perfil', units: 1, months: 1, masterAccountId: 'mat_demo_2' } }
        },
        {
            id: 'c3', name: 'María Gómez', platform: 'Disney+', phone: '+51999888666', date: formatDemoDate(-2), cost: 8, price: 12, accountUnits: 1, renovations: 0, portalCode: 'DM89', statusCat: 'expired',
            linkedMasterId: null, accountEmail: 'maria@disney.com', accountPassword: 'demo123', accountProfile: '2', accountPin: '2026',
            multiAccounts: { 'Disney+': { email: 'maria@disney.com', password: 'demo123', profile: '2', pin: '2026', saleType: 'Perfil', units: 1, months: 1, masterAccountId: null } }
        }
    ];

    // Interceptar silenciosamente las funciones de guardado para que no rompan
    const funcToBlock = [
        'saveClientData', 'deleteClient', 'renewClient', 'saveWaMessage',
        'saveProfile', 'saveImapCodeEngine', 'addStoreItem', 'deleteStoreItem', 'addInventoryAccount',
        'deleteInventoryAccount', 'saveStoreSettings', 'saveMasterAccount',
        'deleteMasterAccount', 'sendFreeProfilesToInventory', 'corregirVisitasTienda',
        'submitCheckout', 'toggleStoreActive'
    ];

    funcToBlock.forEach(fn => {
        const originalFn = window[fn];
        if (originalFn && !originalFn._demoWrapped) {
            const wrapped = (...args) => {
                if (window.checkDemo()) return;
                return originalFn(...args);
            };
            wrapped._demoWrapped = true;
            window[fn] = wrapped;
        }
    });

    // Renderizar la Vista Principal y ocultar loader de tabla
    showView('appView');

    const tableLoaderEl = document.getElementById('tableLoader');
    if (tableLoaderEl) tableLoaderEl.style.display = 'none';
    const mainTableEl = document.getElementById('mainTable');
    if (mainTableEl) mainTableEl.style.display = 'table';

    const brandName = document.getElementById('brandNameSidebar');
    if (brandName) brandName.innerText = 'Usuario Demo';

    const mobileName = document.getElementById('mobileBrandName');
    if (mobileName) mobileName.innerText = 'Usuario Demo';

    const planBadgeHeader = document.getElementById('userPlanBadge');
    if (planBadgeHeader) {
        planBadgeHeader.removeAttribute('style');
        planBadgeHeader.style.display = 'inline-block';
        if (plan === 'vip') {
            planBadgeHeader.className = 'badge-vip-platinum';
            planBadgeHeader.innerText = 'Plan VIP';
        } else {
            planBadgeHeader.className = 'plan-badge';
            planBadgeHeader.innerText = `Plan ${plan.toUpperCase()}`;
            if (plan === 'pro') {
                planBadgeHeader.style.color = '#FFD700';
                planBadgeHeader.style.backgroundColor = 'rgba(255, 215, 0, 0.1)';
            } else {
                planBadgeHeader.style.color = 'var(--mac-green)';
                planBadgeHeader.style.backgroundColor = 'rgba(52, 199, 89, 0.1)';
            }
        }
    }

    const planBadgeSide = document.getElementById('userPlanBadgeSidebar');
    if (planBadgeSide) {
        planBadgeSide.removeAttribute('style');
        planBadgeSide.innerText = plan === 'vip' ? 'Plan VIP' : `Plan ${plan.toUpperCase()}`;
        planBadgeSide.className = plan === 'vip' ? 'badge-vip-platinum' : (plan === 'pro' ? 'badge-pro-animated' : '');
        planBadgeSide.style.display = 'inline-block';
    }

    window.renderTable();
    window.renderInventory();
    window.syncStoreCategories();
    window.renderStoreItems();
    window.populateAllServiceSelects();
    window.setPendingOrdersBellBadgeState(false, 0);
    if (document.getElementById('statsPanel')) window.toggleStats(true);
    startDemoExpirationWatcher();

    window.showNotification("¡Bienvenido al Modo Demo (3h)! Explora las herramientas.");
};

/* =========================================================
   🚀 NAVEGACIÓN NATIVA (BOTÓN ATRÁS EN MÓVILES)
========================================================= */

// 1. Modificamos la apertura del menú móvil para inyectar historial
const nativeToggleMobileMenu = window.toggleMobileMenu;
window.toggleMobileMenu = () => {
    const sidebar = document.getElementById('mainSidebar');
    // Si se está ABRIENDO en un celular, agregamos un estado al historial
    if (sidebar && !sidebar.classList.contains('mobile-open') && window.innerWidth <= 768) {
        history.pushState({ menu: 'open' }, '', '#menu');
    }
    nativeToggleMobileMenu();
};

// 2. EL CEREBRO: Escuchar el botón físico/gesto "Atrás" del celular
window.addEventListener('popstate', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const planesView = document.getElementById('planesPublicView');
    if (urlParams.get('planes')) {
        if (typeof window.checkPlanesView === 'function') window.checkPlanesView();
        return;
    }
    if (planesView && planesView.style.display === 'block') {
        planesView.style.display = 'none';
        if (!currentUser) {
            showView('authView');
            window.showLogin();
        }
        return;
    }

    // Capa A: Si el menú lateral está abierto en celular, lo cerramos
    const sidebar = document.getElementById('mainSidebar');
    if (sidebar && sidebar.classList.contains('mobile-open')) {
        window.closeMobileMenu();
        return;
    }

    // Capa B: Si hay modales emergentes (Opciones de WhatsApp, Checkout, etc.), cerrarlos
    const openModals = Array.from(document.querySelectorAll('.modal-overlay:not(.dashboard-section)')).filter(m =>
        m.style.display === 'flex'
    );
    if (openModals.length > 0) {
        window.closeModals(false);
        return;
    }

    // Capa C: Si estamos dentro de Tiendita, Inventario o Finanzas -> Volver al Dashboard Central
    const homeSection = document.getElementById('homeSection');
    if (homeSection && !homeSection.classList.contains('active-section')) {
        window.closeModals(true);
    }
});

/* =========================================================
   MÓDULO: SISTEMA DE RESEÑAS Y CALIFICACIONES (ALIEXPRESS)
========================================================= */
window.currentReviewData = { clientId: null, platform: null, clientName: null };
window.currentStarRating = 5;

// Interacción visual de las estrellas en el modal del cliente
document.querySelectorAll('.star-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        window.currentStarRating = parseInt(e.target.getAttribute('data-val'));
        document.querySelectorAll('.star-btn').forEach(s => {
            if (parseInt(s.getAttribute('data-val')) <= window.currentStarRating) {
                s.style.color = '#FFD700'; // Dorado
            } else {
                s.style.color = 'var(--mac-text-secondary)'; // Gris
            }
        });
    });
});

window.openReviewModal = (clientId, platform, clientName, clientPhone) => {
    window.currentReviewData = { clientId, platform, clientName, clientPhone };
    document.getElementById('reviewPlatformName').innerText = platform;
    document.getElementById('reviewComment').value = '';

    window.currentStarRating = 5;
    document.querySelectorAll('.star-btn').forEach(s => s.style.color = '#FFD700');

    document.getElementById('clientReviewModal').style.display = 'flex';
};

window.submitReview = async () => {
    const comment = document.getElementById('reviewComment').value.trim();
    const btn = document.getElementById('btnSubmitReview');
    const origText = btn.innerHTML;
    btn.innerHTML = "Enviando... <i class='bx bx-loader-alt bx-spin'></i>";
    btn.disabled = true;

    try {
        // 1. VALIDACIÓN ANTI-SPAM Y ACTUALIZACIÓN
        // Buscamos si ya existe una reseña de este teléfono para este vendedor
        const qCheck = query(
            collection(db, "reviews"),
            where("vendedorId", "==", portalStoreData.uid),
            where("clientPhone", "==", window.currentReviewData.clientPhone || '')
        );
        const snapCheck = await getDocs(qCheck);

        let yaComento = false;
        let idResenaAnterior = null;

        snapCheck.forEach(doc => {
            const data = doc.data();
            // Verificamos si la plataforma original base (ej: "Netflix") coincide
            if (data.originalPlatform === window.currentReviewData.platform) {
                yaComento = true;
                idResenaAnterior = doc.id;
            }
        });

        if (yaComento) {
            // Si ya había comentado, ACTUALIZAMOS su comentario y lo volvemos a poner en "Pendiente"
            await updateDoc(doc(db, "reviews", idResenaAnterior), {
                rating: window.currentStarRating,
                comment: comment,
                status: 'pendiente', // Pasa a pendiente para que tú lo vuelvas a aprobar
                date: new Date().toISOString()
            });
        } else {
            // Si es su primera vez, creamos la reseña nueva
            await addDoc(collection(db, "reviews"), {
                vendedorId: portalStoreData.uid,
                clientId: window.currentReviewData.clientId,
                clientName: window.currentReviewData.clientName,
                clientPhone: window.currentReviewData.clientPhone || '',
                platform: window.currentReviewData.platform,
                originalPlatform: window.currentReviewData.platform, // <-- CLAVE: Guarda el nombre original intocable
                rating: window.currentStarRating,
                comment: comment,
                status: 'pendiente',
                date: new Date().toISOString()
            });
        }

        document.getElementById('clientReviewModal').style.display = 'none';
        Swal.fire({
            icon: 'success',
            title: '¡Gracias por tu reseña!',
            text: yaComento ? 'Tu calificación anterior ha sido actualizada.' : 'Tu calificación ha sido enviada al proveedor.',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
        });
    } catch (e) {
        console.error(e);
        window.showNotification("Error enviando reseña.");
    } finally {
        btn.innerHTML = origText;
        btn.disabled = false;
    }
};
// ---------------------------------------------------------
// FUNCIONES DEL VENDEDOR (ADMIN) PARA GESTIONAR RESEÑAS
// ---------------------------------------------------------
window.loadAdminReviews = async () => {
    const list = document.getElementById('adminReviewsList');
    if (!list) return;

    if (window.isDemoMode === true) {
        list.innerHTML = buildPlanRequiredNoticeHtml("🔒 Aún no tienes un plan activo para gestionar reseñas reales aquí. Activa tu Plan Básico o PRO para recibir y aprobar reseñas en vivo.");
        return;
    }

    list.innerHTML = '<p style="text-align: center; color: var(--mac-text-secondary); font-size: 13px;">Cargando reseñas...</p>';

    try {
        const qRev = query(collection(db, "reviews"), where("vendedorId", "==", currentUser.uid));
        const snap = await getDocs(qRev);

        if (snap.empty) {
            list.innerHTML = '<p style="text-align: center; color: var(--mac-text-secondary); font-size: 13px; padding: 20px;">Tus clientes aún no han dejado reseñas.</p>';
            return;
        }

        list.innerHTML = '';
        let reviews = [];
        snap.forEach(d => reviews.push({ id: d.id, ...d.data() }));

        // Soporte para fecha en inglés (date) o español (fecha)
        reviews.sort((a, b) => new Date(b.fecha || b.date) - new Date(a.fecha || a.date));

        reviews.forEach(r => {
            let stars = '';
            for (let i = 0; i < 5; i++) {
                stars += `<i class='bx bxs-star' style="color: ${i < r.rating ? '#FFD700' : 'var(--mac-text-secondary)'};"></i>`;
            }

            let statusBadge = r.status === 'aprobada'
                ? `<span style="color: var(--mac-green); font-size: 10px; font-weight: bold; padding: 3px 8px; background: rgba(52, 199, 89, 0.1); border-radius: 6px;">Aprobada (Pública)</span>`
                : `<span style="color: var(--mac-orange); font-size: 10px; font-weight: bold; padding: 3px 8px; background: rgba(255, 149, 0, 0.1); border-radius: 6px;">Pendiente (Oculta)</span>`;

            // 🔥 Variables seguras que evitan el error undefined
            const nombreSeguro = r.clienteNombre || r.clientName || 'Cliente';
            const plataformaSegura = r.plataforma || r.platform || 'Servicio';
            const comentarioSeguro = r.comentario || r.comment || 'Solo dejó calificación por estrellas.';
            const plataformaLimpia = plataformaSegura.replace(/'/g, "\\'"); // Aplicación segura del replace

            list.innerHTML += `
                <div style="background: rgba(255,255,255,0.02); padding: 15px; border-radius: 12px; border: 1px solid var(--mac-border);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <div>
                            <strong style="font-size: 14px; color: var(--mac-text-main);">${nombreSeguro}</strong> 
                            <span style="font-size: 11px; color: var(--mac-text-secondary); display: block; margin-top: 2px;">Servicio: <span style="color: var(--mac-blue); font-weight: bold;">${plataformaSegura}</span></span>
                        </div>
                        ${statusBadge}
                    </div>
                    <div style="font-size: 16px; margin-bottom: 8px;">${stars}</div>
                    <p style="margin: 0 0 15px 0; font-size: 13px; color: var(--mac-text-secondary); font-style: italic;">"${comentarioSeguro}"</p>
                    
                    <div style="display: flex; gap: 8px;">
                        ${r.status === 'pendiente' || r.status === 'oculta'
                    ? `<button class="btn-primary" style="width: max-content; padding: 6px 12px; font-size: 12px; background: var(--mac-green); border: none;" onclick="window.changeReviewStatus('${r.id}', 'aprobada', '${plataformaLimpia}')"><i class='bx bx-check'></i> Aprobar</button>`
                    : `<button class="btn-secondary" style="width: max-content; padding: 6px 12px; font-size: 12px;" onclick="window.changeReviewStatus('${r.id}', 'oculta', '')"><i class='bx bx-hide'></i> Ocultar</button>`}
                        <button class="action-btn btn-del" style="padding: 6px 10px; font-size: 14px;" onclick="window.deleteReview('${r.id}')"><i class='bx bx-trash'></i></button>
                    </div>
                </div>
            `;
        });
    } catch (e) {
        if (isFirestorePermissionError(e)) {
            list.innerHTML = buildPlanRequiredNoticeHtml("🔒 Aún no tienes un plan activo para gestionar reseñas reales aquí. Activa tu Plan Básico o PRO para recibir y aprobar reseñas en vivo.");
        } else {
            console.error(e);
            list.innerHTML = '<p style="color: var(--mac-red); text-align:center;">Error al cargar reseñas.</p>';
        }
    }
};

window.changeReviewStatus = async (id, newStatus, currentPlatform) => {
    if (newStatus === 'aprobada') {
        // 1. Obtenemos el catálogo de la tiendita del usuario
        const catalog = currentUserData.storeCatalog || [];

        if (catalog.length === 0) {
            return window.showNotification("⚠️ No tienes productos en tu tienda para asignar esta reseña.");
        }

        // 2. Creamos las opciones del selector (Si hay coincidencia exacta, se pre-selecciona)
        let optionsHtml = '';
        catalog.forEach(item => {
            const isSelected = (item.platform.toLowerCase() === currentPlatform.toLowerCase()) ? 'selected' : '';
            optionsHtml += `<option value="${item.platform}" ${isSelected}>${item.platform}</option>`;
        });

        // 3. Modal para elegir a dónde va la reseña
        const { value: selectedProduct, isConfirmed } = await Swal.fire({
            title: 'Aprobar Reseña',
            html: `
                <p style="font-size: 13px; color: var(--mac-text-secondary); margin-bottom: 15px; text-align: left;">¿En qué producto de tu tienda pública quieres mostrar este comentario?</p>
                <div style="text-align: left;">
                    <label style="font-size: 12px; font-weight: bold; color: var(--mac-text-main);">Vincular al producto:</label>
                    <select id="swal-review-product" style="width: 100%; padding: 12px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); margin-top: 5px; outline: none;">
                        ${optionsHtml}
                    </select>
                </div>
            `,
            showCancelButton: true,
            confirmButtonText: '<i class="bx bx-check"></i> Publicar en Tienda',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#34C759',
            background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
            color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
            preConfirm: () => {
                return document.getElementById('swal-review-product').value;
            }
        });

        // 4. Si confirma, actualizamos el estado y renombramos la plataforma en la reseña
        if (isConfirmed && selectedProduct) {
            try {
                await updateDoc(doc(db, "reviews", id), {
                    status: newStatus,
                    platform: selectedProduct // <-- AQUÍ SOBREESCRIBIMOS EL NOMBRE PARA QUE HAGA MATCH EXACTO EN LA TIENDITA
                });
                window.showNotification("Reseña aprobada y vinculada ✅");
                window.loadAdminReviews();
            } catch (e) { window.showNotification("Error cambiando estado."); }
        }
    } else {
        // Lógica para ocultar (se mantiene igual)
        try {
            await updateDoc(doc(db, "reviews", id), { status: newStatus });
            window.showNotification("Reseña ocultada 👁️‍🗨️");
            window.loadAdminReviews();
        } catch (e) { window.showNotification("Error cambiando estado."); }
    }
};

window.deleteReview = async (id) => {
    if (!confirm("¿Seguro que deseas eliminar esta reseña permanentemente?")) return;
    try {
        await deleteDoc(doc(db, "reviews", id));
        window.showNotification("🗑️ Reseña eliminada.");
        window.loadAdminReviews();
    } catch (e) { window.showNotification("Error al eliminar."); }
};

// ---------------------------------------------------------
// REESCRITURA DE LA FUNCIÓN openProductDesc (PARA MOSTRAR RESEÑAS PÚBLICAS)
// ---------------------------------------------------------
window.openProductDesc = (title, desc) => {
    document.getElementById('descModalTitle').innerText = title;
    document.getElementById('descModalText').innerText = desc;

    // 1. Obtener el contenedor de reseñas
    const reviewsList = document.getElementById('publicReviewsList');
    if (reviewsList) {
        reviewsList.innerHTML = '';

        // 2. Filtrar reseñas por la plataforma seleccionada
        const productReviews = (window.publicReviewsCache || []).filter(r =>
            (r.platform || r.plataforma || '').toLowerCase() === title.toLowerCase()
        );

        if (productReviews.length === 0) {
            reviewsList.innerHTML = '<p style="font-size: 13px; color: var(--mac-text-secondary); text-align: center; margin: 0;">Aún no hay reseñas para este servicio.</p>';
        } else {
            productReviews.forEach(r => {
                // A) Manejo Seguro del Nombre
                const clientName = r.clienteNombre || r.clientName || r.nombre || 'Cliente';

                // B) Manejo Seguro de la Fecha (Evita "Invalid Date")
                let dateStr = "Fecha reciente";
                const dateVal = r.fechaIso || r.fecha || r.date || r.timestamp;
                if (dateVal) {
                    const dateObj = new Date(dateVal);
                    if (!isNaN(dateObj.getTime())) {
                        dateStr = dateObj.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
                    }
                }

                // C) Manejo Seguro del Comentario
                const rawComment = r.comentario || r.comment || r.text || '';
                const reviewText = rawComment.trim() !== ''
                    ? `"${rawComment}"`
                    : '<span style="font-style: italic; color: var(--mac-text-secondary);">(Dejó una calificación por estrellas)</span>';

                // D) Manejo y Enmascaramiento del Número de Teléfono
                let hiddenPhoneHtml = '';
                const phoneRaw = r.clienteNumero || r.clientPhone || r.phone || r.numero || '';

                if (phoneRaw) {
                    // Quitamos espacios en blanco para evaluar
                    let num = phoneRaw.replace(/\s+/g, '');
                    // Separamos el código de país del resto del número (Ej: +51 y 999888777)
                    const match = num.match(/^(\+\d{2,3})(\d+)$/);
                    let maskedPhone = num;

                    if (match) {
                        const countryCode = match[1];
                        const localNum = match[2];
                        if (localNum.length >= 6) {
                            const visibleStart = localNum.substring(0, 3);
                            const visibleEnd = localNum.substring(localNum.length - 1);
                            const masked = 'X'.repeat(localNum.length - 4);
                            maskedPhone = `${countryCode} ${visibleStart}${masked}${visibleEnd}`;
                        }
                    } else if (num.length >= 8) {
                        // Fallback si no detecta el código de país con "+"
                        const visibleStart = num.substring(0, 6);
                        const visibleEnd = num.substring(num.length - 1);
                        const masked = 'X'.repeat(num.length - 7);
                        maskedPhone = `${visibleStart}${masked}${visibleEnd}`;
                    }

                    hiddenPhoneHtml = `<span style="font-size: 11px; color: var(--mac-text-secondary); display: block; margin-top: 2px;"><i class='bx bxl-whatsapp'></i> ${maskedPhone}</span>`;
                }

                // E) Manejo de Estrellas
                const rating = parseInt(r.rating || r.estrellas || 5);
                let starsHtml = '';
                for (let i = 1; i <= 5; i++) {
                    starsHtml += `<i class='bx bxs-star' style="color: ${i <= rating ? '#FFD700' : 'var(--mac-border)'};"></i>`;
                }

                // F) Renderizar la tarjeta de la reseña
                const div = document.createElement('div');
                div.style.cssText = "background: rgba(255,255,255,0.03); padding: 12px; border-radius: 10px; border: 1px solid var(--mac-border);";
                div.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 5px;">
                        <div>
                            <strong style="color: var(--mac-text-main); font-size: 13px; display: flex; align-items: center; gap: 4px;"><i class='bx bx-user-circle'></i> ${clientName}</strong>
                            ${hiddenPhoneHtml}
                        </div>
                        <span style="font-size: 11px; color: var(--mac-text-secondary); white-space: nowrap;">${dateStr}</span>
                    </div>
                    <div style="margin-bottom: 5px; font-size: 14px;">${starsHtml}</div>
                    <p style="margin: 0; font-size: 13px; color: var(--mac-text-main); line-height: 1.4;">${reviewText}</p>
                `;
                reviewsList.appendChild(div);
            });
        }
    }

    document.getElementById('productDescModal').style.display = 'flex';
};

window.checkUrlRouting = () => {
    const params = new URLSearchParams(window.location.search);
    const seccion = params.get('seccion');

    if (!seccion) return; // Si no hay parámetro, no hace nada

    // Enrutador según la sección
    if (seccion === 'ventas') {
        window.openPedidosModal();
        window.switchDashboardSection('pedidosModal');
    } else if (seccion === 'novedades') {
        window.openNewsModal();
    }

    // Limpiamos la URL sin recargar la página
    const urlLimpia = window.location.protocol + "//" + window.location.host + window.location.pathname;
    window.history.replaceState({}, '', urlLimpia);
};

// --- FUNCIÓN PARA SINCRONIZAR COSTOS ANTIGUOS ---
window.actualizarCostosAntiguos = async () => {
    const btn = document.getElementById('btnSyncCostos');
    const origText = btn?.innerHTML || "<i class='bx bx-sync' style='color: var(--mac-orange);'></i> Sync Costos";

    if (!currentUser?.uid) {
        window.showNotification("ℹ️ No hay costos pendientes por actualizar.");
        return;
    }

    if (btn) btn.innerHTML = "<i class='bx bx-loader-alt bx-spin'></i> Sync...";

    try {
        // Asegurar que todos los clientes estén cargados antes de sincronizar
        if (typeof window.ensureAllClientsLoaded === 'function' && !allClientsLoaded) {
            await window.ensureAllClientsLoaded();
        }

        // 1. Obtener todas las matrices del usuario desde Firestore
        const qMat = query(collection(db, "masterAccounts"), where("userId", "==", currentUser.uid));
        const snapMat = await getDocs(qMat);
        const listaMatrices = snapMat.docs.map(d => ({ id: d.id, ...d.data() }));

        const providersList = currentUserData?.providers || [];
        if (!clients || clients.length === 0 || (providersList.length === 0 && listaMatrices.length === 0)) {
            window.showNotification("ℹ️ No hay costos pendientes por actualizar.");
            return;
        }

        let masterMap = {};
        listaMatrices.forEach(m => { masterMap[m.id] = m; });

        let actualizados = 0;

        // 2. Revisar todos los clientes actuales en memoria
        for (let i = 0; i < clients.length; i++) {
            let c = clients[i];
            let masterId = c.linkedMasterId;

            if (!masterId && c.multiAccounts) {
                for (let platKey in c.multiAccounts) {
                    if (c.multiAccounts[platKey]?.masterAccountId) {
                        masterId = c.multiAccounts[platKey].masterAccountId;
                        break;
                    }
                }
            }

            let nuevoCostoCalculado = null;

            // 3A. Si pertenece a una matriz, calculamos la división
            if (masterId && masterMap[masterId]) {
                let matriz = masterMap[masterId];
                nuevoCostoCalculado = matriz.maxProfiles > 0 ? (parseFloat(matriz.cost || 0) / matriz.maxProfiles) : 0;
            }
            // 3B. Si tiene proveedor registrado en currentUserData.providers, sincronizar con el costo del proveedor
            else if (providersList.length > 0) {
                const provName = (c.providerName || '').trim().toLowerCase();
                const platRaw = (c.platform || '').split(',')[0].replace(/\(.*?\)/g, '').trim().toLowerCase();
                const matchedProv = providersList.find(p =>
                    (provName && (p.name || '').trim().toLowerCase() === provName && (!platRaw || (p.platform || '').trim().toLowerCase() === platRaw)) ||
                    (provName && (p.name || '').trim().toLowerCase() === provName) ||
                    (!provName && platRaw && (p.platform || '').trim().toLowerCase() === platRaw && (parseFloat(c.cost) === 0 || isNaN(parseFloat(c.cost))))
                );
                if (matchedProv && matchedProv.cost !== undefined) {
                    nuevoCostoCalculado = parseFloat(matchedProv.cost) || 0;
                }
            }

            if (nuevoCostoCalculado !== null && Math.abs((parseFloat(c.cost) || 0) - parseFloat(nuevoCostoCalculado)) > 0.001) {
                await updateDoc(doc(db, "clients", c.id), { cost: nuevoCostoCalculado });
                c.cost = nuevoCostoCalculado;
                actualizados++;
            }
        }

        if (actualizados === 0) {
            window.showNotification("ℹ️ No hay costos pendientes por actualizar.");
            return;
        }

        window.showNotification(`✅ ¡Listo! Se actualizaron los costos de ${actualizados} clientes.`);

        // 4. Forzar el recálculo visual en las tablas y gráficos usando Optional Chaining (?.)
        window.renderTable();
        const financeSec = document.getElementById('financeSection');
        const statsPnl = document.getElementById('statsPanel');
        if (financeSec?.classList?.contains('active-section')) {
            window.loadFinanceData();
        } else if (statsPnl?.style?.display === 'grid') {
            window.toggleStats(true);
        }

    } catch (e) {
        console.error("Error en actualizarCostosAntiguos:", e);
        window.showNotification("Error: " + e.message);
    } finally {
        if (btn) btn.innerHTML = origText;
    }
};


window.addPricingOptionField = (label = '', price = '') => {
    const container = document.getElementById('dynamicPricingOptionsContainer');
    const div = document.createElement('div');
    div.className = 'pricing-option-row';
    div.style.cssText = 'display: flex; gap: 8px; align-items: center; margin-top: 5px;';
    div.innerHTML = `
        <input type="text" placeholder="Ej: 3 Meses" value="${label}" class="opt-label" style="flex:1; padding: 10px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 12px;">
        <input type="number" step="0.1" placeholder="Precio" value="${price}" class="opt-price" style="flex:1; padding: 10px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); color: var(--mac-text-main); font-size: 12px;">
        <button type="button" class="action-btn btn-del" style="padding: 6px; border-radius: 6px;" onclick="this.parentElement.remove()"><i class='bx bx-trash'></i></button>
    `;
    container.appendChild(div);
};

window.storeSelectedOptions = {}; // Guarda la opción seleccionada por producto

window.selectStoreTabPricing = (itemId, index, price, label) => {
    // Pintar pestaña activa
    const allTabs = document.querySelectorAll(`[id^="tab_${itemId}_"]`);
    allTabs.forEach(t => {
        t.style.background = 'var(--mac-surface)';
        t.style.color = 'var(--mac-text-secondary)';
        t.style.borderColor = 'var(--mac-border)';
    });

    const activeTab = document.getElementById(`tab_${itemId}_${index}`);
    if (activeTab) {
        activeTab.style.background = 'var(--mac-blue)';
        activeTab.style.color = 'white';
        activeTab.style.borderColor = 'var(--mac-blue)';
    }

    // Cambiar precio en pantalla
    const data = window.publicStoreDataCache;
    const priceDisplay = document.getElementById(`priceDisplay_${itemId}`);
    if (priceDisplay) priceDisplay.innerText = `${data.currency || 'S/'}${price.toFixed(2)}`;

    // Guardar en memoria para el carrito
    window.storeSelectedOptions[itemId] = { price, label };
};

// Y modificar addToCartWithOptions para leer esto:
window.addToCartWithOptions = (itemId) => {
    const catalog = window.publicCatalogCache || [];
    const originalItem = catalog.find(i => i.id === itemId);
    if (!originalItem) return;

    const selectedOpt = window.storeSelectedOptions[itemId] || (originalItem.pricingOptions && originalItem.pricingOptions.length > 0 ? { price: originalItem.pricingOptions[0].price, label: originalItem.pricingOptions[0].label, tabName: 'General', variantName: originalItem.pricingOptions[0].label } : { price: originalItem.price, label: '', tabName: 'General', variantName: '' });

    const tabName = selectedOpt.tabName || 'General';
    const variantName = selectedOpt.variantName || selectedOpt.label || '';
    const rules = getActiveStoreStockRules(false);
    const resolved = resolveOrderItemDetail({
        ...originalItem,
        productId: originalItem.id,
        price: selectedOpt.price,
        tabName,
        variantName,
        label: selectedOpt.label || variantName
    }, rules);

    const cartItem = { ...originalItem };
    cartItem.productId = originalItem.id;
    cartItem.tabName = tabName;
    cartItem.variantName = variantName;
    cartItem.price = selectedOpt.price;
    cartItem.basePlatform = resolved ? resolved.basePlatform : originalItem.platform;
    cartItem.saleType = resolved ? resolved.saleType : normalizeSaleTypeValue(cartItem.type || variantName);
    cartItem.months = resolved ? resolved.months : parseMonthsFromText(tabName, variantName, selectedOpt.label);

    if (selectedOpt.label && selectedOpt.label !== '1 Mes') {
        cartItem.platform = `${originalItem.platform} (${selectedOpt.label})`;
    }

    window.storeCart.push(cartItem);
    document.getElementById('cartBadge').innerText = window.storeCart.length;
    document.getElementById('floatingCartBtn').style.display = 'flex';
    document.getElementById('cartPanelOverlay').classList.add('active');
    document.getElementById('cartPanel').classList.add('active');
    window.renderCartItems();
};

window.openProvidersModal = () => {
    document.getElementById('providersModal').style.display = 'flex';
    // Llenar select del modal de agregar proveedor con los servicios actuales
    const select = document.getElementById('newProvPlatform');
    select.innerHTML = '';
    (currentUserData.customServices || DEFAULT_SERVICES).forEach(s => {
        select.innerHTML += `<option value="${s}">${s}</option>`;
    });
    window.renderProviders();
};

window.saveProvider = async () => {
    const name = document.getElementById('newProvName').value.trim();
    const platform = document.getElementById('newProvPlatform').value;
    const cost = parseFloat(document.getElementById('newProvCost').value) || 0;

    if (!name) return window.showNotification("Escribe el nombre del proveedor.");

    let provs = currentUserData.providers || [];
    provs.push({ id: 'prov_' + Date.now(), name, platform, cost });

    try {
        await updateDoc(doc(db, "users", currentUser.uid), { providers: provs });
        currentUserData.providers = provs;
        document.getElementById('newProvName').value = '';
        document.getElementById('newProvCost').value = '';
        window.renderProviders();
        window.updateProviderDropdown();
        window.showNotification("✅ Proveedor añadido.");
    } catch (e) { window.showNotification("Error: " + e.message); }
};

window.renderProviders = () => {
    const list = document.getElementById('providersListContainer');
    list.innerHTML = '';
    const provs = currentUserData.providers || [];

    provs.forEach((p, idx) => {
        list.innerHTML += `
            <div style="background: var(--mac-surface); border: 1px solid var(--mac-border); padding: 10px 15px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong style="color: var(--mac-text-main); font-size: 14px;">${p.name}</strong>
                    <div style="color: var(--mac-text-secondary); font-size: 12px; margin-top: 2px;">${p.platform} | Costo: ${globalCurrency}${p.cost.toFixed(2)}</div>
                </div>
                <button class="action-btn btn-del" onclick="window.deleteProvider(${idx})"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });
};

window.deleteProvider = async (idx) => {
    let provs = currentUserData.providers || [];
    provs.splice(idx, 1);
    await updateDoc(doc(db, "users", currentUser.uid), { providers: provs });
    currentUserData.providers = provs;
    window.renderProviders();
    window.updateProviderDropdown();
};

window.updateProviderDropdown = () => {
    const checkedBoxes = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value);
    const select = document.getElementById('clientProviderSelect');
    if (!select) return;

    select.innerHTML = '<option value="">Seleccionar Proveedor...</option>';
    const provs = currentUserData.providers || [];

    // Filtrar los que pertenezcan a la plataforma marcada
    const filtered = provs.filter(p => checkedBoxes.includes(p.platform));

    filtered.forEach(p => {
        select.innerHTML += `<option value="${p.id}" data-cost="${p.cost}">${p.name} - ${p.platform} (${globalCurrency}${p.cost.toFixed(2)})</option>`;
    });

    select.innerHTML += `<option value="custom">+ Escribir manual...</option>`;
};

// Escuchar cambios en los checks para disparar actualización del Select
document.querySelectorAll('#checkboxDropdown input').forEach(cb => {
    cb.addEventListener('change', () => {
        // Tu código anterior ya lo hace...
        window.updateProviderDropdown();
    });
});

// Llenar auto-costo al seleccionar
window.onProviderSelected = () => {
    const select = document.getElementById('clientProviderSelect');
    const customInput = document.getElementById('clientProviderName');
    const costInput = document.getElementById('clientCost');

    if (select.value === 'custom') {
        customInput.style.display = 'block';
        customInput.value = '';
    } else if (select.value) {
        customInput.style.display = 'none';
        const provData = currentUserData.providers.find(p => p.id === select.value);
        if (provData) {
            customInput.value = provData.name;
            costInput.value = provData.cost; // Auto-fill del costo
        }
    } else {
        customInput.style.display = 'none';
        customInput.value = '';
    }
};

/* ==========================================================================
   MOTOR DE PRODUCTOS AVANZADOS (PESTAÑAS Y VARIANTES)
   ========================================================================== */

// 1. Dibuja el HTML de una Pestaña (Builder)
window.getTabTemplate = (tabName = '', options = []) => {
    let optsHtml = '';
    if (options.length === 0) options = [{ label: '', price: '' }];

    options.forEach(o => {
        optsHtml += `
            <div class="builder-option-row" style="display: flex; gap: 8px; align-items: center; margin-top: 8px;">
                <input type="text" placeholder="Ej: Perfil" value="${o.label}" class="b-opt-label" style="flex:1; padding: 10px; border-radius: 6px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; outline:none;">
                <input type="number" step="0.1" placeholder="Precio" value="${o.price}" class="b-opt-price" style="width: 80px; padding: 10px; border-radius: 6px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; outline:none;">
                <button type="button" class="action-btn btn-del" style="padding: 8px; border-radius: 6px;" onclick="this.parentElement.remove()"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });

    return `
        <div class="builder-tab-group" style="background: var(--mac-surface); border: 1px solid var(--mac-border); border-radius: 8px; padding: 15px; position: relative;">
            <button type="button" class="action-btn btn-del" style="position: absolute; top: 12px; right: 12px; padding: 4px; border-radius: 6px;" onclick="this.parentElement.remove()"><i class='bx bx-x' style="font-size: 18px;"></i></button>
            <input type="text" placeholder="Nombre Pestaña (Ej: 1 Mes, 6 Meses)" value="${tabName}" class="b-tab-name" style="width: calc(100% - 40px); padding: 10px; border-radius: 6px; border: 1px solid var(--mac-blue); background: rgba(0,122,255,0.05); color: var(--mac-blue); font-weight: bold; font-size: 13px; margin-bottom: 5px; box-sizing: border-box; outline:none;">
            
            <div class="b-options-container">
                ${optsHtml}
            </div>
            <button type="button" class="action-btn" style="background: rgba(52,199,89,0.1); color: var(--mac-green); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: bold; margin-top: 12px; border: 1px dashed var(--mac-green);" onclick="window.addOptionToTab(this)"><i class='bx bx-plus'></i> Añadir Variante</button>
        </div>
    `;
};

// 2. Funciones para agregar al DOM
window.addTabToBuilder = (containerId, tabName = '', options = []) => {
    const container = document.getElementById(containerId);
    const div = document.createElement('div');
    div.innerHTML = window.getTabTemplate(tabName, options);
    container.appendChild(div.firstElementChild);
};

window.addOptionToTab = (btn) => {
    const container = btn.previousElementSibling;
    const div = document.createElement('div');
    div.className = 'builder-option-row';
    div.style.cssText = 'display: flex; gap: 8px; align-items: center; margin-top: 8px;';
    div.innerHTML = `
        <input type="text" placeholder="Ej: Cuenta Completa" class="b-opt-label" style="flex:1; padding: 10px; border-radius: 6px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; outline:none;">
        <input type="number" step="0.1" placeholder="Precio" class="b-opt-price" style="width: 80px; padding: 10px; border-radius: 6px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); font-size: 12px; outline:none;">
        <button type="button" class="action-btn btn-del" style="padding: 8px; border-radius: 6px;" onclick="this.parentElement.remove()"><i class='bx bx-trash'></i></button>
    `;
    container.appendChild(div);
};

// 3. Extraer Data del DOM para guardar en Firebase
window.extractBuilderData = (containerId) => {
    const container = document.getElementById(containerId);
    const tabGroups = container.querySelectorAll('.builder-tab-group');
    let result = [];

    tabGroups.forEach(group => {
        const tabName = group.querySelector('.b-tab-name').value.trim() || 'General';
        let options = [];
        group.querySelectorAll('.builder-option-row').forEach(row => {
            const lbl = row.querySelector('.b-opt-label').value.trim();
            const prc = parseFloat(row.querySelector('.b-opt-price').value);
            if (lbl && !isNaN(prc)) {
                options.push({ label: lbl, price: prc });
            }
        });
        if (options.length > 0) result.push({ name: tabName, options: options });
    });
    return result;
};

// 4. Lógica de Interacción en el Catálogo Público (Tiendita)
window.storeItemsTabsData = {};
window.storeSelectedOptions = {};

window.selectPubTab = (itemId, tabIndex) => {
    // Iluminar la pestaña tocada
    document.querySelectorAll(`.pub-tab-${itemId}`).forEach((t, i) => {
        t.style.background = i === tabIndex ? 'var(--mac-blue)' : 'var(--mac-surface)';
        t.style.color = i === tabIndex ? 'white' : 'var(--mac-text-secondary)';
        t.style.borderColor = i === tabIndex ? 'var(--mac-blue)' : 'var(--mac-border)';
    });

    const data = window.publicStoreDataCache;
    const tabsData = window.storeItemsTabsData[itemId];
    const activeTab = tabsData[tabIndex];

    // Pintar las opciones de la pestaña activa
    let optionsHtml = '';
    activeTab.options.forEach((opt, i) => {
        const isSelected = i === 0;
        const borderColor = isSelected ? 'var(--mac-blue)' : 'var(--mac-border)';
        const bg = isSelected ? 'rgba(0, 122, 255, 0.1)' : 'var(--mac-surface)';
        optionsHtml += `
            <label id="opt_label_${itemId}_${i}" onclick="window.selectPubOption('${itemId}', ${tabIndex}, ${i}, ${opt.price}, '${opt.label.replace(/'/g, "\\'")}')" class="pub-opt-${itemId}" style="display:flex; justify-content:space-between; align-items:center; padding:12px 15px; border-radius:12px; border:1px solid ${borderColor}; background:${bg}; cursor:pointer; transition:all 0.2s;">
                <span style="font-size:14px; font-weight:600; color:var(--mac-text-main);">${opt.label}</span>
                <span style="font-size:15px; font-weight:800; color:var(--mac-text-main);">${window.formatStorePrice(opt.price)}</span>
            </label>
        `;
    });
    document.getElementById(`pub_options_${itemId}`).innerHTML = optionsHtml;

    // Autoseleccionar la primera opción de la pestaña
    window.selectPubOption(itemId, tabIndex, 0, activeTab.options[0].price, activeTab.options[0].label);
};

window.selectPubOption = (itemId, tabIndex, optIndex, price, optLabel) => {
    document.querySelectorAll(`.pub-opt-${itemId}`).forEach((el, i) => {
        el.style.borderColor = i === optIndex ? 'var(--mac-blue)' : 'var(--mac-border)';
        el.style.background = i === optIndex ? 'rgba(0, 122, 255, 0.1)' : 'var(--mac-surface)';
    });

    const data = window.publicStoreDataCache;
    document.getElementById(`priceDisplay_${itemId}`).innerText = window.formatStorePrice(price);

    const tabsData = window.storeItemsTabsData[itemId];
    const tabName = tabsData[tabIndex].name;
    const showTabs = tabsData.length > 1 || (tabsData.length === 1 && tabsData[0].name !== 'General');

    // El nombre a mostrar en el carrito será "Pestaña - Opción" (Ej: "1 Mes - Perfil")
    let finalLabel = showTabs && tabName ? `${tabName} - ${optLabel}` : optLabel;
    window.storeSelectedOptions[itemId] = { price: price, label: finalLabel, tabName: tabName, variantName: optLabel };
};

/* =========================================================
   FUNCIONES REPARADAS DE FINANZAS Y EXPORTACIÓN
========================================================= */

window.switchFinanceTab = (tabId, element) => {
    document.querySelectorAll('.finance-tab').forEach(tab => tab.style.display = 'none');
    document.getElementById(tabId).style.display = 'block';
    document.querySelectorAll('#financeSection .chrome-tab').forEach(btn => btn.classList.remove('active'));
    element.classList.add('active');
};

window.generateCatalogImages = async () => {
    const catalog = currentUserData.storeCatalog || [];
    const availableItems = catalog.filter(i => i.status !== 'agotado');

    if (availableItems.length === 0) {
        return window.showNotification("⚠️ No tienes productos disponibles en el catálogo para exportar.");
    }

    // Modal de espera
    Swal.fire({
        title: '📸 Preparando Estudio Fotográfico',
        html: '<p style="color:var(--mac-text-secondary); font-size:14px;">Estamos agrupando tus productos y generando las imágenes en alta calidad (1080x1920). Esto puede tomar unos segundos.</p>',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); },
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    try {
        const categories = {};
        availableItems.forEach(item => {
            const cat = item.category || 'VARIOS';
            if (!categories[cat]) categories[cat] = [];
            categories[cat].push(item);
        });

        const loadImgToBase64 = async (url) => {
            if (!url) return null;
            return new Promise((resolve) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.src = url + (url.includes('?') ? '&' : '?') + 'cb=' + new Date().getTime();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width; canvas.height = img.height;
                    canvas.getContext('2d').drawImage(img, 0, 0);
                    resolve(canvas.toDataURL('image/png'));
                };
                img.onerror = () => resolve(null);
            });
        };

        const safeLogoBase64 = await loadImgToBase64(currentUserData.logoUrl);
        const safeBannerBase64 = await loadImgToBase64(currentUserData.bannerUrl);

        const template = document.getElementById('statusExportTemplate');
        template.style.left = '0px';

        document.getElementById('statusBrandName').innerText = currentUserData.name || 'Mi Marca';

        const logoEl = document.getElementById('statusLogo');
        if (safeLogoBase64) {
            logoEl.src = safeLogoBase64;
            logoEl.style.display = 'block';
        } else {
            logoEl.style.display = 'none';
        }

        const bannerEl = document.getElementById('statusBannerBg');
        if (safeBannerBase64) {
            bannerEl.style.backgroundImage = `url(${safeBannerBase64})`;
        } else {
            bannerEl.style.backgroundImage = 'none';
        }

        const pmContainer = document.getElementById('statusPaymentMethods');
        pmContainer.innerHTML = '';
        const methods = currentUserData.paymentMethods || [];
        if (methods.length > 0) {
            methods.forEach(m => {
                pmContainer.innerHTML += `<span style="background: rgba(255,255,255,0.1); border: 2px solid rgba(255,255,255,0.2); padding: 10px 20px; border-radius: 15px; font-size: 20px; font-weight: bold;">🏦 ${m.bank}</span>`;
            });
        } else {
            pmContainer.innerHTML = `<span style="background: rgba(255,255,255,0.1); border: 2px solid rgba(255,255,255,0.2); padding: 10px 20px; border-radius: 15px; font-size: 20px; font-weight: bold;">💳 Pregunta por nuestros medios de pago</span>`;
        }

        let generatedImagesUrls = [];
        const itemsPerPage = 4;

        for (const cat in categories) {
            const items = categories[cat];
            const totalPages = Math.ceil(items.length / itemsPerPage);

            for (let page = 0; page < totalPages; page++) {
                document.getElementById('statusCategoryTitle').innerText = cat.toUpperCase() + (totalPages > 1 ? ` (${page + 1}/${totalPages})` : '');

                const container = document.getElementById('statusItemsContainer');
                container.innerHTML = '';

                const pageItems = items.slice(page * itemsPerPage, (page + 1) * itemsPerPage);

                for (const item of pageItems) {
                    const itemImgB64 = await loadImgToBase64(item.imgUrl);
                    const finalImg = itemImgB64 ? `<img src="${itemImgB64}" style="width: 140px; height: 140px; border-radius: 30px; object-fit: cover; border: 2px solid rgba(255,255,255,0.2); box-shadow: 0 10px 20px rgba(0,0,0,0.5); flex-shrink: 0;">` : `<div style="width: 140px; height: 140px; border-radius: 30px; background: rgba(255,255,255,0.05); border: 2px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: center; flex-shrink: 0;"><i class='bx bx-play-circle' style="font-size: 50px; color: rgba(255,255,255,0.3);"></i></div>`;

                    let optsHtml = '';
                    const opts = item.pricingOptions && item.pricingOptions.length > 0 ? item.pricingOptions : [{ label: 'Mensual', price: item.price }];

                    opts.forEach(opt => {
                        optsHtml += `<div style="display: flex; justify-content: space-between; align-items: center; margin-top: 12px; border-bottom: 1px dashed rgba(255,255,255,0.15); padding-bottom: 8px;">
                            <span style="font-size: 24px; color: rgba(255,255,255,0.7);">${opt.label}</span>
                            <span style="font-size: 28px; font-weight: 900; color: #30d158;">${globalCurrency}${opt.price.toFixed(2)}</span>
                        </div>`;
                    });

                    container.innerHTML += `
                        <div style="background: rgba(255,255,255,0.03); backdrop-filter: blur(20px); border: 1px solid rgba(255,255,255,0.1); border-radius: 35px; padding: 30px; display: flex; gap: 30px; align-items: center; box-shadow: 0 15px 35px rgba(0,0,0,0.2);">
                            ${finalImg}
                            <div style="flex: 1;">
                                <h3 style="margin: 0 0 15px 0; font-size: 38px; color: #ffffff; font-weight: 900; letter-spacing: 1px;">${item.platform}</h3>
                                ${optsHtml}
                            </div>
                        </div>
                    `;
                }

                await new Promise(r => setTimeout(r, 300));

                const canvas = await html2canvas(template, {
                    backgroundColor: '#0a0a0c', scale: 1.5, useCORS: true
                });

                generatedImagesUrls.push({
                    url: canvas.toDataURL('image/jpeg', 0.9),
                    name: `Estado_${cat}_${page + 1}.jpg`
                });
            }
        }

        template.style.left = '-9999px';

        if (generatedImagesUrls.length === 1) {
            const link = document.createElement('a');
            link.download = generatedImagesUrls[0].name;
            link.href = generatedImagesUrls[0].url;
            link.click();
            Swal.fire({ icon: 'success', title: '¡Listo!', text: 'La imagen de tu estado se ha descargado.', background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff', color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000' });
        } else {
            let imagesHtml = '<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; max-height: 400px; overflow-y: auto;">';
            generatedImagesUrls.forEach((img, idx) => {
                imagesHtml += `
                    <div style="background: rgba(0,0,0,0.05); padding: 10px; border-radius: 12px; text-align: center;">
                        <img src="${img.url}" style="width: 100%; border-radius: 8px; margin-bottom: 8px;">
                        <a href="${img.url}" download="${img.name}" style="background: var(--mac-blue); color: white; padding: 6px 12px; border-radius: 6px; font-size: 12px; text-decoration: none; font-weight: bold; display: inline-block;">Descargar</a>
                    </div>
                `;
            });
            imagesHtml += '</div>';

            Swal.fire({
                title: '📸 ¡Tus Estados están listos!',
                html: imagesHtml,
                width: 600,
                confirmButtonText: 'Cerrar',
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            });
        }

    } catch (error) {
        console.error("Error completo:", error);
        Swal.fire({ icon: 'error', title: 'Oops...', text: 'Ocurrió un error al generar las imágenes. Revisa tu conexión a internet.' });
    }
};

/* ==========================================================================
   NUEVAS FUNCIONES: AUTOCOMPLETADO INTELIGENTE (DATALIST)
   ========================================================================== */

// --- 1. Lógica de Clientes Frecuentes (Híbrido) ---
window.isClientSelectMode = false;

window.toggleClientInputMode = () => {
    window.isClientSelectMode = !window.isClientSelectMode;
    const input = document.getElementById('clientName');
    const text = document.getElementById('clientModeText');

    if (window.isClientSelectMode) {
        window.updateFrequentClientsList(); // ¡Forzamos que lea la tabla en este instante!

        input.setAttribute('list', 'clientsDatalist');
        input.placeholder = "🔍 Escribe para buscar cliente...";
        input.value = '';
        input.oninput = (e) => window.onFrequentClientSelected(e.target.value);

        if (text) {
            text.innerHTML = "Nuevo Cliente";
            text.previousElementSibling.className = 'bx bx-user-plus';
        }
    } else {
        input.removeAttribute('list');
        input.placeholder = "Escribe el nombre...";
        input.value = '';
        input.oninput = null;
        document.getElementById('phone').value = '';

        if (text) {
            text.innerHTML = "Clientes Frecuentes";
            text.previousElementSibling.className = 'bx bx-search';
        }
    }
};

window.updateFrequentClientsList = () => {
    const datalist = document.getElementById('clientsDatalist');
    if (!datalist) return;
    datalist.innerHTML = '';

    const uniqueClients = {};
    clients.forEach(c => {
        if (c.phone && c.name) {
            // EXTRAEMOS SOLO NÚMEROS (Quitamos el "+" temporalmente para limpiar)
            const cleanPhone = c.phone.replace(/[^\d]/g, '');
            if (!uniqueClients[cleanPhone]) {
                uniqueClients[cleanPhone] = c.name;
            }
        }
    });

    Object.keys(uniqueClients).sort((a, b) => uniqueClients[a].localeCompare(uniqueClients[b])).forEach(phone => {
        const name = uniqueClients[phone];
        datalist.innerHTML += `<option value="${name} - +${phone}"></option>`;
    });
};

window.onFrequentClientSelected = (val) => {
    if (!val) return;

    const parts = val.split(' - +');
    if (parts.length === 2) {
        const name = parts[0].trim();
        const phone = '+' + parts[1].trim();

        document.getElementById('clientName').value = name;

        const phoneInput = document.getElementById('phone');
        phoneInput.value = phone;

        phoneInput.style.backgroundColor = "rgba(52, 199, 89, 0.1)";
        phoneInput.style.borderColor = "var(--mac-green)";
        setTimeout(() => {
            phoneInput.style.backgroundColor = "var(--mac-surface)";
            phoneInput.style.borderColor = "var(--mac-border)";
        }, 800);
    }
};

// --- 2. Lógica de Proveedores Inteligente ---
window.updateProviderDropdown = () => {
    const checkedBoxes = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value);
    const datalist = document.getElementById('providersDatalist');
    if (!datalist) return;

    datalist.innerHTML = '';
    const provs = currentUserData.providers || [];

    // Filtramos solo los proveedores de la plataforma que marcaste arriba
    const filtered = provs.filter(p => checkedBoxes.includes(p.platform));

    filtered.forEach(p => {
        // Guardamos el costo oculto en un data-attribute para extraerlo luego
        datalist.innerHTML += `<option value="${p.name}" data-cost="${p.cost}">${p.platform} - ${globalCurrency}${p.cost.toFixed(2)}</option>`;
    });
};

window.onProviderSelected = (val) => {
    const datalist = document.getElementById('providersDatalist');
    const costInput = document.getElementById('clientCost');
    if (!val) return;

    // Buscamos si lo que el usuario escribió coincide EXACTAMENTE con algo de la base de datos
    const option = Array.from(datalist.options).find(opt => opt.value === val);

    if (option) {
        // ¡Lo encontró! Es un proveedor guardado. Extraemos su costo y lo pegamos.
        const cost = option.getAttribute('data-cost');
        if (cost) costInput.value = cost;

        // Efecto visual verde brillante
        costInput.style.backgroundColor = "rgba(52, 199, 89, 0.1)";
        costInput.style.borderColor = "var(--mac-green)";
        setTimeout(() => {
            costInput.style.backgroundColor = "var(--mac-surface)";
            costInput.style.borderColor = "var(--mac-border)";
        }, 800);
    }
    // Si no coincide con nada, significa que estás escribiendo un nombre nuevo manualmente,
    // así que el sistema simplemente te deja escribir sin interferir.
};

// --- 3. Lógica del Carrito (El Cerebro Matemático) ---

window.applyCoupon = () => {
    const code = document.getElementById('cartCouponInput').value.trim().toUpperCase();
    const feedback = document.getElementById('couponFeedbackMessage');

    if (!code) {
        if (feedback) feedback.style.display = 'none';
        return;
    }

    const storeCoupons = window.publicStoreDataCache.storeCoupons || [];
    const validCoupon = storeCoupons.find(c => c.code === code);

    if (validCoupon) {
        // VALIDACIÓN DE CUPÓN ESPECÍFICO
        if (validCoupon.target && validCoupon.target !== 'global') {
            const hasTargetItem = window.storeCart.some(item => item.platform.startsWith(validCoupon.target));
            if (!hasTargetItem) {
                activeCoupon = null;
                if (feedback) {
                    feedback.innerHTML = `❌ El cupón aplica solo para: ${validCoupon.target}`;
                    feedback.style.color = "var(--mac-orange)";
                    feedback.style.display = "block";
                }
                window.renderCartItems();
                return;
            }
        }

        activeCoupon = validCoupon;
        if (feedback) {
            feedback.innerHTML = "✅ ¡Cupón aplicado!";
            feedback.style.color = "var(--mac-green)";
            feedback.style.display = "block";
        }
        window.renderCartItems();
    } else {
        activeCoupon = null;
        if (feedback) {
            feedback.innerHTML = "❌ Cupón inválido o expirado";
            feedback.style.color = "var(--mac-red)";
            feedback.style.display = "block";
        }
        window.renderCartItems();
    }
};

window.renderCartItems = () => {
    const container = document.getElementById('cartItemsContainer');
    const totalEl = document.getElementById('cartTotalPrice');
    const data = window.publicStoreDataCache;

    container.innerHTML = '';

    if (window.storeCart.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--mac-text-secondary); margin-top: 50px;"><i class="bx bx-shopping-bag" style="font-size: 64px; opacity: 0.3; margin-bottom: 15px;"></i><p style="font-weight: bold; font-size: 16px;">Tu carrito está vacío</p></div>';
        totalEl.innerText = `${data.currency || 'S/'}0.00`;
        document.getElementById('floatingCartBtn').style.display = 'none';
        document.getElementById('cartComboDiscountRow').style.display = 'none';
        document.getElementById('cartCouponRow').style.display = 'none';
        return;
    }

    let subtotal = 0;
    window.storeCart.forEach((item, index) => {
        subtotal += item.price;
        const imgHTML = item.imgUrl ? `<img src="${item.imgUrl}">` : `<div style="width:65px; height:65px; border-radius:12px; background:var(--mac-gray); display:flex; align-items:center; justify-content:center; border: 1px solid var(--mac-border);"><i class="bx bx-play-circle" style="color:var(--mac-text-secondary); font-size:24px;"></i></div>`;
        container.innerHTML += `
            <div class="cart-item">
                ${imgHTML}
                <div class="cart-item-info">
                    <div class="cart-item-title">${item.platform}</div>
                    <div class="cart-item-price">${window.formatStorePrice(item.price)}</div>
                </div>
                <button class="cart-item-remove" onclick="window.removeFromCart(${index})" title="Quitar"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });

    let qty = window.storeCart.length;
    let comboDiscountPercent = 0;
    const dynamicDisc = data.storeDiscounts || { qty2: 0, qty3: 0, qty4: 0 };

    if (qty >= 4 && dynamicDisc.qty4) comboDiscountPercent = dynamicDisc.qty4;
    else if (qty === 3 && dynamicDisc.qty3) comboDiscountPercent = dynamicDisc.qty3;
    else if (qty === 2 && dynamicDisc.qty2) comboDiscountPercent = dynamicDisc.qty2;

    let comboDiscountAmount = subtotal * (comboDiscountPercent / 100);
    let afterComboPrice = subtotal - comboDiscountAmount;

    // CÁLCULO INTELIGENTE DE CUPÓN
    let couponDiscountAmount = 0;
    if (activeCoupon) {
        if (activeCoupon.target && activeCoupon.target !== 'global') {
            // Buscamos los productos en el carrito que coinciden con la promoción
            let targetItemsTotal = 0;
            window.storeCart.forEach(item => {
                if (item.platform.startsWith(activeCoupon.target)) {
                    targetItemsTotal += item.price;
                }
            });
            // El descuento aplica SOLO a la suma de los productos afectados
            couponDiscountAmount = targetItemsTotal * (activeCoupon.percent / 100);
        } else {
            // El descuento es global, aplica a todo el carrito
            couponDiscountAmount = afterComboPrice * (activeCoupon.percent / 100);
        }
    }

    let finalTotal = afterComboPrice - couponDiscountAmount;

    // ACTUALIZACIÓN DE LA UI DEL CARRITO
    document.getElementById('cartSubtotalPrice').innerText = window.formatStorePrice(subtotal);

    if (comboDiscountAmount > 0) {
        document.getElementById('cartComboDiscountRow').style.display = 'flex';
        document.getElementById('cartComboDiscountLabel').innerText = `Combo Armado (-${comboDiscountPercent}%):`;
        document.getElementById('cartComboDiscountAmount').innerText = `- ${window.formatStorePrice(comboDiscountAmount)}`;
    } else {
        document.getElementById('cartComboDiscountRow').style.display = 'none';
    }

    if (couponDiscountAmount > 0) {
        document.getElementById('cartCouponRow').style.display = 'flex';
        document.getElementById('cartCouponAmount').innerText = `- ${window.formatStorePrice(couponDiscountAmount)} (-${activeCoupon.percent}%)`;
    } else {
        document.getElementById('cartCouponRow').style.display = 'none';
    }

    document.getElementById('cartTotalPrice').innerText = window.formatStorePrice(finalTotal);
    window.currentCartFinalTotal = finalTotal;
};

/* ==========================================================================
   SISTEMA AVANZADO DE PROVEEDORES MULTI-PLATAFORMA
   ========================================================================== */

// 1. Generar múltiples cajas según las plataformas seleccionadas
window.updateProviderDropdown = () => {
    const checkedBoxes = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value);
    const container = document.getElementById('dynamicProvidersList');
    if (!container) return;

    // Si no hay nada marcado, mostramos el cuadro bloqueado
    if (checkedBoxes.length === 0) {
        container.innerHTML = '<input type="text" placeholder="Selecciona plataforma..." disabled style="width: 100%; padding: 13px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-secondary); font-size: 14px; box-sizing: border-box; outline: none; height: 46px;">';
        return;
    }

    // Guardamos lo que ya habías escrito para que no se borre si marcas otra casilla
    const existingInputs = {};
    document.querySelectorAll('.dyn-prov-input').forEach(inp => {
        existingInputs[inp.dataset.platform] = inp.value;
    });

    container.innerHTML = '';
    const provs = currentUserData.providers || [];

    // Creamos un buscador (Datalist) por CADA plataforma marcada
    checkedBoxes.forEach(plat => {
        const platProvs = provs.filter(p => p.platform === plat);
        let optionsHtml = '';
        platProvs.forEach(p => {
            optionsHtml += `<option value="${p.name}" data-cost="${p.cost}">${p.platform} - ${globalCurrency}${p.cost.toFixed(2)}</option>`;
        });

        const prevValue = existingInputs[plat] || '';
        const safePlatId = plat.replace(/[^a-zA-Z0-9]/g, ''); // Para que el ID no tenga símbolos raros

        container.innerHTML += `
            <div style="position:relative; width: 100%;">
                <input type="text" class="dyn-prov-input" data-platform="${plat}" list="provList_${safePlatId}" placeholder="Prov. de ${plat}..." value="${prevValue}" autocomplete="off" data-lpignore="true" oninput="window.onDynamicProviderSelected(this)" style="width: 100%; padding: 13px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-surface); color: var(--mac-text-main); font-size: 14px; box-sizing: border-box; outline: none; height: 46px;">
                <datalist id="provList_${safePlatId}">
                    ${optionsHtml}
                </datalist>
            </div>
        `;
    });
};

// 2. Extraer el costo cuando seleccionas uno de la lista
window.onDynamicProviderSelected = (inputEl) => {
    const val = inputEl.value;
    const listId = inputEl.getAttribute('list');
    const datalist = document.getElementById(listId);

    let foundCost = 0;
    if (datalist) {
        // Busca si lo que escribiste coincide exactamente con una opción
        const option = Array.from(datalist.options).find(opt => opt.value === val);
        if (option) foundCost = parseFloat(option.getAttribute('data-cost')) || 0;
    }

    inputEl.dataset.cost = foundCost;
    window.sumTotalCost();
};

// 3. Sumar el costo de TODOS los proveedores al campo principal
window.sumTotalCost = () => {
    let total = 0;
    let anyAutoFilled = false;

    document.querySelectorAll('.dyn-prov-input').forEach(inp => {
        const cost = parseFloat(inp.dataset.cost) || 0;
        total += cost;
        if (cost > 0) anyAutoFilled = true;
    });

    if (anyAutoFilled || total > 0) {
        const costInput = document.getElementById('clientCost');
        costInput.value = total;
        // Brillo verde de éxito
        costInput.style.backgroundColor = "rgba(52, 199, 89, 0.1)";
        costInput.style.borderColor = "var(--mac-green)";
        setTimeout(() => {
            costInput.style.backgroundColor = "var(--mac-surface)";
            costInput.style.borderColor = "var(--mac-border)";
        }, 800);
    }
};

// 4. Asegurarnos de que el menú de plataformas active esta función
const originalPopulate = window.populateAllServiceSelects;
window.populateAllServiceSelects = () => {
    const services = currentUserData.customServices || ["Netflix", "Disney+", "Spotify Premium", "HBO Max", "Paramount", "Amazon Prime", "YouTube Premium", "Crunchyroll", "IPTV", "Flujo TV", "Apple TV", "Gemini Pro", "ChatGPT", "Canva Pro", "CapCut Pro", "Directv GO", "Movistar"];

    const chkDropdown = document.getElementById('checkboxDropdown');
    if (chkDropdown) {
        chkDropdown.innerHTML = '';
        services.forEach(s => {
            const label = document.createElement('label');
            label.innerHTML = `<input type="checkbox" value="${s}"> ${s}`;
            chkDropdown.appendChild(label);
        });

        // LA MAGIA: Cada vez que tocas un check, reconstruimos los proveedores
        document.querySelectorAll('#checkboxDropdown input').forEach(cb => {
            cb.addEventListener('change', () => {
                const checked = Array.from(document.querySelectorAll('#checkboxDropdown input:checked')).map(c => c.value);
                const el = document.getElementById('selectText');
                if (checked.length) { el.textContent = checked.join(', '); el.classList.add('has-selection'); }
                else { el.textContent = 'Plataforma(s)...'; el.classList.remove('has-selection'); }

                window.updateProviderDropdown(); // 👈 Llama a nuestro nuevo sistema
            });
        });
    }

    const selectIds = [{ id: 'invPlatform', defaultOpt: 'Plataforma...' }, { id: 'matPlatform', defaultOpt: null }, { id: 'rulePlatformSelect', defaultOpt: null }, { id: 'refPlatformSelect', defaultOpt: 'Selecciona Plataforma...' }, { id: 'campaignPlatformFilter', defaultOpt: 'Cualquier Plataforma' }];
    selectIds.forEach(item => {
        const select = document.getElementById(item.id);
        if (select) {
            select.innerHTML = item.defaultOpt ? `<option value="">${item.defaultOpt}</option>` : '';
            services.forEach(s => { select.innerHTML += `<option value="${s}">${s}</option>`; });
        }
    });
};

// 5. Reescribir StartEdit para que llene múltiples proveedores al editar un cliente (async + Firestore fallback)
window.startEdit = async (id) => {
    editingClientId = id;
    let c = clients.find(x => x.id === id);
    if (!c) {
        try {
            const docSnap = await getDoc(doc(db, "clients", id));
            if (docSnap.exists()) {
                c = { id: docSnap.id, ...docSnap.data() };
                if (!clients.some(x => x.id === c.id)) clients.unshift(c);
            }
        } catch (err) {
            console.error("Error buscando cliente en Firestore:", err);
        }
    }
    if (!c) return window.showNotification("Cliente no encontrado.");

    window.currentClientNote = c.notes || '';
    document.getElementById('clientName').value = c.name || '';
    document.getElementById('phone').value = c.phone || '';
    document.getElementById('expirationDate').value = c.date || '';
    document.getElementById('clientCost').value = c.cost !== undefined && c.cost !== null ? c.cost : '';
    document.getElementById('clientPrice').value = c.price !== undefined && c.price !== null ? c.price : '';

    const clientPlats = Array.from(new Set([
        ...(c.platform || '').split(',').map(p => p.trim()).filter(Boolean),
        ...Object.keys(c.multiAccounts || {}).map(p => p.trim()).filter(Boolean)
    ]));

    if (c.multiAccounts && Object.keys(c.multiAccounts).length > 0) {
        multiAccData = JSON.parse(JSON.stringify(c.multiAccounts));
    } else {
        multiAccData = {};
        clientPlats.forEach(p => {
            multiAccData[p] = {
                email: c.accountEmail || '',
                password: c.accountPassword || '',
                profile: c.accountProfile || '',
                pin: c.accountPin || '',
                saleType: c.accountSaleType || 'Perfil',
                units: c.accountUnits || 1,
                months: c.accountMonths || 1,
                deviceName: c.accountDeviceName || '',
                deviceType: c.accountDeviceType || ''
            };
        });
    }

    if (typeof variablesEnlaceMatriz !== 'undefined') {
        variablesEnlaceMatriz.masterId = c.linkedMasterId || null;
        variablesEnlaceMatriz.profileNum = c.accountProfile || null;
        variablesEnlaceMatriz.originalEmail = c.accountEmail || '';
        variablesEnlaceMatriz.originalPass = c.accountPassword || '';
    }

    const totalUnits = Object.values(multiAccData).reduce((sum, acc) => sum + (parseInt(acc.units) || 1), 0);
    const btn = document.getElementById('btnAccountData');
    if (btn) {
        btn.innerText = `✅ Datos de Cuenta (${totalUnits} ud)`;
        btn.style.backgroundColor = "var(--mac-green)";
        btn.style.color = "white";
    }

    const dropdownEl = document.getElementById('checkboxDropdown');
    if (dropdownEl) {
        const existingValues = new Set(Array.from(dropdownEl.querySelectorAll('input')).map(cb => cb.value));
        clientPlats.forEach(plat => {
            if (!existingValues.has(plat)) {
                const lbl = document.createElement('label');
                lbl.innerHTML = `<input type="checkbox" value="${plat}"> ${plat}`;
                const inputNew = lbl.querySelector('input');
                inputNew.addEventListener('change', () => {
                    const checkedNow = Array.from(dropdownEl.querySelectorAll('input:checked')).map(cb => cb.value);
                    const selTxt = document.getElementById('selectText');
                    if (selTxt) {
                        if (checkedNow.length) { selTxt.textContent = checkedNow.join(', '); selTxt.classList.add('has-selection'); }
                        else { selTxt.textContent = 'Plataforma(s)...'; selTxt.classList.remove('has-selection'); }
                    }
                    if (typeof window.updateProviderDropdown === 'function') window.updateProviderDropdown();
                });
                dropdownEl.appendChild(lbl);
                existingValues.add(plat);
            }
        });
    }

    const cbs = document.querySelectorAll('#checkboxDropdown input');
    cbs.forEach(cb => cb.checked = clientPlats.includes(cb.value));
    document.getElementById('selectText').textContent = clientPlats.join(', ') || 'Plataforma(s)...';
    document.getElementById('selectText').classList.toggle('has-selection', clientPlats.length > 0);
    document.getElementById('actionButtonsContainer').innerHTML = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;"><button type="button" class="btn-primary" onclick="window.saveClientData()">Guardar</button><button type="button" class="btn-secondary" onclick="window.cancelEdit()">Cancelar</button></div>`;

    // --- Llenar los proveedores en las cajitas generadas ---
    window.updateProviderDropdown();
    setTimeout(() => {
        if (c.multiAccounts) {
            Object.keys(c.multiAccounts).forEach(plat => {
                const inp = document.querySelector(`.dyn-prov-input[data-platform="${plat}"]`);
                if (inp && c.multiAccounts[plat].provider) inp.value = c.multiAccounts[plat].provider;
            });
        } else {
            // Soporte para clientes viejos
            const provs = c.providerName ? c.providerName.split(' | ') : [];
            if (provs.length === 1 && !provs[0].includes(':')) {
                const inp = document.querySelector('.dyn-prov-input');
                if (inp) inp.value = provs[0];
            } else {
                provs.forEach(p => {
                    const parts = p.split(': ');
                    if (parts.length === 2) {
                        const inp = document.querySelector(`.dyn-prov-input[data-platform="${parts[0]}"]`);
                        if (inp) inp.value = parts[1];
                    }
                });
            }
        }
    }, 50);

    window.openClientFormMobile?.(true);
    document.getElementById('clientForm')?.scrollIntoView({ behavior: 'smooth' });
};

// 6. Reescribir GuardarCliente para que lea todos los proveedores
const originalSaveClientData = window.saveClientData;
window.saveClientData = async () => {
    // Recopilamos todos los proveedores antes de llamar a la lógica de guardado
    let provNamesArray = [];
    document.querySelectorAll('.dyn-prov-input').forEach(inp => {
        const val = inp.value.trim();
        if (val) {
            provNamesArray.push(`${inp.dataset.platform}: ${val}`);
            if (multiAccData[inp.dataset.platform]) {
                multiAccData[inp.dataset.platform].provider = val;
            }
        }
    });

    // Inyectamos el string consolidado (Ej: "Netflix: Carlos | Disney+: Maria") en un campo oculto 
    // para que la función original lo recoja de forma invisible
    let hiddenProvider = document.getElementById('clientProviderName');
    if (!hiddenProvider) {
        hiddenProvider = document.createElement('input');
        hiddenProvider.type = 'hidden';
        hiddenProvider.id = 'clientProviderName';
        document.body.appendChild(hiddenProvider);
    }
    hiddenProvider.value = provNamesArray.join(' | ');

    // Llamamos a tu guardado normal
    await originalSaveClientData();
};

// 7. Resetear al cancelar
const originalCancelEdit = window.cancelEdit;
window.cancelEdit = () => {
    originalCancelEdit();
    window.updateProviderDropdown();
};

window.saveGateways = async () => {
    const mpTokenRaw = document.getElementById('mpAccessTokenInput') ? document.getElementById('mpAccessTokenInput').value.trim() : '';
    const binApiKeyRaw = document.getElementById('binanceApiKeyInput') ? document.getElementById('binanceApiKeyInput').value.trim() : '';
    const binSecretRaw = document.getElementById('binanceSecretKeyInput') ? document.getElementById('binanceSecretKeyInput').value.trim() : '';

    const mpToken = mpTokenRaw.includes('***') ? (currentUserData.gateways?.mercadoPago?.accessToken || currentUserData.mpAccessToken || '') : mpTokenRaw;
    const binApiKey = binApiKeyRaw.includes('***') ? (currentUserData.gateways?.binance?.apiKey || currentUserData.binanceApiKey || '') : binApiKeyRaw;
    const binSecret = binSecretRaw.includes('***') ? (currentUserData.gateways?.binance?.secretKey || currentUserData.binanceSecretKey || '') : binSecretRaw;

    try {
        const gateways = {
            mercadoPago: { accessToken: mpToken, active: !!mpToken },
            binance: { apiKey: binApiKey, secretKey: binSecret, active: !!binApiKey }
        };

        const updateData = {
            gateways: gateways,
            mpAccessToken: mpToken || null,
            binanceApiKey: binApiKey || null,
            binanceSecretKey: binSecret || null
        };

        // ADVERTENCIA DE SEGURIDAD: En producción, estos datos deben ir en una subcolección protegida
        await updateDoc(doc(db, "users", currentUser.uid), updateData);
        currentUserData.gateways = gateways;
        currentUserData.mpAccessToken = mpToken || null;
        currentUserData.binanceApiKey = binApiKey || null;
        currentUserData.binanceSecretKey = binSecret || null;

        window.showNotification("✅ Credenciales de pago guardadas");
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};

/* =========================================================
   MOTOR DE VINCULACIÓN INTELIGENTE (STOCK MAPPING)
========================================================= */
window.checkAndLinkStockRules = async (stockItemsArray) => {
    if (!currentUserData.storeStockRules) currentUserData.storeStockRules = {};
    const rules = currentUserData.storeStockRules;
    const catalog = currentUserData.storeCatalog || [];

    // Extraer configuraciones únicas del array entrante
    const uniqueConfigs = [];
    stockItemsArray.forEach(item => {
        const key = `${item.platform}_${item.type}_${item.months}`;
        if (!uniqueConfigs.find(c => c.key === key)) {
            uniqueConfigs.push({ key, platform: item.platform, type: item.type, months: item.months });
        }
    });

    for (const config of uniqueConfigs) {
        if (!rules[config.key]) {
            // Pausar ejecución y resolver el modal
            const ruleObj = await window.promptStockLinkModal(config, catalog);
            if (!ruleObj) return false; // Usuario canceló o cerró forzosamente
            if (ruleObj === 'skip' || ruleObj === true) continue; // El usuario saltó la configuración actual

            // Guardar regla en Firebase y memoria
            rules[config.key] = ruleObj;
            await updateDoc(doc(db, "users", currentUser.uid), { storeStockRules: rules });
        }
    }
    return true;
};

// Promesa que controla el Modal UI
window.promptStockLinkModal = (config, catalog) => {
    return new Promise((resolve) => {
        window.stockLinkResolve = resolve;
        const modal = document.getElementById('stockLinkModal');
        const msg = document.getElementById('stockLinkMessage');
        const prodSelect = document.getElementById('linkProductSelect');
        const tabSelect = document.getElementById('linkTabSelect');
        const varSelect = document.getElementById('linkVariantSelect');
        let btnSave = document.getElementById('btnSaveStockLink');

        if (!modal || !msg || !prodSelect || !tabSelect || !varSelect || !btnSave) {
            console.error("Missing stockLinkModal elements in DOM.");
            return resolve(null);
        }

        msg.innerHTML = `Detectamos una nueva configuración: <b>${config.platform} - ${config.type} - ${config.months || 1} Mes(es)</b>.<br>¿A qué producto de tu tienda corresponde?`;

        // Llenar Productos
        prodSelect.innerHTML = '<option value="">Selecciona un Producto...</option>';
        catalog.forEach(p => {
            if (p.status !== 'agotado') prodSelect.innerHTML += `<option value="${p.id}">${p.platform}</option>`;
        });

        tabSelect.innerHTML = '<option value="">Selecciona una Pestaña...</option>';
        varSelect.innerHTML = '<option value="">Selecciona una Variante...</option>';
        tabSelect.disabled = true;
        varSelect.disabled = true;

        // Limpiar eventos previos
        btnSave.replaceWith(btnSave.cloneNode(true));
        const newBtnSave = document.getElementById('btnSaveStockLink');

        // Eventos UI dinámicos
        window.onLinkProductChange = () => {
            const selectedProd = catalog.find(p => p.id === prodSelect.value);
            tabSelect.innerHTML = '<option value="">Selecciona una Pestaña...</option>';
            varSelect.innerHTML = '<option value="">Selecciona una Variante...</option>';
            varSelect.disabled = true;
            if (selectedProd && selectedProd.storeTabs) {
                selectedProd.storeTabs.forEach((tab, index) => {
                    tabSelect.innerHTML += `<option value="${index}">${tab.name}</option>`;
                });
                tabSelect.disabled = false;
            } else {
                tabSelect.disabled = true;
            }
        };

        window.onLinkTabChange = () => {
            const selectedProd = catalog.find(p => p.id === prodSelect.value);
            const tabIndex = tabSelect.value;
            varSelect.innerHTML = '<option value="">Selecciona una Variante...</option>';
            if (selectedProd && tabIndex !== '') {
                const options = selectedProd.storeTabs[tabIndex].options || [];
                options.forEach((opt, index) => {
                    varSelect.innerHTML += `<option value="${index}">${opt.label} - ${window.publicStoreDataCache?.currency || 'S/'}${opt.price}</option>`;
                });
                varSelect.disabled = false;
            } else {
                varSelect.disabled = true;
            }
        };

        // Resolución del Modal
        newBtnSave.onclick = () => {
            if (!prodSelect.value || tabSelect.value === '' || varSelect.value === '') {
                return window.showNotification("⚠️ Debes seleccionar Producto, Pestaña y Variante.");
            }
            const selectedProd = catalog.find(p => p.id === prodSelect.value);
            const tabName = selectedProd.storeTabs[tabSelect.value].name;
            const variantName = selectedProd.storeTabs[tabSelect.value].options[varSelect.value].label;

            modal.style.display = 'none';
            resolve({
                productId: selectedProd.id,
                tabName: tabName,
                variantName: variantName
            });
        };

        modal.style.display = 'flex';
    });
};

window.skipStockLink = () => {
    const modal = document.getElementById('stockLinkModal');
    if (modal) modal.style.display = 'none';

    // Libera la promesa para que el inventario se guarde sin reglas
    if (typeof window.stockLinkResolve === 'function') {
        window.stockLinkResolve(true);
    }
};

// Herramienta de Migración Manual
window.syncOldStockRules = async () => {
    const stock = currentUserData.inventory || [];
    if (stock.length === 0) return window.showNotification("Tu inventario está vacío.");

    window.showNotification("🔄 Analizando configuraciones huérfanas...");
    const success = await window.checkAndLinkStockRules(stock);
    if (success) window.showNotification("✅ Todo tu stock está correctamente vinculado a la tienda.");
};

window.promptStoreReference = (plataformaPrevia = "") => {
    Swal.fire({
        title: '¡Venta Exitosa!',
        text: '¿Tu cliente te confirmó la entrega? Sube la captura de pantalla para que sirva de referencia en tu Tiendita Web.',
        icon: 'success',
        showCancelButton: true,
        confirmButtonColor: '#34C759',
        cancelButtonColor: '#555',
        confirmButtonText: '📸 Subir Referencia',
        cancelButtonText: 'Lo haré después'
    }).then((result) => {
        if (result.isConfirmed) {
            window.closeModals(true);
            window.openStoreModal();
            window.switchDashboardSection('storeModal');
            setTimeout(() => {
                const tabBtn = document.querySelector('.chrome-tab[onclick*="tabGaleriaRef"]');
                if (tabBtn) tabBtn.click();

                // Cargar plataformas disponibles
                const selectPlat = document.getElementById('refPlatformSelect');
                if (selectPlat) {
                    selectPlat.innerHTML = '<option value="">Selecciona Plataforma...</option>';
                    const uniquePlats = [...new Set(clients.map(c => c.platform.split(',')[0].trim()).filter(Boolean))];
                    uniquePlats.forEach(p => {
                        selectPlat.innerHTML += `<option value="${p}">${p}</option>`;
                    });

                    if (plataformaPrevia) {
                        for (let i = 0; i < selectPlat.options.length; i++) {
                            if (selectPlat.options[i].text.toLowerCase().includes(plataformaPrevia.toLowerCase())) {
                                selectPlat.selectedIndex = i;
                                break;
                            }
                        }
                    }
                }
            }, 500);
        }
    });
};

window.uploadStoreReference = async () => {
    const platform = document.getElementById('refPlatformSelect').value;
    const desc = document.getElementById('refDescInput').value.trim();
    const fileInput = document.getElementById('refImageInput');

    if (!platform || !fileInput.files.length) {
        return window.showNotification("⚠️ Selecciona una plataforma y una imagen.");
    }

    const file = fileInput.files[0];
    const reader = new FileReader();

    reader.onload = (e) => {
        const img = new Image();
        img.onload = async () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');

            // Resize max width 800
            const MAX_WIDTH = 800;
            let width = img.width;
            let height = img.height;

            if (width > MAX_WIDTH) {
                height = Math.round((height * MAX_WIDTH) / width);
                width = MAX_WIDTH;
            }

            canvas.width = width;
            canvas.height = height;

            ctx.drawImage(img, 0, 0, width, height);

            // Watermark
            const watermarkText = currentUserData.storeAlias || currentUserData.name || 'A.G.C.';
            ctx.font = `bold ${Math.max(20, width / 15)}px Arial`;
            ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";

            ctx.translate(width / 2, height / 2);
            ctx.rotate(-Math.PI / 4);
            ctx.fillText(watermarkText, 0, 0);
            ctx.rotate(Math.PI / 4);
            ctx.translate(-width / 2, -height / 2);

            canvas.toBlob(async (blob) => {
                try {
                    window.showNotification("⏳ Subiendo referencia...");
                    const storageRefObj = ref(storage, `references/${currentUser.uid}_${Date.now()}.webp`);
                    await uploadBytes(storageRefObj, blob);
                    const downloadUrl = await getDownloadURL(storageRefObj);

                    const refs = currentUserData.storeReferences || [];
                    refs.push({
                        url: downloadUrl,
                        platform: platform,
                        description: desc,
                        date: new Date().toISOString()
                    });

                    await updateDoc(doc(db, "users", currentUser.uid), { storeReferences: refs });
                    currentUserData.storeReferences = refs;

                    window.showNotification("✅ Referencia subida con éxito.");
                    document.getElementById('refDescInput').value = '';
                    document.getElementById('refImageInput').value = '';
                    window.renderStoreReferences();
                } catch (err) {
                    console.error(err);
                    window.showNotification("Error al subir la imagen.");
                }
            }, 'image/webp', 0.7);
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
};

window.renderStoreReferences = () => {
    const list = document.getElementById('storeReferencesList');
    if (!list) return;

    const refs = currentUserData.storeReferences || [];
    if (refs.length === 0) {
        list.innerHTML = '<p style="color: var(--mac-text-secondary); grid-column: 1 / -1;">No has subido referencias aún.</p>';
        return;
    }

    // Llenar select si está vacío en este momento (al abrir tab manualmente)
    const selectPlat = document.getElementById('refPlatformSelect');
    if (selectPlat && selectPlat.options.length <= 1) {
        const uniquePlats = [...new Set(clients.map(c => c.platform.split(',')[0].trim()).filter(Boolean))];
        uniquePlats.forEach(p => {
            selectPlat.innerHTML += `<option value="${p}">${p}</option>`;
        });
    }

    list.innerHTML = '';
    refs.forEach((r, index) => {
        list.innerHTML += `
            <div style="background: var(--mac-surface); border-radius: 12px; border: 1px solid var(--mac-border); overflow: hidden; position: relative;">
                <img src="${r.url}" style="width: 100%; height: 150px; object-fit: cover;">
                <div style="padding: 10px;">
                    <p style="margin: 0; font-weight: bold; font-size: 13px; color: var(--mac-blue);">${r.platform}</p>
                    <p style="margin: 5px 0 0 0; font-size: 11px; color: var(--mac-text-secondary);">${r.description}</p>
                </div>
                <button onclick="window.deleteStoreReference(${index})" style="position: absolute; top: 5px; right: 5px; background: rgba(255,0,0,0.8); color: white; border: none; border-radius: 50%; width: 25px; height: 25px; cursor: pointer; display: flex; align-items: center; justify-content: center;"><i class='bx bx-trash'></i></button>
            </div>
        `;
    });
};

window.deleteStoreReference = async (index) => {
    if (!confirm("¿Eliminar esta referencia?")) return;
    const refs = currentUserData.storeReferences || [];
    refs.splice(index, 1);
    await updateDoc(doc(db, "users", currentUser.uid), { storeReferences: refs });
    currentUserData.storeReferences = refs;
    window.renderStoreReferences();
};

window.openPublicReferences = () => {
    // Llenar el select dinámicamente
    const refs = window.publicStoreDataCache.storeReferences || [];
    const filterSelect = document.getElementById('publicRefFilter');
    const uniquePlats = [...new Set(refs.map(r => r.platform))];

    filterSelect.innerHTML = '<option value="all">Todas las plataformas</option>';
    uniquePlats.forEach(p => {
        filterSelect.innerHTML += `<option value="${p}">${p}</option>`;
    });

    // Ocultar tienda y mostrar referencias
    document.getElementById('publicStoreView').style.display = 'none';
    document.getElementById('publicReferencesSection').style.display = 'block';

    window.scrollTo(0, 0); // Subir al inicio de la página
    window.filterPublicReferences('all');
};

window.closePublicReferences = () => {
    document.getElementById('publicReferencesSection').style.display = 'none';
    document.getElementById('publicStoreView').style.display = 'block';
    window.scrollTo(0, 0);
};

window.filterPublicReferences = (platform) => {
    const grid = document.getElementById('publicRefGrid');
    const refs = publicStoreDataCache.storeReferences || [];
    grid.innerHTML = '';

    const platformSalesObj = publicStoreDataCache.platformSalesCount || {};
    const totalSales = publicStoreDataCache.storeSalesCount || 0;

    let filtered = [];
    const pElement = document.querySelector('#publicReferencesSection p');

    if (platform === 'all') {
        filtered = refs;
        if (pElement) {
            pElement.innerHTML = `Total: <b style="color: var(--mac-orange);">${refs.length}</b> referencias respaldadas por <b style="color: var(--mac-green);">${totalSales}</b> ventas totales.`;
        }
    } else {
        filtered = refs.filter(r => r.platform === platform);
        const pSales = platformSalesObj[platform] || 0;
        if (pElement) {
            pElement.innerHTML = `Plataforma: <b style="color: var(--mac-orange);">${filtered.length}</b> referencias respaldadas por <b style="color: var(--mac-green);">${pSales}</b> ventas históricas de esta plataforma.`;
        }
    }

    filtered.forEach(r => {
        grid.innerHTML += `
            <div style="background: var(--mac-surface); border-radius: 12px; border: 1px solid var(--mac-border); overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                <img src="${r.url}" style="width: 100%; height: 180px; object-fit: cover; border-radius: 12px 12px 0 0; cursor: pointer; transition: opacity 0.2s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'" onclick="window.viewFullReference('${r.url}')">
                <div style="padding: 15px;">
                    <span style="background: var(--mac-blue); color: white; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: bold;">${r.platform}</span>
                    <p style="margin: 10px 0 0 0; font-size: 13px; color: var(--mac-text-main); font-weight: bold;">${r.description}</p>
                </div>
            </div>
        `;
    });
};

window.populateCouponTargets = () => {
    const select = document.getElementById('newCouponTarget');
    if (!select) return;

    select.innerHTML = '<option value="global">Todo el Catálogo</option>';
    const catalog = currentUserData.storeCatalog || [];

    catalog.forEach(item => {
        select.innerHTML += `<option value="${item.platform}">Solo: ${item.platform}</option>`;
    });
};

window.viewFullReference = (imgUrl) => {
    Swal.fire({
        html: `<img src="${imgUrl}" style="max-width: 100%; max-height: 85vh; width: auto; object-fit: contain; border-radius: 8px; display: block; margin: 0 auto;">`,
        width: 'auto',
        background: 'transparent',
        showConfirmButton: false,
        showCloseButton: true,
        backdrop: 'rgba(0,0,0,0.95)',
        customClass: { popup: 'swal-fullscreen-popup' } // Clase opcional para quitar padding interno de Swal
    });
};

window.toggleArchiveClient = async (id, isArchived) => {
    try {
        await updateDoc(doc(db, "clients", id), { archived: isArchived });
        window.showNotification("📁 Cliente archivado correctamente");
        loadUserClients();
    } catch (e) {
        window.showNotification("Error al archivar: " + e.message);
    }
};

window.unarchiveAndEdit = (id) => {
    window.startEdit(id);
    window.openClientFormMobile?.(true);
    document.getElementById('clientForm').scrollIntoView({ behavior: 'smooth' });
    window.showNotification("Modifica los datos y presiona Guardar para reactivarlo.");
};

window.toggleEditStoreStockFields = () => {
    const isChecked = document.getElementById('editProdAutoStock').checked;
    const configDiv = document.getElementById('editStoreStockConfig');
    const index = document.getElementById('editProdIndex').value;
    const item = currentUserData.storeCatalog[index];
    const type = item ? (item.type || 'Servicio') : 'Servicio';
    const label = document.getElementById('editStoreStockLabel');

    if (isChecked) {
        configDiv.style.display = 'flex';
        const listContainer = document.getElementById('editStoreStockPlatformsList');
        listContainer.innerHTML = '';
        if (type === 'Combo') {
            label.innerText = 'Selecciona las plataformas del inventario que integran este Combo:';
            window.addEditStoreStockSelectRow();
            window.addEditStoreStockSelectRow();
        } else {
            label.innerText = 'Selecciona la plataforma del inventario vinculada a este servicio:';
            window.addEditStoreStockSelectRow();
        }
    } else {
        configDiv.style.display = 'none';
        document.getElementById('editStoreStockPlatformsList').innerHTML = '';
        window.updateEditStoreStockCount();
    }
};

window.addEditStoreStockSelectRow = (preselectedValue = "") => {
    const listContainer = document.getElementById('editStoreStockPlatformsList');
    const stock = currentUserData.inventory || [];
    const platformsEnStock = [...new Set(stock.filter(i => i.status === 'libre').map(i => i.platform))];

    const rowDiv = document.createElement('div');
    rowDiv.className = 'edit-store-stock-row';
    rowDiv.style.cssText = 'display: flex; gap: 8px; align-items: center;';

    let selectHTML = `<select class="edit-store-stock-select" onchange="window.updateEditStoreStockCount()" style="flex: 1; padding: 6px; border-radius: 6px; background: var(--mac-surface); border: 1px solid var(--mac-border); font-size: 12px; color: var(--mac-text-main);">`;
    selectHTML += `<option value="">Selecciona plataforma...</option>`;
    platformsEnStock.forEach(p => {
        const countLibres = stock.filter(i => i.status === 'libre' && i.platform === p).length;
        const selected = preselectedValue === p ? 'selected' : '';
        selectHTML += `<option value="${p}" ${selected}>${p} (${countLibres} en stock)</option>`;
    });
    selectHTML += `</select>`;

    const removeBtnHTML = listContainer.children.length > 0 ?
        `<button type="button" class="action-btn btn-del" style="padding: 4px 8px; font-size: 11px;" onclick="this.parentElement.remove(); window.updateEditStoreStockCount();"><i class='bx bx-trash'></i></button>` : '';

    rowDiv.innerHTML = selectHTML + removeBtnHTML;
    listContainer.appendChild(rowDiv);
    window.updateEditStoreStockCount();
};

window.updateEditStoreStockCount = () => {
    const countText = document.getElementById('editStoreStockCountText');
    const selects = document.querySelectorAll('.edit-store-stock-select');
    const selectedPlatforms = Array.from(selects).map(s => s.value).filter(val => val !== '');

    if (selectedPlatforms.length === 0) {
        countText.innerText = '0 disp.'; countText.style.color = 'var(--mac-text-secondary)'; return;
    }

    const stock = currentUserData.inventory || [];
    const index = document.getElementById('editProdIndex').value;
    const item = currentUserData.storeCatalog[index];
    const type = item ? (item.type || 'Servicio') : 'Servicio';

    if (type === 'Combo') {
        const counts = selectedPlatforms.map(plat => stock.filter(i => i.status === 'libre' && i.platform === plat).length);
        const minStock = Math.min(...counts);
        countText.innerText = `${minStock} Combos disp.`; countText.style.color = minStock > 0 ? 'var(--mac-green)' : 'var(--mac-red)';
    } else {
        const count = stock.filter(i => i.status === 'libre' && i.platform === selectedPlatforms[0]).length;
        countText.innerText = `${count} disp.`; countText.style.color = count > 0 ? 'var(--mac-green)' : 'var(--mac-red)';
    }
};

// --- SOLICITAR CÓDIGO AL VPS DESDE EL PORTAL ---
window.requestAccessCode = async (masterEmail, appToken, accessLevel, targetEmail = '-', platformName = '') => {

    let defaultSearchTerm = (targetEmail && targetEmail !== '-') ? targetEmail : '';

    // 🔥 SIEMPRE mostramos la ventana para confirmar o editar el término de búsqueda
    const { value: searchKeyword } = await Swal.fire({
        title: '🔎 Confirmar Búsqueda',
        html: `
            <p style="font-size: 13px; color: var(--mac-text-secondary); margin-bottom: 15px;">
                Se escaneará la bandeja maestra en busca de este correo/alias:<br>
                <span style="font-size: 11px; color: var(--mac-orange);">* Puedes editarlo si usas un correo redireccionado.</span>
            </p>
            <input id="swal-search-input" class="swal2-input" value="${defaultSearchTerm}" placeholder="Ej: cuenta@dominio.com" style="width: 85%; max-width: 100%; box-sizing: border-box; margin: 0 auto; display: block; font-size: 15px;">
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Buscar Código',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: 'var(--mac-blue)',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
        preConfirm: () => {
            return document.getElementById('swal-search-input').value.trim();
        }
    });

    if (!searchKeyword) return; // Si cancela la ventana

    Swal.fire({
        title: 'Buscando código...',
        html: `Escaneando últimos 10 minutos para <b>${searchKeyword}</b>...`,
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        const response = await fetch('https://bot.panelagc.com/api/get-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: masterEmail,
                appPassword: appToken,
                saleType: accessLevel,
                targetEmail: searchKeyword, // Enviamos lo que el usuario confirmó en la ventana
                platformName: platformName
            })
        });

        const data = await response.json();

        if (data.status === 'success') {
            const isLinkRes = Boolean(data.isLink || data.link || /^https?:\/\//i.test(String(data.code || '').trim()));
            Swal.fire({
                title: isLinkRes ? '✅ Enlace de Verificación' : '✅ Código de Verificación',
                html: typeof window.buildCodeLookupResultHtml === 'function'
                    ? window.buildCodeLookupResultHtml(data)
                    : `<div style="font-size:36px;font-weight:900;">${data.code}</div>`,
                confirmButtonText: 'Cerrar',
                confirmButtonColor: 'var(--mac-blue)',
                width: isLinkRes ? 520 : 480,
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            });
        } else {
            Swal.fire('Atención', data.message, 'warning');
        }
    } catch (error) {
        Swal.fire('Error', 'No se pudo contactar al servidor de lectura IMAP.', 'error');
    }
};

// --- FUNCIONES CRM: ARCHIVAR / REACTIVAR (Faltantes) ---
window.toggleArchiveClient = async (id, isArchived) => {
    try {
        await updateDoc(doc(db, "clients", id), { archived: isArchived });
        window.showNotification(isArchived ? "📁 Cliente archivado" : "📁 Cliente reactivado");
        loadUserClients();
    } catch (e) {
        window.showNotification("Error: " + e.message);
    }
};

window.unarchiveAndEdit = (id) => {
    window.startEdit(id);
    window.openClientFormMobile?.(true);
    document.getElementById('clientForm').scrollIntoView({ behavior: 'smooth' });
    window.showNotification("Modifica los datos y presiona Guardar para reactivarlo.");
};

// ============================================================================
// GESTOR DE CONEXIONES API
// ============================================================================
let tempApiConnections = [];

window.loadApiConnections = () => {
    tempApiConnections = [];
    if (currentUserData && currentUserData.apiConnections) {
        // Hacemos una copia profunda
        tempApiConnections = JSON.parse(JSON.stringify(currentUserData.apiConnections));
    }
    window.renderApiConnections();
};

window.addApiConnection = () => {
    tempApiConnections.push({
        platform: '',
        email: '',
        token: '',
        permissions: 'A'
    });
    window.renderApiConnections();
};

window.deleteApiConnection = (index) => {
    tempApiConnections.splice(index, 1);
    window.renderApiConnections();
};

window.renderApiConnections = () => {
    const list = document.getElementById('apiConnectionsList');
    if (!list) return;

    list.innerHTML = '';

    if (tempApiConnections.length === 0) {
        list.innerHTML = '<div style="color:var(--mac-text-secondary); padding: 20px; text-align: center; width: 100%;">No hay conexiones registradas.</div>';
        return;
    }

    // Opciones para el select de plataforma basado en customServices o un default
    let platformOptions = '<option value="">Selecciona Plataforma</option>';
    if (currentUserData && currentUserData.customServices && currentUserData.customServices.length > 0) {
        currentUserData.customServices.forEach(srv => {
            let srvName = typeof srv === 'string' ? srv : srv.name;
            platformOptions += `<option value="${srvName}">${srvName}</option>`;
        });
        platformOptions += `<option value="Otra">Otra...</option>`;
    } else {
        platformOptions += `
            <option value="Netflix">Netflix</option>
            <option value="Disney+">Disney+</option>
            <option value="Max">Max</option>
            <option value="Prime Video">Prime Video</option>
            <option value="Otra">Otra...</option>
        `;
    }

    tempApiConnections.forEach((conn, index) => {
        const card = document.createElement('div');
        card.style.cssText = 'background: var(--mac-surface); border: 1px solid var(--mac-border); border-radius: 12px; padding: 15px; position: relative; display: flex; flex-direction: column; gap: 10px;';

        card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <h4 style="margin:0; color:var(--mac-text-main); font-size: 16px;"><i class='bx bx-link'></i> Conexión #${index + 1}</h4>
                <button type="button" onclick="window.deleteApiConnection(${index})" style="background:transparent; border:none; color:var(--mac-red); font-size: 20px; cursor: pointer;" title="Eliminar Conexión"><i class='bx bx-trash'></i></button>
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 5px;">
                <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Plataforma Vinculada</label>
                <select class="form-input platform-select" style="width:100%;" onchange="window.updateTempConn(${index}, 'platform', this.value)">
                    ${platformOptions}
                </select>
                <input type="text" class="form-input platform-other" placeholder="Escribe la plataforma" autocomplete="off" data-lpignore="true" style="display: none; margin-top: 5px; width: 100%;" oninput="window.updateTempConn(${index}, 'platform', this.value)">
            </div>

            <div style="display: flex; flex-direction: column; gap: 5px;">
                <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Correo de Origen</label>
                <input type="text" inputmode="email" class="form-input" placeholder="ejemplo@correo.com" value="${conn.email || ''}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" oninput="window.updateTempConn(${index}, 'email', this.value)" style="width: 100%;">
            </div>

            <div style="display: flex; flex-direction: column; gap: 5px;">
                <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Token de Aplicación (16 dígitos)</label>
                <div class="pwd-wrapper">
                    <input type="text" class="form-input masked-secret-input" placeholder="XXXX XXXX XXXX XXXX" maxlength="19" value="${conn.token || ''}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" oninput="window.updateTempConn(${index}, 'token', this.value)" style="width: 100%;">
                    <button type="button" class="pwd-toggle" onclick="window.togglePassword(this.previousElementSibling, this)" aria-label="Mostrar u ocultar token"><i class='bx bx-show'></i></button>
                </div>
            </div>

            <div style="display: flex; flex-direction: column; gap: 5px;">
                <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Nivel de Permisos Autorizados</label>
                <select class="form-input" style="width:100%;" onchange="window.updateTempConn(${index}, 'permissions', this.value)">
                    <option value="A" ${conn.permissions === 'A' ? 'selected' : ''}>Solo Lectura de Alertas</option>
                    <option value="B" ${conn.permissions === 'B' ? 'selected' : ''}>Modificación y Alertas</option>
                </select>
            </div>
        `;
        list.appendChild(card);

        // Set select value after appending
        const selectEl = card.querySelector('.platform-select');
        const otherEl = card.querySelector('.platform-other');

        let isListed = Array.from(selectEl.options).some(opt => opt.value === conn.platform);
        if (conn.platform && !isListed && conn.platform !== 'Otra') {
            selectEl.value = 'Otra';
            otherEl.style.display = 'block';
            otherEl.value = conn.platform;
        } else if (conn.platform) {
            selectEl.value = conn.platform;
        }

        selectEl.addEventListener('change', (e) => {
            if (e.target.value === 'Otra') {
                otherEl.style.display = 'block';
                window.updateTempConn(index, 'platform', otherEl.value);
            } else {
                otherEl.style.display = 'none';
                window.updateTempConn(index, 'platform', e.target.value);
            }
        });
    });
};

window.updateTempConn = (index, field, value) => {
    if (tempApiConnections[index]) {
        tempApiConnections[index][field] = value;
    }
};

window.saveApiConnections = async () => {
    if (!currentUser) {
        Swal.fire('Error', 'No hay sesión activa.', 'error');
        return;
    }

    // 1. Validación básica de 16 caracteres para el token
    for (let i = 0; i < tempApiConnections.length; i++) {
        const conn = tempApiConnections[i];
        if (!conn.platform || !conn.email || !conn.token) {
            Swal.fire('Atención', `Completa todos los campos de la Conexión #${i + 1}.`, 'warning');
            return;
        }
        let cleanToken = conn.token.replace(/\s/g, '');
        if (cleanToken.length < 16) {
            Swal.fire('Atención', `El token de la Conexión #${i + 1} debe tener al menos 16 dígitos.`, 'warning');
            return;
        }
        // Guardamos el token limpio (sin espacios) por si el usuario lo pegó mal
        conn.token = cleanToken;
    }

    // 2. Efecto visual de carga
    Swal.fire({
        title: 'Guardando...',
        text: 'Actualizando conexiones de lectura...',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        // 3. Ejecución directa a Firebase (Ya tienes db, doc y updateDoc globales)
        const userRef = doc(db, "users", currentUser.uid);
        await updateDoc(userRef, {
            apiConnections: tempApiConnections
        });

        // 4. Actualizar la memoria local para no tener que recargar la página
        if (currentUserData) {
            currentUserData.apiConnections = tempApiConnections;
        }

        Swal.fire('Guardado', 'Las conexiones se han guardado exitosamente.', 'success');

    } catch (error) {
        console.error("Error al guardar conexiones: ", error);
        Swal.fire('Error', 'Hubo un problema de conexión con la base de datos.', 'error');
    }
};

// ============================================================================
// GESTOR DE SUB-USUARIOS EXTERNOS Y PORTAL DE CONSULTAS
// ============================================================================
let tempExternalSubUsers = [];

window.loadExternalSubUsers = () => {
    tempExternalSubUsers = [];
    if (currentUserData && currentUserData.externalSubUsers) {
        tempExternalSubUsers = JSON.parse(JSON.stringify(currentUserData.externalSubUsers));
    }
    window.renderExternalSubUsers();
};

window.addExternalSubUser = () => {
    tempExternalSubUsers.push({
        username: '',
        platform: '',
        email: ''
    });
    window.renderExternalSubUsers();
};

window.deleteExternalSubUser = (index) => {
    tempExternalSubUsers.splice(index, 1);
    window.renderExternalSubUsers();
};

window.renderExternalSubUsers = () => {
    const list = document.getElementById('subUsersList');
    if (!list) return;
    list.innerHTML = '';

    if (tempExternalSubUsers.length === 0) {
        list.innerHTML = '<div style="color:var(--mac-text-secondary); padding: 20px; text-align: center; width: 100%; grid-column: 1 / -1;">No hay sub-usuarios registrados.</div>';
        return;
    }

    const apiConns = currentUserData.apiConnections || [];
    let platformOptions = '<option value="">Selecciona Plataforma</option>';
    apiConns.forEach(c => {
        if (c.platform) {
            platformOptions += `<option value="${c.platform}">${c.platform}</option>`;
        }
    });

    tempExternalSubUsers.forEach((user, index) => {
        const selectedOptions = platformOptions.replace(`value="${user.platform}"`, `value="${user.platform}" selected`);

        list.innerHTML += `
            <div style="background: var(--mac-surface); border: 1px solid var(--mac-border); border-radius: 12px; padding: 15px; position: relative; display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h4 style="margin:0; color:var(--mac-text-main); font-size: 16px;"><i class='bx bx-user'></i> Sub-Usuario #${index + 1}</h4>
                    <button type="button" onclick="window.deleteExternalSubUser(${index})" style="background:transparent; border:none; color:var(--mac-red); font-size: 20px; cursor: pointer;"><i class='bx bx-trash'></i></button>
                </div>
                
                <div style="display: flex; flex-direction: column; gap: 5px;">
                    <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Nombre de Usuario Único</label>
                    <input type="text" class="form-input" placeholder="Ej: user_netflix_01" value="${user.username || ''}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" oninput="window.updateTempSubUser(${index}, 'username', this.value)" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); box-sizing: border-box;">
                </div>

                <div style="display: flex; flex-direction: column; gap: 5px;">
                    <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Plataforma Autorizada</label>
                    <select class="form-input" style="width:100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); box-sizing: border-box;" onchange="window.updateTempSubUser(${index}, 'platform', this.value)">
                        ${selectedOptions}
                    </select>
                </div>

                <div style="display: flex; flex-direction: column; gap: 5px;">
                    <label style="font-size: 12px; color:var(--mac-text-secondary); font-weight: bold;">Correos Autorizados (Separados por coma)</label>
                    <textarea class="form-input" placeholder="ejemplo1@correo.com, ejemplo2@correo.com" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" oninput="window.updateTempSubUser(${index}, 'email', this.value)" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); box-sizing: border-box; resize: vertical; min-height: 60px;">${user.email || ''}</textarea>
                </div>
            </div>
        `;
    });
};

window.updateTempSubUser = (index, field, value) => {
    if (tempExternalSubUsers[index]) {
        tempExternalSubUsers[index][field] = value;
    }
};

window.saveExternalSubUsers = async () => {
    if (!currentUser) return;

    for (let i = 0; i < tempExternalSubUsers.length; i++) {
        const u = tempExternalSubUsers[i];
        if (!u.username || !u.platform || !u.email) {
            return Swal.fire('Atención', `Completa todos los campos del Sub-Usuario #${i + 1}.`, 'warning');
        }
    }

    Swal.fire({
        title: 'Guardando...',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        await updateDoc(doc(db, "users", currentUser.uid), {
            externalSubUsers: tempExternalSubUsers
        });
        if (currentUserData) currentUserData.externalSubUsers = tempExternalSubUsers;
        Swal.fire('Guardado', 'Los sub-usuarios se han guardado exitosamente.', 'success');
    } catch (error) {
        console.error(error);
        Swal.fire('Error', 'Hubo un problema al guardar en la base de datos.', 'error');
    }
};

window.checkExternalQueryPortal = async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const alias = urlParams.get('consulta');
    if (!alias) return;

    if (document.getElementById('authView')) document.getElementById('authView').style.display = 'none';
    if (document.getElementById('appView')) document.getElementById('appView').style.display = 'none';
    if (document.getElementById('adminView')) document.getElementById('adminView').style.display = 'none';

    const portal = document.getElementById('externalQueryPortal');
    if (portal) portal.style.display = 'flex';

    try {
        const sellerData = await window.resolveUserByAliasOrUid(alias);
        if (sellerData) {
            window.externalSellerData = sellerData;
            window.externalSellerId = sellerData.uid;

            if (window.externalSellerData.logoUrl) {
                const logoEl = document.getElementById('externalPortalLogo');
                if (logoEl) logoEl.src = window.externalSellerData.logoUrl;
            }
            if (window.externalSellerData.name) {
                const nameEl = document.getElementById('externalPortalSellerName');
                if (nameEl) nameEl.innerText = "Vendedor: " + window.externalSellerData.name;
            }
        } else {
            Swal.fire('Error', 'El portal de consultas no existe o el alias es incorrecto.', 'error');
        }
    } catch (e) {
        console.error(e);
        Swal.fire('Error', 'Error al cargar el portal.', 'error');
    }
};

window.verifyExternalUser = () => {
    const usernameEl = document.getElementById('externalUsername');
    if (!usernameEl) return;
    const username = usernameEl.value.trim();
    if (!username) return Swal.fire('Atención', 'Ingresa un nombre de usuario.', 'warning');

    if (!window.externalSellerData || !window.externalSellerData.externalSubUsers) {
        return Swal.fire('Error', 'No hay sub-usuarios registrados.', 'error');
    }

    const subUser = window.externalSellerData.externalSubUsers.find(u => u.username === username);
    if (!subUser) {
        return Swal.fire('Error', 'Usuario no encontrado o no autorizado.', 'error');
    }

    const loginForm = document.getElementById('externalLoginForm');
    if (loginForm) loginForm.style.display = 'none';

    const container = document.getElementById('externalActionContainer');
    if (container) {
        container.style.display = 'flex';

        let emails = subUser.email ? subUser.email.split(',').map(e => e.trim()).filter(e => e) : [];
        let selectHtml = '';

        if (emails.length > 1) {
            selectHtml = `
                <p style="margin: 0 0 5px 0; color: var(--mac-text-secondary); font-size: 13px;">Selecciona el correo:</p>
                <select id="externalEmailSelect" style="width: 100%; padding: 12px; border-radius: 10px; border: 1px solid var(--mac-border); background: var(--mac-bg); color: var(--mac-text-main); margin-bottom: 5px;">
                    ${emails.map(e => `<option value="${e}">${e}</option>`).join('')}
                </select>
            `;
        } else if (emails.length === 1) {
            selectHtml = `
                <p style="margin: 0 0 5px 0; color: var(--mac-text-secondary); font-size: 13px;">Correo Autorizado:</p>
                <h4 style="margin: 0 0 5px 0; color: var(--mac-text-main); font-size: 15px;">${emails[0]}</h4>
                <input type="hidden" id="externalEmailSelect" value="${emails[0]}">
            `;
        } else {
            selectHtml = `
                <p style="margin: 0 0 5px 0; color: var(--mac-red); font-size: 13px;">No hay correos autorizados.</p>
                <input type="hidden" id="externalEmailSelect" value="">
            `;
        }

        container.innerHTML = `
            <div style="background: rgba(255,255,255,0.05); border: 1px solid var(--mac-border); padding: 20px; border-radius: 16px; text-align: left;">
                <p style="margin: 0 0 5px 0; color: var(--mac-text-secondary); font-size: 13px;">Plataforma Autorizada:</p>
                <h3 style="margin: 0 0 15px 0; color: var(--mac-blue);">${subUser.platform}</h3>
                
                ${selectHtml}
            </div>
            <button class="btn-primary" style="width: 100%; padding: 14px; border-radius: 12px; font-size: 16px; font-weight: bold; background: var(--mac-green); border: none; margin-top: 10px; color: white;" onclick="
                const selectedEmail = document.getElementById('externalEmailSelect') ? document.getElementById('externalEmailSelect').value : '';
                if(!selectedEmail) return Swal.fire('Atención', 'No hay correo disponible.', 'warning');
                window.executeExternalQuery('${subUser.platform}', selectedEmail);
            ">Ejecutar Consulta</button>
        `;
    }
};

window.executeExternalQuery = (platform, authorizedEmail) => {
    if (!window.externalSellerData) return;
    const apiConns = window.externalSellerData.apiConnections || [];
    const conn = apiConns.find(c => c.platform === platform);

    if (!conn || !conn.token) {
        return Swal.fire('Error', 'El vendedor no tiene una conexión API válida para esta plataforma.', 'error');
    }

    window.requestAccessCode(conn.email, conn.token, 'Perfil', authorizedEmail, platform);
};

window.logoutExternalUser = () => {
    const loginForm = document.getElementById('externalLoginForm');
    const actionContainer = document.getElementById('externalActionContainer');
    const usernameEl = document.getElementById('externalUsername');

    if (usernameEl) usernameEl.value = '';

    if (actionContainer) {
        actionContainer.style.display = 'none';
        actionContainer.innerHTML = '';
    }

    if (loginForm) loginForm.style.display = 'block';
};
window.switchAccessTab = (tabId, element) => {
    document.querySelectorAll('.access-tab-content').forEach(el => el.style.display = 'none');
    document.querySelectorAll('.access-tab-btn').forEach(el => el.classList.remove('active'));
    const targetEl = document.getElementById(tabId);
    if (targetEl) targetEl.style.display = 'block';
    if (element) element.classList.add('active');
};

/* =========================================================
   EDICIÓN MANUAL DE VISITAS DE LA TIENDA
========================================================= */
window.corregirVisitasTienda = async () => {
    const { value: nuevasVisitas } = await Swal.fire({
        title: '📊 Corregir Visitas',
        input: 'number',
        inputLabel: 'Ingresa la cantidad de visitas históricas totales:',
        inputValue: currentUserData.storeViews || 0,
        showCancelButton: true,
        confirmButtonText: 'Guardar Visitas',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#007AFF',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });

    if (nuevasVisitas !== undefined && nuevasVisitas !== null) {
        const parseadas = parseInt(nuevasVisitas) || 0;
        try {
            await updateDoc(doc(db, "users", currentUser.uid), { storeViews: parseadas });
            currentUserData.storeViews = parseadas;
            window.showNotification(`✅ Visitas actualizadas a ${parseadas}`);
            window.openStoreModal(); // Refresca las estadísticas en pantalla
        } catch (e) {
            window.showNotification("Error al actualizar: " + e.message);
        }
    }
};

/* =========================================================
   SENSEI ARCADE (GUILE COMPANION - MÁQUINA DE ESCRIBIR & FRASES)
========================================================= */
const arcadeDashboardPhrases = [
    "¡Sonic Boom! Mantén tus clientes y cuentas al día.",
    "Revisa las alertas de vencimientos de hoy.",
    "¡Perfect! Recuerda verificar tus renovaciones pendientes.",
    "¡A la carga! Administra tus ventas como un campeón."
];

const arcadeStorePhrases = [
    "¡Combo Breaker! Lleva más de 2 servicios y ahorra.",
    "Nuestras cuentas están garantizadas. ¡Compra seguro!",
    "Revisa las ofertas de hoy. ¡No te quedes sin stock!"
];

const arcadePortalPhrases = [
    "¡Hey! No olvides calificar nuestro servicio con 5 estrellas.",
    "Revisa siempre tu fecha de vencimiento.",
    "Si tu cuenta está por vencer, ¡solicita la renovación aquí abajo!"
];

let arcadeTypewriterInterval = null;
let arcadeHideTimeout = null;
let dashboardArcadeTimer = null;

window.initDashboardArcadeCompanion = () => {
    const companion = document.getElementById('arcadeCompanion');
    if (companion) {
        companion.classList.remove('active', 'show', 'in-public-view', 'assistant-right', 'assistant-left');
    }
    if (dashboardArcadeTimer) {
        clearInterval(dashboardArcadeTimer);
        dashboardArcadeTimer = null;
    }
};

window.triggerArcadeCompanion = (mode) => {
    // Guile desactivado completamente en Tienda, Portal, Dashboard y Admin
    if (arcadeTypewriterInterval) {
        clearInterval(arcadeTypewriterInterval);
        arcadeTypewriterInterval = null;
    }
    if (arcadeHideTimeout) {
        clearTimeout(arcadeHideTimeout);
        arcadeHideTimeout = null;
    }
    window.initDashboardArcadeCompanion();
    return;
};

/* =========================================================
   🎓 TOUR INTERACTIVO POR SECCIÓN (SOLO MODO DEMO) - DRIVER.JS
   ========================================================= */
window._demoToursShown = window._demoToursShown || {};
window._demoTourDriver = null;

const _tourVisible = (selector) => {
    try {
        const el = document.querySelector(selector);
        return !!(el && el.getClientRects().length > 0);
    } catch (_) { return false; }
};

const buildDemoTourSteps = (sectionId, planMode = 'basico') => {
    const S = (selector, title, description, side = 'bottom') => ({ selector, popover: { title, description, side, align: 'start' } });
    const isVip = planMode === 'vip' || planMode === 'elite';
    const isPro = isVip || planMode === 'pro';
    const defs = {
        homeSection: isPro ? [
            S('#clientForm', '👥 Clientes ilimitados', `En <b>Plan ${isVip ? 'VIP Platino' : 'PRO'}</b> puedes registrar clientes y cuentas matrices <b>sin límites</b>, con vencimientos y costos.`),
            S('#mainTable', '📋 Control de vencimientos', 'Semáforo de días restantes, renovaciones, recibos en imagen y envío de mensajes por WhatsApp.'),
            S('#sidebarPedidosLink', '🔔 Ventas con alerta', 'El bot despacha ventas automáticamente 24/7 y la campana te avisa de pedidos por revisar.', 'right'),
            isVip
                ? S(null, '👑 Agente IA 24/7 (Plan VIP)', 'Tu <b>Agente de Ventas y Soporte IA 24/7</b> atiende precios, stock y soporte en WhatsApp, pausándose solo cuando respondes tú, más tu insignia <b>Platino</b>.')
                : S(null, '🤖 Bot PRO + Opción VIP', 'En <b>Plan PRO</b> tienes Bot QR, Campañas Spintax, Estados/Grupos y Pasarelas. Si deseas el <b>Agente IA 24/7</b>, está disponible en el <b>Plan VIP (S/ 45/mes)</b>.')
        ] : [
            S('#clientForm', '👥 Hasta 100 clientes', 'En Plan Básico registras hasta <b>100 clientes</b> con plataforma, precio y fecha de vencimiento.'),
            S('#mainTable', '📋 Tus clientes', 'Controla vencimientos, descarga <b>recibos en imagen</b> y envía <b>plantillas manuales</b> de WhatsApp con un clic.'),
            S('#sidebarPedidosLink', '🛒 Ventas pendientes', 'Aquí llegan los pedidos de tu Tiendita Web para aprobarlos manualmente.', 'right'),
            S(null, '🔒 Planes PRO y VIP', 'El Bot automático y Pasarelas están en <b>Plan PRO (S/ 25/mes)</b>, y el <b>Agente de Ventas y Soporte IA 24/7</b> en <b>Plan VIP (S/ 45/mes)</b>.')
        ],
        storeModal: isPro ? [
            S('#storeModal', `🏪 Tiendita Web ${isVip ? 'VIP' : 'PRO'}`, 'Catálogo con link único, combos, cupones y descuentos dinámicos para vender 24/7.', 'top'),
            S('#storeLinkInput', '🔗 Tu link único', 'Compártelo en redes y estados; el cliente paga y el bot despacha desde tu inventario.'),
            S(null, '💳 Pasarelas automáticas', 'Conecta <b>Mercado Pago y Binance Pay</b> en Mi Perfil para cobrar y entregar sin intervenir.')
        ] : [
            S('#storeModal', '🏪 Tiendita Web', 'Tu catálogo público con <b>link único</b> y Portal de Clientes incluido en el Plan Básico.', 'top'),
            S('#storeLinkInput', '🔗 Tu link único', 'Compártelo con tus clientes para que te envíen su pedido y comprobante.'),
            S(null, '🔒 Solo en PRO / VIP', 'Cobros con <b>pasarelas automáticas</b> (Mercado Pago / Binance) y entrega automática por bot.')
        ],
        inventoryModal: isPro ? [
            S('#inventoryModal', '📦 Inventario inteligente', 'Stock libre por plataforma, reglas de despacho y emparejamiento por producto.', 'top'),
            S(null, '🤖 Despacho automático', `Con ${isVip ? 'VIP' : 'PRO'}, el bot toma cuentas libres del inventario y las entrega apenas se confirma el pago.`)
        ] : [
            S('#inventoryModal', '📦 Inventario', 'Guarda perfiles y cuentas completas y asígnalas a tus clientes manualmente.', 'top'),
            S(null, '🔒 Solo en PRO / VIP', 'La entrega <b>automática</b> desde inventario por el Bot de WhatsApp requiere Plan PRO o VIP.')
        ],
        pedidosModal: isPro ? [
            S('#pedidosList', '🛒 Pedidos y OCR', 'Revisa comprobantes con <b>validación OCR</b>; los pagos verificados pueden aprobarse automáticamente.', 'top'),
            S(null, '⚡ Ventas en vivo', 'Los pedidos reales aparecen aquí con alerta sonora y punto rojo en la campana.')
        ] : [
            S('#pedidosList', '🛒 Ventas pendientes', 'Aprueba pedidos de tu Tiendita revisando el comprobante y eligiendo cómo entregar.', 'top'),
            S(null, '🔒 Solo en PRO / VIP', 'La aprobación y entrega <b>automáticas</b> por Bot requieren Plan PRO o VIP.')
        ],
        financeSection: [
            S('#financeSection', '📈 Finanzas y Metas', 'Ingresos, inversión, utilidad neta y metas mensuales de tu negocio' + (isPro ? '.' : ' (incluido en Básico).'), 'top')
        ],
        accessManagerSection: [
            S('#accessManagerSection', '🔑 Motor de Códigos IMAP', 'Vincula múltiples correos por plataforma y configura reglas seguras de códigos de verificación (incluido en Básico, PRO y VIP).', 'top')
        ],
        profileSection: isPro ? [
            S('#tabPerfilMarca', '🎨 Tu marca', 'Logo, alias de tienda, métodos de pago y sonidos del panel.', 'top'),
            S('.profile-tab-btn:nth-child(2)', isVip ? '👑 Bot + Agente IA 24/7 (VIP)' : '🤖 Bot, Campañas y Estados (PRO)', isVip
                ? 'Conecta tu WhatsApp por <b>QR</b>, activa el <b>Agente IA 24/7</b>, lanza <b>Campañas Spintax</b> y programa <b>Estados y Grupos</b>.'
                : 'Conecta tu WhatsApp por <b>QR</b>, lanza <b>Campañas con Spintax</b> y programa <b>Estados y Grupos</b> (el Agente IA 24/7 se activa en Plan VIP).', 'bottom'),
            S('#btnTabPasarelas', '💳 Pasarelas MP / Binance', 'Cobra y despacha automáticamente con tus credenciales.', 'bottom')
        ] : [
            S('#tabPerfilMarca', '🎨 Tu marca', 'Configura logo, alias de tu Tiendita y métodos de pago.', 'top'),
            S('.profile-tab-btn:nth-child(2)', '🔒 Bot y Agente IA (PRO / VIP)', 'Bot automático, Campañas Masivas y Estados están en Plan PRO; el <b>Agente IA 24/7</b> está en Plan VIP.', 'bottom')
        ]
    };
    return (defs[sectionId] || []).map(st => {
        const step = { popover: st.popover };
        if (st.selector && _tourVisible(st.selector)) step.element = st.selector;
        return step;
    });
};

window.runDemoSectionTour = (sectionId) => {
    try {
        if (window.isDemoMode !== true) return false;
        if (!sectionId || window._demoToursShown[sectionId]) return false;
        const driverNs = window.driver && window.driver.js && window.driver.js.driver;
        if (!driverNs) return false;
        if (window._demoTourDriver && window._demoTourDriver.isActive && window._demoTourDriver.isActive()) return false;

        const plan = String(currentUserData?.plan_actual || 'basico').toLowerCase();
        const steps = buildDemoTourSteps(sectionId, plan);
        if (steps.length === 0) return false;

        window._demoToursShown[sectionId] = true;
        const drv = driverNs({
            showProgress: true,
            allowClose: true,
            nextBtnText: 'Siguiente &rarr;',
            prevBtnText: '&larr; Atrás',
            doneBtnText: '¡Entendido! 🚀',
            popoverClass: 'driverjs-theme-dark',
            steps
        });
        window._demoTourDriver = drv;
        drv.drive();
        return true;
    } catch (errTour) {
        console.warn('Tour demo no disponible:', errTour);
        return false;
    }
};

(() => {
    const baseSwitch = window.switchDashboardSection;
    if (typeof baseSwitch === 'function' && !baseSwitch._demoTourWrapped) {
        const wrapped = function (sectionId, ...rest) {
            const result = baseSwitch.call(this, sectionId, ...rest);
            if (window.isDemoMode === true) {
                setTimeout(() => window.runDemoSectionTour(sectionId), 500);
            }
            return result;
        };
        wrapped._demoTourWrapped = true;
        window.switchDashboardSection = wrapped;
    }

    const baseStartDemo = window.startVisualDemo;
    if (typeof baseStartDemo === 'function' && !baseStartDemo._demoTourWrapped) {
        const wrappedStart = function (...args) {
            window._demoToursShown = {};
            const result = baseStartDemo.apply(this, args);
            setTimeout(() => window.runDemoSectionTour('homeSection'), 900);
            return result;
        };
        wrappedStart._demoTourWrapped = true;
        window.startVisualDemo = wrappedStart;
    }
})();

/* =========================================================
   📥 IMPORTADOR INTELIGENTE DE EXCEL / CSV (SHEETJS)
   ========================================================= */
let _loadedExcelWorkbook = null;
let _parsedExcelCandidates = [];

const EXCEL_COUNTRY_DIAL_MAP = {
    'Perú': '+51', 'Peru': '+51',
    'Colombia': '+57',
    'México': '+52', 'Mexico': '+52',
    'Argentina': '+54',
    'Chile': '+56',
    'Ecuador': '+593',
    'Bolivia': '+591',
    'Venezuela': '+58',
    'Paraguay': '+595',
    'Uruguay': '+598',
    'España': '+34', 'Espana': '+34',
    'Costa Rica': '+506',
    'Panamá': '+507', 'Panama': '+507',
    'República Dominicana': '+1', 'Puerto Rico': '+1',
    'Guatemala': '+502',
    'Honduras': '+504',
    'El Salvador': '+503',
    'Nicaragua': '+505'
};

const EXCEL_COL_SYNONYMS = {
    name: ['cliente', 'clientes', 'nombre', 'nombres', 'nombre del cliente', 'nombre cliente', 'nombre completo', 'usuario', 'comprador', 'titular'],
    phone: ['celular', 'telefono', 'whatsapp', 'wsp', 'wa', 'numero', 'nro de celular', 'numero de celular', 'nro celular', 'telefono whatsapp', 'contacto', 'movil', 'tel'],
    platform: ['servicio', 'servicios', 'plataforma', 'plataformas', 'producto', 'productos', 'plan', 'streaming', 'suscripcion', 'app'],
    saleType: ['tipo', 'tipo de cuenta', 'tipo venta', 'tipo de venta', 'modalidad', 'formato', 'pantalla'],
    email: ['correo', 'email', 'e mail', 'correo electronico', 'correo de la cuenta', 'cuenta correo', 'mail', 'login'],
    password: ['contrasena', 'clave', 'pass', 'password', 'contrasea', 'clave de acceso'],
    profile: ['perfil', 'nombre perfil', 'nro perfil', 'numero de perfil', 'espacio'],
    pin: ['pin', 'codigo pin', 'clave pin', 'pin perfil'],
    startDate: ['fecha de inicio', 'fecha inicio', 'inicio', 'fecha compra', 'fecha de compra', 'fecha entrega', 'activacion', 'desde'],
    endDate: ['vence', 'vencimiento', 'fecha de vencimiento', 'fecha vencimiento', 'fecha fin', 'fecha de fin', 'fin', 'expira', 'expiracion', 'fecha corte', 'corte', 'proximo pago'],
    cost: ['costo', 'costo de proveedor', 'costo proveedor', 'inversion', 'precio proveedor', 'gasto'],
    price: ['precio', 'precio de venta', 'precio venta', 'venta', 'monto', 'cobro', 'importe', 'mensualidad', 'valor'],
    status: ['estado', 'status', 'situacion', 'condicion'],
    notes: ['notas', 'nota', 'observacion', 'observaciones', 'detalle', 'detalles', 'comentario', 'comentarios'],
    provider: ['proveedor', 'mayorista', 'distribuidor']
};

const EXCEL_SUMMARY_NOISE_PHRASES = [
    'clientes activos', 'clientes vencidos', 'ganancia bruta', 'ganancia neta',
    'total ventas', 'total ingresos', 'total inversion', 'resumen del mes',
    'cuadro resumen', 'utilidad neta', 'meta mensual'
];

const normalizeExcelText = (raw) => String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const escapeExcelHtml = (raw) => String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const scoreHeaderCellForField = (normCell, field) => {
    if (!normCell || normCell.length > 42) return 0;
    const synonyms = EXCEL_COL_SYNONYMS[field] || [];
    for (const syn of synonyms) {
        if (normCell === syn) return 10;
    }
    for (const syn of synonyms) {
        if (syn.length >= 4 && (normCell.startsWith(syn + ' ') || normCell.endsWith(' ' + syn) || normCell.includes(' ' + syn + ' '))) {
            // Evitar colisiones como "costo de venta" o "fecha de inicio" vs "fin"
            if (field === 'price' && normCell.includes('costo')) continue;
            if (field === 'cost' && !normCell.includes('costo') && !normCell.includes('proveedor') && !normCell.includes('inversion')) continue;
            if (field === 'endDate' && normCell.includes('inicio')) continue;
            if (field === 'name' && (normCell.includes('perfil') || normCell.includes('proveedor'))) continue;
            return 7;
        }
    }
    return 0;
};

const detectExcelHeaderAndMapping = (aoa) => {
    const maxScan = Math.min(25, aoa.length);
    let best = { headerRowIdx: -1, colMap: {}, score: 0, matchedFields: [] };

    for (let r = 0; r < maxScan; r++) {
        const row = Array.isArray(aoa[r]) ? aoa[r] : [];
        if (row.length === 0) continue;

        const normCells = row.map(c => normalizeExcelText(c));
        const nonEmpty = normCells.filter(Boolean);
        if (nonEmpty.length < 2) continue;

        // Penalizar filas de cuadros resumen superiores ("CLIENTES ACTIVOS", "GANANCIA BRUTA", etc.)
        const joinedRow = nonEmpty.join(' | ');
        const hasSummaryNoise = EXCEL_SUMMARY_NOISE_PHRASES.some(noise => joinedRow.includes(noise));

        const candidates = [];
        normCells.forEach((normCell, colIdx) => {
            if (!normCell) return;
            if (EXCEL_SUMMARY_NOISE_PHRASES.some(noise => normCell.includes(noise))) return;
            Object.keys(EXCEL_COL_SYNONYMS).forEach(field => {
                const pts = scoreHeaderCellForField(normCell, field);
                if (pts > 0) {
                    candidates.push({ field, colIdx, pts });
                }
            });
        });

        candidates.sort((a, b) => b.pts - a.pts);
        const usedCols = new Set();
        const colMap = {};
        let rowScore = 0;

        for (const cand of candidates) {
            if (colMap[cand.field] !== undefined || usedCols.has(cand.colIdx)) continue;
            colMap[cand.field] = cand.colIdx;
            usedCols.add(cand.colIdx);
            rowScore += cand.pts;
        }

        const matchedFields = Object.keys(colMap);
        const hasCoreField = Boolean(
            colMap.name !== undefined ||
            colMap.phone !== undefined ||
            colMap.platform !== undefined ||
            colMap.email !== undefined
        );
        if (hasSummaryNoise && matchedFields.length < 4) continue;
        if (!hasCoreField || matchedFields.length < 2) continue;

        if (rowScore > best.score) {
            best = { headerRowIdx: r, colMap, score: rowScore, matchedFields };
        }
    }

    return best;
};

const formatUtcDateISO = (year, month, day) => {
    if (!year || !month || !day) return '';
    if (month < 1 || month > 12 || day < 1 || day > 31) return '';
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) return '';
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const SPANISH_MONTHS_MAP = {
    ene: 1, enero: 1, jan: 1,
    feb: 2, febrero: 2,
    mar: 3, marzo: 3,
    abr: 4, abril: 4, apr: 4,
    may: 5, mayo: 5,
    jun: 6, junio: 6,
    jul: 7, julio: 7,
    ago: 8, agosto: 8, aug: 8,
    sep: 9, set: 9, sept: 9, septiembre: 9, setiembre: 9,
    oct: 10, octubre: 10,
    nov: 11, noviembre: 11,
    dic: 12, diciembre: 12, dec: 12
};

const parseExcelDateToISO = (rawVal) => {
    if (rawVal === null || rawVal === undefined || rawVal === '') return '';

    if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
        return formatUtcDateISO(rawVal.getUTCFullYear(), rawVal.getUTCMonth() + 1, rawVal.getUTCDate());
    }

    // Serial numérico de Excel (ej. 46127 -> 2026-04-15)
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 25000 && rawVal <= 80000) {
        const wholeDays = Math.floor(rawVal + 1e-6);
        const utcMs = (wholeDays - 25569) * 86400 * 1000;
        const dt = new Date(utcMs);
        return formatUtcDateISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }

    const str = String(rawVal).trim();
    if (!str) return '';

    // Serial numérico guardado como texto ("46127")
    if (/^\d{5}(\.\d+)?$/.test(str)) {
        const serial = parseFloat(str);
        if (serial >= 25000 && serial <= 80000) {
            const utcMs = (Math.floor(serial + 1e-6) - 25569) * 86400 * 1000;
            const dt = new Date(utcMs);
            return formatUtcDateISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
        }
    }

    // YYYY-MM-DD o YYYY/MM/DD (con o sin hora detrás)
    const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\b|T|\s)/);
    if (isoMatch) {
        return formatUtcDateISO(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    }

    // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY o DD/MM/YY
    const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\b|\s)/);
    if (dmyMatch) {
        let p1 = Number(dmyMatch[1]);
        let p2 = Number(dmyMatch[2]);
        let yr = Number(dmyMatch[3]);
        if (yr < 100) yr += yr < 70 ? 2000 : 1900;
        // Por defecto DD/MM/YYYY en LATAM/ES; si p2 > 12 y p1 <= 12, es MM/DD/YYYY
        if (p2 > 12 && p1 <= 12) {
            return formatUtcDateISO(yr, p1, p2);
        }
        return formatUtcDateISO(yr, p2, p1);
    }

    // Fechas con mes en texto: "15-abr-2026", "15 de marzo 2026", "03/feb/26"
    const textMonthMatch = normalizeExcelText(str).match(/^(\d{1,2})\s*(?:de\s+)?([a-z]{3,10})\s*(?:de\s+|del\s+)?(\d{2,4})$/);
    if (textMonthMatch) {
        const day = Number(textMonthMatch[1]);
        const month = SPANISH_MONTHS_MAP[textMonthMatch[2]];
        let yr = Number(textMonthMatch[3]);
        if (yr < 100) yr += yr < 70 ? 2000 : 1900;
        if (month) return formatUtcDateISO(yr, month, day);
    }

    return '';
};

const addOneMonthISO = (isoDate) => {
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    if (!y || !m || !d) return '';
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCMonth(dt.getUTCMonth() + 1);
    return formatUtcDateISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
};

const parseExcelMoney = (rawVal) => {
    if (rawVal === null || rawVal === undefined || rawVal === '') return 0;
    if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        return Math.max(0, Math.round(rawVal * 100) / 100);
    }
    let clean = String(rawVal)
        .replace(/[a-zA-Z$€₡₲₴₵₹₱£¥]/g, '')
        .replace(/S\s*\/\s*\.?/gi, '')
        .replace(/\s+/g, '')
        .trim();
    clean = clean.replace(/^[^0-9-]+|[^0-9]+$/g, '');
    if (!clean) return 0;

    if (clean.includes(',') && clean.includes('.')) {
        if (clean.lastIndexOf(',') > clean.lastIndexOf('.')) {
            clean = clean.replace(/\./g, '').replace(',', '.');
        } else {
            clean = clean.replace(/,/g, '');
        }
    } else if (clean.includes(',')) {
        if (/,\d{1,2}$/.test(clean)) {
            clean = clean.replace(',', '.');
        } else {
            clean = clean.replace(/,/g, '');
        }
    }

    const num = parseFloat(clean);
    return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
};

const KNOWN_INTL_PREFIX_RULES = [
    { code: '51', localLen: [9] },
    { code: '57', localLen: [10] },
    { code: '52', localLen: [10] },
    { code: '54', localLen: [10, 11] },
    { code: '56', localLen: [9] },
    { code: '593', localLen: [9] },
    { code: '591', localLen: [8] },
    { code: '58', localLen: [10] },
    { code: '595', localLen: [9] },
    { code: '598', localLen: [8] },
    { code: '34', localLen: [9] },
    { code: '506', localLen: [8] },
    { code: '507', localLen: [8] },
    { code: '502', localLen: [8] },
    { code: '503', localLen: [8] },
    { code: '504', localLen: [8] },
    { code: '505', localLen: [8] },
    { code: '1', localLen: [10] }
];

const normalizeExcelPhone = (rawVal, defaultDial = '+51') => {
    if (rawVal === null || rawVal === undefined || rawVal === '') return '';
    let str = typeof rawVal === 'number' ? String(Math.trunc(rawVal)) : String(rawVal).trim();
    if (!str) return '';

    // Si trae varios números separados por "/" o "-", quedarnos con el primero válido
    if (str.includes('/')) str = str.split('/')[0].trim();

    const hadPlus = str.startsWith('+');
    let digits = str.replace(/\D/g, '');
    if (!digits || digits.length < 6) return '';

    if (hadPlus) return '+' + digits;
    if (digits.startsWith('00') && digits.length >= 10) {
        return '+' + digits.slice(2);
    }

    const dialDigits = String(defaultDial || '+51').replace(/\D/g, '') || '51';
    if (digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 8) {
        return '+' + digits;
    }

    for (const rule of KNOWN_INTL_PREFIX_RULES) {
        if (digits.startsWith(rule.code)) {
            const restLen = digits.length - rule.code.length;
            if (rule.localLen.includes(restLen)) {
                return '+' + digits;
            }
        }
    }

    // Quitar cero inicial troncal local (ej. 0991234567 en Ecuador)
    if (digits.startsWith('0') && digits.length >= 9) {
        digits = digits.slice(1);
    }

    return `+${dialDigits}${digits}`;
};

const normalizeExcelSaleType = (rawType, profileVal = '') => {
    const norm = normalizeExcelText(rawType);
    if (norm.includes('completa') || norm.includes('full') || norm === 'cuenta') {
        return 'Cuenta Completa';
    }
    if (norm.includes('perfil') || norm.includes('pantalla')) {
        return 'Perfil';
    }
    if (!norm && !String(profileVal || '').trim()) {
        return 'Perfil';
    }
    return 'Perfil';
};

const parseSheetRowsToCandidates = (aoa, sheetName, defaultDial) => {
    const detection = detectExcelHeaderAndMapping(aoa);
    if (detection.headerRowIdx < 0) {
        return { validRows: [], skippedRows: 0, headerRowIdx: -1, matchedFields: [] };
    }

    const { headerRowIdx, colMap, matchedFields } = detection;
    const validRows = [];
    let skippedRows = 0;

    const todayFallback = (() => {
        const d = new Date(Date.now() + 30 * 86400 * 1000);
        return formatUtcDateISO(d.getFullYear(), d.getMonth() + 1, d.getDate());
    })();

    for (let r = headerRowIdx + 1; r < aoa.length; r++) {
        const row = Array.isArray(aoa[r]) ? aoa[r] : [];
        const getVal = (field) => (colMap[field] !== undefined ? row[colMap[field]] : '');

        const rawName = String(getVal('name') ?? '').trim();
        const rawPhone = getVal('phone');
        const rawPlatform = String(getVal('platform') ?? '').trim();
        const rawEmail = String(getVal('email') ?? '').trim();
        const rawPass = String(getVal('password') ?? '').trim();
        const rawProfile = String(getVal('profile') ?? '').trim();
        const rawPin = String(getVal('pin') ?? '').trim();
        const rawType = String(getVal('saleType') ?? '').trim();
        const rawStart = getVal('startDate');
        const rawEnd = getVal('endDate');
        const rawCost = getVal('cost');
        const rawPrice = getVal('price');
        const rawStatus = String(getVal('status') ?? '').trim();
        const rawNotes = String(getVal('notes') ?? '').trim();
        const rawProvider = String(getVal('provider') ?? '').trim();

        // Ignorar filas completamente vacías o filas de totales al pie
        const normName = normalizeExcelText(rawName);
        const normPlat = normalizeExcelText(rawPlatform);
        if (!rawName && !rawPhone && !rawPlatform && !rawEmail) {
            continue;
        }
        if (
            (normName === 'total' || normName === 'totales' || normName === 'subtotal' || normPlat === 'total') &&
            !rawPhone && !rawEmail
        ) {
            skippedRows++;
            continue;
        }

        const phone = normalizeExcelPhone(rawPhone, defaultDial);
        // Requerir al menos (nombre o teléfono) y algún dato real de cliente
        if (!rawName && !phone) {
            skippedRows++;
            continue;
        }

        const startDateISO = parseExcelDateToISO(rawStart);
        let endDateISO = parseExcelDateToISO(rawEnd);
        if (!endDateISO && startDateISO) {
            endDateISO = addOneMonthISO(startDateISO);
        }
        if (!endDateISO) {
            endDateISO = todayFallback;
        }

        const platformClean = rawPlatform || 'Streaming';
        const saleType = normalizeExcelSaleType(rawType, rawProfile);
        const cost = parseExcelMoney(rawCost);
        const price = parseExcelMoney(rawPrice);
        const normStatus = normalizeExcelText(rawStatus);
        const isArchived = normStatus.includes('archivad') || normStatus.includes('cancelad') || normStatus.includes('baja');

        let combinedNotes = rawNotes;
        if (startDateISO && !combinedNotes.includes(startDateISO)) {
            combinedNotes = combinedNotes ? `Inicio: ${startDateISO} | ${combinedNotes}` : `Inicio: ${startDateISO}`;
        }

        validRows.push({
            sheetName,
            name: rawName || 'Cliente Importado',
            phone: phone || `${defaultDial}000000000`,
            hasRealPhone: Boolean(phone),
            platform: platformClean,
            saleType,
            email: rawEmail,
            password: rawPass,
            profile: rawProfile,
            pin: rawPin,
            startDate: startDateISO,
            date: endDateISO,
            cost,
            price,
            providerName: rawProvider,
            statusRaw: rawStatus,
            archived: isArchived,
            notes: combinedNotes
        });
    }

    return { validRows, skippedRows, headerRowIdx, matchedFields };
};

window.openImportExcelModal = () => {
    window.closeModals(false);
    _loadedExcelWorkbook = null;
    _parsedExcelCandidates = [];

    const modal = document.getElementById('importExcelModal');
    const fileInput = document.getElementById('excelFileInput');
    const fileLabel = document.getElementById('excelFileNameLabel');
    const optsRow = document.getElementById('excelOptionsRow');
    const summaryEl = document.getElementById('excelDetectionSummary');
    const previewEl = document.getElementById('excelPreviewContainer');
    const confirmBtn = document.getElementById('btnConfirmImportExcel');
    const dialSelect = document.getElementById('excelDefaultDialCode');

    if (fileInput) fileInput.value = '';
    if (fileLabel) fileLabel.textContent = 'Seleccionar archivo .xlsx, .xls o .csv';
    if (optsRow) optsRow.style.display = 'none';
    if (summaryEl) { summaryEl.style.display = 'none'; summaryEl.innerHTML = ''; }
    if (previewEl) {
        previewEl.innerHTML = `
            <div class="excel-empty-state">
                <i class='bx bx-cloud-upload'></i>
                <p>Sube tu archivo Excel o CSV para ver la vista previa inteligente antes de guardar.</p>
            </div>
        `;
    }
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `<i class='bx bx-check-circle'></i> Confirmar e Importar`;
    }

    if (dialSelect && currentUserData?.country) {
        const mappedDial = EXCEL_COUNTRY_DIAL_MAP[currentUserData.country];
        if (mappedDial && Array.from(dialSelect.options).some(o => o.value === mappedDial)) {
            dialSelect.value = mappedDial;
        }
    }

    if (modal) modal.style.display = 'flex';
};

window.handleExcelFileChange = async (event) => {
    const file = event?.target?.files?.[0];
    if (!file) return;

    if (typeof XLSX === 'undefined') {
        return window.showNotification("❌ La librería de Excel aún está cargando. Intenta en unos segundos.");
    }

    const fileLabel = document.getElementById('excelFileNameLabel');
    if (fileLabel) fileLabel.textContent = `📄 ${file.name}`;

    try {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
        _loadedExcelWorkbook = workbook;

        const sheetNames = workbook.SheetNames || [];
        if (sheetNames.length === 0) {
            return window.showNotification("⚠️ El archivo no contiene hojas legibles.");
        }

        const sheetSelect = document.getElementById('excelSheetSelect');
        const optsRow = document.getElementById('excelOptionsRow');
        const dialCode = document.getElementById('excelDefaultDialCode')?.value || '+51';

        // Analizar rápidamente qué hojas tienen tabla de clientes válida
        const validSheetNames = [];
        sheetNames.forEach(sName => {
            const ws = workbook.Sheets[sName];
            const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
            const res = parseSheetRowsToCandidates(aoa, sName, dialCode);
            if (res.validRows.length > 0) validSheetNames.push({ name: sName, count: res.validRows.length });
        });

        if (sheetSelect) {
            sheetSelect.innerHTML = '';
            sheetNames.forEach(sName => {
                const found = validSheetNames.find(v => v.name === sName);
                const opt = document.createElement('option');
                opt.value = sName;
                opt.textContent = found ? `${sName} (${found.count} fila${found.count === 1 ? '' : 's'})` : `${sName}`;
                sheetSelect.appendChild(opt);
            });
            if (validSheetNames.length > 1) {
                const allOpt = document.createElement('option');
                allOpt.value = '__ALL_VALID_SHEETS__';
                const totalAll = validSheetNames.reduce((acc, s) => acc + s.count, 0);
                allOpt.textContent = `📚 Todas las hojas con clientes (${totalAll} filas)`;
                sheetSelect.appendChild(allOpt);
            }
            // Seleccionar por defecto la última hoja con clientes (útil en libros ENERO..ABRIL)
            if (validSheetNames.length > 0) {
                sheetSelect.value = validSheetNames[validSheetNames.length - 1].name;
            } else {
                sheetSelect.value = sheetNames[0];
            }
        }

        if (optsRow) optsRow.style.display = 'grid';
        window.onExcelSheetChange();
    } catch (err) {
        console.error("Error leyendo archivo Excel/CSV:", err);
        window.showNotification("❌ No se pudo leer el archivo: " + err.message);
    }
};

window.onExcelSheetChange = () => {
    if (!_loadedExcelWorkbook || typeof XLSX === 'undefined') return;

    const selectedSheet = document.getElementById('excelSheetSelect')?.value;
    const defaultDial = document.getElementById('excelDefaultDialCode')?.value || '+51';
    const summaryEl = document.getElementById('excelDetectionSummary');
    const previewEl = document.getElementById('excelPreviewContainer');
    const confirmBtn = document.getElementById('btnConfirmImportExcel');

    let combinedValid = [];
    let totalSkipped = 0;
    let headerInfoLabel = '';
    const allMatchedFields = new Set();

    if (selectedSheet === '__ALL_VALID_SHEETS__') {
        (_loadedExcelWorkbook.SheetNames || []).forEach(sName => {
            const ws = _loadedExcelWorkbook.Sheets[sName];
            const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
            const res = parseSheetRowsToCandidates(aoa, sName, defaultDial);
            if (res.validRows.length > 0) {
                combinedValid = combinedValid.concat(res.validRows);
                totalSkipped += res.skippedRows;
                res.matchedFields.forEach(f => allMatchedFields.add(f));
            }
        });
        headerInfoLabel = 'Múltiples hojas';
    } else {
        const ws = _loadedExcelWorkbook.Sheets[selectedSheet];
        if (!ws) return;
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
        const res = parseSheetRowsToCandidates(aoa, selectedSheet, defaultDial);
        combinedValid = res.validRows;
        totalSkipped = res.skippedRows;
        headerInfoLabel = res.headerRowIdx >= 0 ? `Encabezado en fila #${res.headerRowIdx + 1}` : 'Sin encabezado reconocido';
        res.matchedFields.forEach(f => allMatchedFields.add(f));
    }

    _parsedExcelCandidates = combinedValid;

    const fieldLabels = {
        name: 'Cliente', phone: 'WhatsApp', platform: 'Servicio', saleType: 'Tipo',
        email: 'Correo', password: 'Clave', profile: 'Perfil', pin: 'PIN',
        startDate: 'Inicio', endDate: 'Vencimiento', cost: 'Costo', price: 'Precio',
        status: 'Estado', notes: 'Notas'
    };
    const detectedTagsHtml = Array.from(allMatchedFields)
        .filter(f => fieldLabels[f])
        .map(f => `<span class="excel-badge is-muted">${fieldLabels[f]} ✓</span>`)
        .join('');

    if (summaryEl) {
        summaryEl.style.display = 'flex';
        summaryEl.innerHTML = `
            <span class="excel-badge is-ok"><i class='bx bx-check-circle'></i> ${combinedValid.length} fila(s) válida(s)</span>
            <span class="excel-badge is-info"><i class='bx bx-table'></i> ${escapeExcelHtml(headerInfoLabel)}</span>
            ${totalSkipped > 0 ? `<span class="excel-badge is-muted">${totalSkipped} omitida(s)</span>` : ''}
            ${detectedTagsHtml}
        `;
    }

    if (combinedValid.length === 0) {
        if (previewEl) {
            previewEl.innerHTML = `
                <div class="excel-empty-state">
                    <i class='bx bx-info-circle' style="color: var(--mac-orange);"></i>
                    <p>No se detectaron filas de clientes válidas en esta hoja. Prueba eligiendo otra hoja arriba.</p>
                </div>
            `;
        }
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.innerHTML = `<i class='bx bx-check-circle'></i> Confirmar e Importar`;
        }
        return;
    }

    const previewSlice = combinedValid.slice(0, 60);
    const rowsHtml = previewSlice.map((item, idx) => {
        const credsSummary = [
            item.email ? `📧 ${escapeExcelHtml(item.email)}` : '',
            item.profile ? `👤 ${escapeExcelHtml(item.profile)}` : '',
            item.pin ? `📌 ${escapeExcelHtml(item.pin)}` : ''
        ].filter(Boolean).join(' · ') || '<span style="color:var(--mac-text-secondary);">-</span>';

        return `
            <tr>
                <td style="color:var(--mac-text-secondary); font-weight:700;">${idx + 1}</td>
                <td><strong>${escapeExcelHtml(item.name)}</strong></td>
                <td>${escapeExcelHtml(item.phone)}</td>
                <td><span style="color:var(--mac-blue); font-weight:700;">${escapeExcelHtml(item.platform)}</span> <small style="color:var(--mac-text-secondary);">(${escapeExcelHtml(item.saleType)})</small></td>
                <td><strong>${escapeExcelHtml(item.date)}</strong></td>
                <td>${globalCurrency}${item.price.toFixed(2)} <small style="color:var(--mac-text-secondary);">(Costo: ${globalCurrency}${item.cost.toFixed(2)})</small></td>
                <td>${credsSummary}</td>
            </tr>
        `;
    }).join('');

    const moreNote = combinedValid.length > previewSlice.length
        ? `<div style="padding: 8px 12px; font-size: 11.5px; color: var(--mac-text-secondary); text-align: center; border-top: 1px solid var(--mac-border);">Mostrando las primeras ${previewSlice.length} de ${combinedValid.length} filas válidas. Todas se importarán al confirmar.</div>`
        : '';

    if (previewEl) {
        previewEl.innerHTML = `
            <table class="excel-preview-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Cliente</th>
                        <th>WhatsApp</th>
                        <th>Servicio / Tipo</th>
                        <th>Vencimiento</th>
                        <th>Venta / Costo</th>
                        <th>Credenciales</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
            ${moreNote}
        `;
    }

    if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = `<i class='bx bx-check-circle'></i> Importar ${combinedValid.length} Cliente${combinedValid.length === 1 ? '' : 's'}`;
    }
};

window.confirmImportExcel = async () => {
    if (window.checkDemo && window.checkDemo()) return;
    if (!currentUser || !currentUser.uid) return window.showNotification("⚠️ Inicia sesión primero.");
    if (!Array.isArray(_parsedExcelCandidates) || _parsedExcelCandidates.length === 0) {
        return window.showNotification("⚠️ No hay filas válidas para importar.");
    }

    const totalToImport = _parsedExcelCandidates.length;
    const plan = String(currentUserData?.plan_actual || 'demo').toLowerCase();
    const limitePermitido = currentUserData?.limite_clientes || (plan === 'basico' ? 100 : 20);

    if (!window.isUserAdmin() && plan !== 'pro' && plan !== 'vip' && plan !== 'elite') {
        if (clients.length + totalToImport > limitePermitido) {
            const disponibles = Math.max(0, limitePermitido - clients.length);
            Swal.fire({
                icon: 'warning',
                title: 'Límite de Plan Superado',
                html: `Tu plan <b>${plan.toUpperCase()}</b> permite hasta <b>${limitePermitido}</b> clientes (tienes ${clients.length} registrados y el archivo intenta agregar ${totalToImport}; cupos libres: <b>${disponibles}</b>).<br><br>Sube al <b>Plan PRO</b> para importar clientes ilimitados.`,
                confirmButtonText: '💎 Ver Plan PRO',
                showCancelButton: true,
                cancelButtonText: 'Cerrar',
                confirmButtonColor: '#007AFF',
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            }).then(res => {
                if (res.isConfirmed && typeof window.openPublicPlanesView === 'function') {
                    window.closeModals();
                    window.openPublicPlanesView();
                }
            });
            return;
        }
    }

    const confirmBtn = document.getElementById('btnConfirmImportExcel');
    const origHtml = confirmBtn ? confirmBtn.innerHTML : '';
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `⏳ Importando ${totalToImport} cliente(s)...`;
    }

    try {
        // Mapa rápido por teléfono para reutilizar portalCode y color del mismo cliente
        const phoneMetaMap = {};
        clients.forEach(c => {
            const digits = String(c.phone || '').replace(/\D/g, '');
            if (digits && !phoneMetaMap[digits]) {
                phoneMetaMap[digits] = {
                    portalCode: c.portalCode || Math.random().toString(36).substring(2, 6).toUpperCase(),
                    color: c.color || macPalette[Math.floor(Math.random() * macPalette.length)]
                };
            }
        });

        const docsToWrite = _parsedExcelCandidates.map(item => {
            const digits = String(item.phone || '').replace(/\D/g, '');
            if (digits && !phoneMetaMap[digits]) {
                phoneMetaMap[digits] = {
                    portalCode: Math.random().toString(36).substring(2, 6).toUpperCase(),
                    color: macPalette[Math.floor(Math.random() * macPalette.length)]
                };
            }
            const meta = (digits && phoneMetaMap[digits]) || {
                portalCode: Math.random().toString(36).substring(2, 6).toUpperCase(),
                color: macPalette[Math.floor(Math.random() * macPalette.length)]
            };

            const platList = String(item.platform || 'Streaming')
                .split(/[,+/]/)
                .map(s => s.trim())
                .filter(Boolean);
            const primaryPlat = platList[0] || item.platform || 'Streaming';

            const accEntry = {
                email: item.email || '',
                password: item.password || '',
                profile: item.profile || '',
                pin: item.pin || '',
                units: 1,
                months: 1,
                deviceName: '',
                deviceType: '',
                saleType: item.saleType || 'Perfil',
                inventoryId: null
            };
            const rowMultiAcc = {};
            (platList.length > 0 ? platList : [primaryPlat]).forEach(p => {
                rowMultiAcc[p] = { ...accEntry };
            });

            return {
                userId: currentUser.uid,
                name: item.name,
                platform: (platList.length > 0 ? platList : [primaryPlat]).join(', '),
                phone: item.phone,
                date: item.date,
                cost: item.cost,
                providerName: item.providerName || '',
                price: item.price,
                multiAccounts: rowMultiAcc,
                accountSaleType: accEntry.saleType,
                accountEmail: accEntry.email,
                accountPassword: accEntry.password,
                accountProfile: accEntry.profile,
                accountPin: accEntry.pin,
                accountUnits: 1,
                accountMonths: 1,
                linkedMasterId: null,
                accountDeviceName: '',
                accountDeviceType: '',
                portalCode: meta.portalCode,
                color: meta.color,
                notes: item.notes || '',
                archived: Boolean(item.archived)
            };
        });

        // Escritura rápida por lotes (máx 400 por batch de Firestore)
        const CHUNK_SIZE = 400;
        for (let i = 0; i < docsToWrite.length; i += CHUNK_SIZE) {
            const slice = docsToWrite.slice(i, i + CHUNK_SIZE);
            const batch = writeBatch(db);
            slice.forEach(docPayload => {
                const refDoc = doc(collection(db, "clients"));
                batch.set(refDoc, docPayload);
            });
            await batch.commit();
        }

        if (typeof window.playAgcSound === 'function') {
            window.playAgcSound('save');
        }
        window.closeModals();
        await loadUserClients();
        if (document.getElementById('statsPanel')) window.toggleStats(true);
        window.showNotification(`✅ ¡${docsToWrite.length} cliente(s) importados exitosamente!`);
    } catch (err) {
        console.error("Error importando Excel en Firestore:", err);
        window.showNotification("❌ Error al guardar importación: " + err.message);
    } finally {
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = origHtml || `<i class='bx bx-check-circle'></i> Confirmar e Importar`;
        }
    }
};

/* =========================================================
   🛡️ MOTOR PERSONALIZABLE DE CÓDIGOS IMAP + VISTA ?codigos=
   ========================================================= */
const DEFAULT_BLOCKED_CODE_PHRASES = 'cambiar contraseña, restablecer, password reset, cambiar correo, actualizar email, passwort';
const DEFAULT_BLOCKED_LINK_PHRASES = 'cambiar correo, actualizar email, email change';

let _tempImapMailboxes = [];
let _editingMailboxIndex = -1;
let _editingMailboxBackup = null;
let _editingMailboxIsNew = false;

let _tempCodeRules = [];
let _editingRuleIndex = -1;
let _editingRuleBackup = null;
let _editingRuleIsNew = false;

let _tempCodeEmailBindings = [];
let _editingBindingIndex = -1;
let _editingBindingBackup = null;
let _editingBindingIsNew = false;
let _activeImapEngineTab = 'imapTabEnlace';
let _publicCodesSellerData = null;
let _selectedPublicRuleId = '';

const escapeCodeUiHtml = (raw) => String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Normalización exacta de correos: minúsculas + trim, y en @gmail.com/@googlemail.com ignora puntos y sufijos +...
const normalizeEmailForMatch = (emailRaw) => {
    const clean = String(emailRaw || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) return clean;
    const atIdx = clean.lastIndexOf('@');
    let local = clean.slice(0, atIdx).trim();
    let domain = clean.slice(atIdx + 1).trim();
    if (domain === 'googlemail.com') domain = 'gmail.com';
    if (domain === 'gmail.com' && local) {
        local = local.split('+')[0].replace(/\./g, '');
    }
    return `${local}@${domain}`;
};
window.normalizeEmailForMatch = normalizeEmailForMatch;

const normalizeBindingPattern = (raw) => String(raw || '').trim().toLowerCase().replace(/^\*@/, '@');

const isDomainBindingPattern = (raw) => {
    const p = normalizeBindingPattern(raw);
    return /^@[a-z0-9.-]+\.[a-z]{2,}$/i.test(p);
};

const isValidEmailOrDomainPattern = (raw) => {
    const p = normalizeBindingPattern(raw);
    if (!p) return false;
    if (p.startsWith('@')) return isDomainBindingPattern(p);
    return /^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(p);
};

const matchesEmailOrDomainBinding = (targetEmail, bindingPattern) => {
    const cleanTarget = String(targetEmail || '').trim().toLowerCase();
    if (!cleanTarget || !cleanTarget.includes('@') || cleanTarget.startsWith('@')) return false;
    const pat = normalizeBindingPattern(bindingPattern);
    if (!pat) return false;
    if (pat.startsWith('@')) {
        const targetDomain = '@' + cleanTarget.slice(cleanTarget.lastIndexOf('@') + 1);
        return targetDomain === pat;
    }
    return cleanTarget === pat || normalizeEmailForMatch(cleanTarget) === normalizeEmailForMatch(pat);
};

// Migra automáticamente imapEmail/imapPassword/imapHost antiguos al primer buzón de imapMailboxes
const extractMigratedImapMailboxes = (sellerObj, maskSecrets = false) => {
    const rawList = Array.isArray(sellerObj?.imapMailboxes) ? sellerObj.imapMailboxes : [];
    const result = [];
    const pushMbox = (m, idx) => {
        const cleanMail = String(m?.email || '').trim().toLowerCase();
        if (!cleanMail || !cleanMail.includes('@') || cleanMail.startsWith('@')) return;
        if (result.some(x => normalizeEmailForMatch(x.email) === normalizeEmailForMatch(cleanMail))) return;
        const rawPass = String(m?.appPassword || m?.password || '').trim();
        result.push({
            id: String(m?.id || `mbox_${idx}_${cleanMail.replace(/[^a-z0-9]/g, '').slice(0, 12)}`),
            email: cleanMail,
            appPassword: maskSecrets ? (rawPass ? 'demo xxxx xxxx xxxx' : '') : rawPass,
            imapHost: String(m?.imapHost || m?.host || '').trim()
        });
    };

    rawList.forEach((m, i) => pushMbox(m, i));

    // Migración automática de campos legacy globales (imapEmail / imapPassword / imapHost)
    const legacyMail = String(sellerObj?.imapEmail || '').trim().toLowerCase();
    if (legacyMail && legacyMail.includes('@')) {
        pushMbox({
            id: 'mbox_primary',
            email: legacyMail,
            appPassword: sellerObj?.imapPassword || '',
            imapHost: sellerObj?.imapHost || ''
        }, result.length);
    }

    // Si algún binding antiguo tenía appPassword propia guardada antes de Multi-Buzón, migrarla también
    (Array.isArray(sellerObj?.codeEmailBindings) ? sellerObj.codeEmailBindings : []).forEach((b, idx) => {
        const bMail = String(b?.email || '').trim().toLowerCase();
        const bPass = String(b?.appPassword || '').trim();
        if (bMail && !bMail.startsWith('@') && bMail.includes('@') && bPass) {
            pushMbox({
                id: `mbox_legacy_bind_${idx}`,
                email: bMail,
                appPassword: bPass,
                imapHost: b?.imapHost || ''
            }, result.length);
        }
    });

    return result;
};

const canonicalPlatformKey = (platRaw) => {
    const baseRaw = getBasePlatformName(platRaw);
    const s = String(baseRaw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s*\(.*?\)\s*/g, ' ')
        .replace(/[+]/g, ' plus ')
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    if (!s) return '';
    if (/\b(prime|amazon)\b/.test(s)) return 'prime_video';
    if (/\bnetflix\b/.test(s)) return 'netflix';
    if (/\bdisney\b/.test(s)) return 'disney_plus';
    if (/\b(hbo|max)\b/.test(s)) return 'hbo_max';
    if (/\bspotify\b/.test(s)) return 'spotify';
    if (/\byoutube\b/.test(s)) return 'youtube';
    if (/\bcrunchyroll\b/.test(s)) return 'crunchyroll';
    if (/\bparamount\b/.test(s)) return 'paramount';
    if (/\bapple\b/.test(s)) return 'apple_tv';
    if (/\b(chatgpt|openai)\b/.test(s)) return 'chatgpt';
    if (/\bcanva\b/.test(s)) return 'canva';
    if (/\bcapcut\b/.test(s)) return 'capcut';
    if (/\b(directv|dgo)\b/.test(s)) return 'directv';
    return s;
};

const platformsMatchForBinding = (platA, platB) => {
    const keyA = canonicalPlatformKey(platA);
    const keyB = canonicalPlatformKey(platB);
    if (!keyA || !keyB) return false;
    return keyA === keyB || keyA.includes(keyB) || keyB.includes(keyA);
};
window.platformsMatchForBinding = platformsMatchForBinding;

const isBindingAllPlatforms = (b) => {
    if (!b) return false;
    if (b.allPlatforms === true) return true;
    const plats = Array.isArray(b.platforms) ? b.platforms : [];
    return plats.some(p => ['__all__', '*', 'all', 'todas', 'todas las plataformas'].includes(String(p || '').trim().toLowerCase()));
};

const doesBindingAuthorizePlatform = (b, targetPlatform = '') => {
    if (!b || !isValidEmailOrDomainPattern(b.email)) return false;
    if (isBindingAllPlatforms(b)) return true;
    const rawPlats = (Array.isArray(b.platforms) ? b.platforms : [])
        .map(p => String(p || '').trim())
        .filter(p => p && p !== '__all__' && p !== '*');
    if (rawPlats.length === 0) return false;
    const cleanTarget = String(targetPlatform || '').trim();
    const baseTarget = getBasePlatformName(cleanTarget);
    if (!cleanTarget && !baseTarget) return true;
    return rawPlats.some(bp =>
        platformsMatchForBinding(bp, cleanTarget) ||
        (baseTarget && platformsMatchForBinding(getBasePlatformName(bp), baseTarget))
    );
};

// Verifica si existen vinculaciones (correo o @dominio) para la plataforma elegida (con fallback a plataforma base)
const validateEmailAgainstSellerBindings = (sellerObj, targetEmail, targetPlatform = '') => {
    const rawBindings = Array.isArray(sellerObj?.codeEmailBindings) ? sellerObj.codeEmailBindings : [];
    const baseTargetPlatform = getBasePlatformName(targetPlatform) || String(targetPlatform || '').trim();
    const bindingsForPlatform = rawBindings.filter(b =>
        doesBindingAuthorizePlatform(b, targetPlatform) ||
        (baseTargetPlatform && doesBindingAuthorizePlatform(b, baseTargetPlatform))
    );

    // Si NO hay vinculaciones configuradas para esta plataforma (ni "__all__"), permitir consulta libre en los buzones configurados
    if (bindingsForPlatform.length === 0) {
        return { allowed: true, binding: null };
    }

    // Priorizar coincidencia exacta/Gmail sobre coincidencia por @dominio
    const emailMatches = bindingsForPlatform.filter(b => !normalizeBindingPattern(b.email).startsWith('@') && matchesEmailOrDomainBinding(targetEmail, b.email));
    const domainMatches = bindingsForPlatform.filter(b => normalizeBindingPattern(b.email).startsWith('@') && matchesEmailOrDomainBinding(targetEmail, b.email));
    const matchedBinding = emailMatches[0] || domainMatches[0] || null;

    if (!matchedBinding) {
        return {
            allowed: false,
            message: `⚠️ El correo "${String(targetEmail || '').trim()}" no está vinculado a ${baseTargetPlatform || 'esta plataforma'}. Verifica el correo de tu cuenta o selecciona la plataforma correcta.`
        };
    }

    return { allowed: true, binding: matchedBinding };
};

// Solo reglas guardadas por el distribuidor (sin plantillas base impuestas)
const getEffectiveSellerCodeRules = (sellerObj) => {
    return Array.isArray(sellerObj?.codeRules)
        ? sellerObj.codeRules.filter(r => r && String(r.plataforma || '').trim() !== '')
        : [];
};

// Logo/ícono según plataforma reconocida; bx-globe global si no se reconoce
const PLATFORM_BRAND_META = [
    { test: /prime|amazon/i, icon: 'bx bxl-amazon', color: '#00A8E1', sender: 'amazon' },
    { test: /netflix/i, icon: 'bx bxs-movie-play', color: '#E50914', sender: 'netflix.com' },
    { test: /disney/i, icon: 'bx bxs-magic-wand', color: '#2D5BFF', sender: 'disney' },
    { test: /\bhbo\b|\bmax\b/i, icon: 'bx bxs-film', color: '#7B3FE4', sender: 'max.com' },
    { test: /spotify/i, icon: 'bx bxl-spotify', color: '#1DB954', sender: 'spotify' },
    { test: /youtube/i, icon: 'bx bxl-youtube', color: '#FF0000', sender: 'youtube' },
    { test: /apple/i, icon: 'bx bxl-apple', color: '#8E8E93', sender: 'apple' },
    { test: /crunchyroll/i, icon: 'bx bx-play-circle', color: '#F47521', sender: 'crunchyroll' },
    { test: /paramount/i, icon: 'bx bxs-star', color: '#0064FF', sender: 'paramount' },
    { test: /canva/i, icon: 'bx bxs-palette', color: '#00C4CC', sender: 'canva' },
    { test: /chatgpt|openai/i, icon: 'bx bx-bot', color: '#10A37F', sender: 'openai' }
];
const GLOBAL_PLATFORM_META = { icon: 'bx bx-globe', color: '#8E8E93', sender: '' };

const getPlatformBrandMeta = (platRaw) => {
    const p = getBasePlatformName(platRaw) || String(platRaw || '').trim();
    if (!p) return GLOBAL_PLATFORM_META;
    return PLATFORM_BRAND_META.find(m => m.test.test(p)) || GLOBAL_PLATFORM_META;
};
const getPlatformIconClass = (platRaw) => getPlatformBrandMeta(platRaw).icon;
const getPlatformColor = (platRaw) => getPlatformBrandMeta(platRaw).color;

// Plataformas que el usuario realmente tiene en su perfil (servicios) y catálogo
const getUserPlatformOptions = () => {
    const names = [];
    const pushName = (raw) => {
        const base = typeof raw === 'string' ? raw : (raw && raw.name) || '';
        const clean = String(base).replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
        if (!clean) return;
        if (!names.some(n => n.toLowerCase() === clean.toLowerCase())) names.push(clean);
    };
    const custom = (Array.isArray(currentUserData?.customServices) && currentUserData.customServices.length > 0)
        ? currentUserData.customServices
        : DEFAULT_SERVICES;
    custom.forEach(pushName);
    (Array.isArray(currentUserData?.storeCatalog) ? currentUserData.storeCatalog : []).forEach(item => {
        if (item && item.type !== 'Combo') pushName(item.platform);
    });
    (Array.isArray(_tempCodeRules) && _tempCodeRules.length > 0 ? _tempCodeRules : (currentUserData?.codeRules || [])).forEach(r => {
        if (r && r.plataforma) pushName(r.plataforma);
    });
    return names;
};

window.switchImapEngineTab = (tabId, tabEl = null) => {
    const validTabs = ['imapTabEnlace', 'imapTabBuzones', 'imapTabVinculacion', 'imapTabReglas'];
    const targetTabId = validTabs.includes(tabId) ? tabId : 'imapTabEnlace';
    _activeImapEngineTab = targetTabId;

    document.querySelectorAll('#accessManagerSection .imap-engine-tab-pane').forEach(pane => {
        pane.style.display = pane.id === targetTabId ? 'block' : 'none';
    });

    document.querySelectorAll('#imapEngineTabsBar .chrome-tab').forEach(btn => {
        const isMatch = tabEl ? (btn === tabEl) : (btn.getAttribute('data-imap-tab') === targetTabId);
        btn.classList.toggle('active', isMatch);
    });

    const sharedSaveWrap = document.getElementById('imapSharedSaveWrap');
    if (sharedSaveWrap) {
        sharedSaveWrap.style.display = targetTabId === 'imapTabEnlace' ? 'none' : 'block';
    }
};

window.initImapEnginePanel = () => {
    if (!currentUserData) return;
    const isDemo = window.isDemoMode === true;
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };

    const demoNotice = document.getElementById('imapDemoNotice');
    if (demoNotice) demoNotice.style.display = isDemo ? 'flex' : 'none';

    setVal('imapWindowMinutesInput', String(currentUserData.imapWindowMinutes || 15));
    setVal('publicCodesUrlInput', window.getCodesUrl());

    window.initImapMailboxesEditor();
    window.initCodeEmailBindingsEditor();
    window.initCodeRulesEditor();
    window.switchImapEngineTab(_activeImapEngineTab || 'imapTabEnlace');
};

const serializeCleanImapMailboxes = (list) => {
    return (Array.isArray(list) ? list : [])
        .filter(m => {
            const em = String(m?.email || '').trim().toLowerCase();
            return em && em.includes('@') && !em.startsWith('@');
        })
        .map((m, i) => ({
            id: String(m.id || `mbox_${Date.now()}_${i}`).trim(),
            email: String(m.email || '').trim().toLowerCase(),
            appPassword: String(m.appPassword || '').trim(),
            imapHost: String(m.imapHost || '').trim()
        }));
};

const persistImapMailboxesQuietly = async () => {
    if (window.isDemoMode === true || !currentUser || !currentUser.uid) return;
    try {
        const cleanMailboxes = serializeCleanImapMailboxes(_tempImapMailboxes);
        const primary = cleanMailboxes[0] || { email: '', appPassword: '', imapHost: '' };
        const patch = {
            imapMailboxes: cleanMailboxes,
            imapEmail: primary.email,
            imapPassword: primary.appPassword,
            imapHost: primary.imapHost
        };
        await updateDoc(doc(db, "users", currentUser.uid), patch);
        if (currentUserData) Object.assign(currentUserData, patch);
    } catch (err) {
        console.error("Error guardando buzones receptores IMAP:", err);
    }
};

window.onImapWindowMinutesChange = async (val) => {
    if (window.isDemoMode === true || !currentUser || !currentUser.uid) return;
    const mins = Math.min(30, Math.max(5, parseInt(val, 10) || 15));
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { imapWindowMinutes: mins });
        if (currentUserData) currentUserData.imapWindowMinutes = mins;
    } catch (_) { }
};

window.initImapMailboxesEditor = () => {
    const isDemo = window.isDemoMode === true;
    _editingMailboxIndex = -1;
    _editingMailboxBackup = null;
    _editingMailboxIsNew = false;
    _tempImapMailboxes = extractMigratedImapMailboxes(currentUserData, isDemo);
    window.renderImapMailboxesEditor();
};

window.renderImapMailboxesEditor = () => {
    const container = document.getElementById('imapMailboxesListContainer');
    if (!container) return;

    if (!Array.isArray(_tempImapMailboxes) || _tempImapMailboxes.length === 0) {
        container.innerHTML = `<p class="code-rule-locked-hint" style="text-align:center; margin:0;">Aún no has registrado buzones receptores IMAP. Pulsa <b>+ Agregar Buzón</b> para añadir tu correo matriz y su clave de 16 dígitos.</p>`;
        return;
    }

    container.innerHTML = _tempImapMailboxes.map((mbox, idx) => {
        const isEditing = _editingMailboxIndex === idx;
        if (!isEditing) {
            const cleanNoSpaces = String(mbox.appPassword || '').replace(/\s+/g, '');
            const hasPass = cleanNoSpaces.length > 0;
            const last4 = cleanNoSpaces.length >= 4 ? cleanNoSpaces.slice(-4) : '••••';
            const passBadge = hasPass
                ? `<span class="code-binding-pwd-badge is-custom"><i class='bx bx-key'></i> Clave 16 díg. (••••${escapeCodeUiHtml(last4)})</span>`
                : `<span class="code-binding-pwd-badge is-shared" style="color:var(--mac-orange); border-color:rgba(255,149,0,0.4);"><i class='bx bx-error'></i> Falta clave 16 díg.</span>`;
            const hostLabel = mbox.imapHost ? mbox.imapHost : 'Automático (IMAP)';

            return `
            <div class="code-binding-compact-row">
                <div class="code-binding-compact-info">
                    <div class="code-binding-compact-primary">
                        <span class="code-binding-email-text"><i class='bx bx-inbox'></i> ${escapeCodeUiHtml(mbox.email)}</span>
                        ${passBadge}
                        <span class="code-binding-pwd-badge is-shared"><i class='bx bx-server'></i> ${escapeCodeUiHtml(hostLabel)}</span>
                    </div>
                </div>
                <div class="code-binding-compact-actions">
                    <button type="button" class="action-btn code-binding-btn-edit" onclick="window.openImapMailboxEditor(${idx})">
                        <i class='bx bx-edit-alt'></i> Editar
                    </button>
                    <button type="button" class="action-btn btn-del code-binding-btn-del" onclick="window.deleteImapMailbox(${idx})">
                        <i class='bx bx-trash'></i> Borrar
                    </button>
                </div>
            </div>`;
        }

        const pwdId = `mboxPassInput_${idx}`;
        return `
        <div class="code-binding-editor-panel">
            <div class="code-binding-editor-header">
                <span><i class='bx ${_editingMailboxIsNew ? 'bx-plus-circle' : 'bx-edit-alt'}'></i> ${_editingMailboxIsNew ? 'Nuevo Buzón Receptor IMAP' : 'Editando Buzón Receptor IMAP'}</span>
            </div>
            <div class="code-mailbox-editor-grid">
                <div class="imap-field">
                    <label for="mboxEmailInput_${idx}">Correo Receptor real:</label>
                    <input type="text" inputmode="email" id="mboxEmailInput_${idx}" name="agc_mbox_email_${idx}" class="imap-input"
                        value="${escapeCodeUiHtml(mbox.email)}" placeholder="tucorreo@gmail.com"
                        autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                        data-lpignore="true" data-form-type="other"
                        oninput="window.updateImapMailboxField(${idx}, 'email', this.value)">
                </div>
                <div class="imap-field">
                    <label for="${pwdId}" class="imap-label-with-help">
                        <span>Contraseña de Aplicación (16 dígitos):</span>
                        <button type="button" class="imap-help-btn" onclick="window.showImapHelpModal('gmail16')" title="¿Cómo obtengo los 16 dígitos?">?</button>
                    </label>
                    <div class="pwd-wrapper" style="margin: 0;">
                        <input type="text" id="${pwdId}" name="agc_mbox_secret_${idx}"
                            class="imap-input masked-secret-input" value="${escapeCodeUiHtml(mbox.appPassword || '')}"
                            placeholder="Ej: abcd efgh ijkl mnop"
                            autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                            data-lpignore="true" data-form-type="other" style="margin: 0;"
                            oninput="window.updateImapMailboxField(${idx}, 'appPassword', this.value)">
                        <button type="button" class="pwd-toggle" onclick="window.togglePassword('${pwdId}', this)" aria-label="Mostrar contraseña IMAP"><i class='bx bx-show'></i></button>
                    </div>
                </div>
                <div class="imap-field">
                    <label for="mboxHostInput_${idx}" class="imap-label-with-help">
                        <span>Servidor IMAP (Opcional):</span>
                        <button type="button" class="imap-help-btn" onclick="window.showImapHelpModal('server')" title="¿Qué servidor IMAP uso?">?</button>
                    </label>
                    <input type="text" id="mboxHostInput_${idx}" name="agc_mbox_host_${idx}" class="imap-input"
                        value="${escapeCodeUiHtml(mbox.imapHost || '')}" placeholder="Automático (imap.gmail.com)"
                        autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                        data-lpignore="true" data-form-type="other"
                        oninput="window.updateImapMailboxField(${idx}, 'imapHost', this.value)">
                </div>
            </div>
            <div class="code-binding-editor-actions">
                <button type="button" class="btn-secondary" onclick="window.cancelImapMailboxEdit(${idx})">Cancelar</button>
                <button type="button" class="btn-primary" onclick="window.saveImapMailboxRow(${idx})"><i class='bx bx-check'></i> Guardar Buzón</button>
            </div>
        </div>`;
    }).join('');
};

window.addNewImapMailbox = () => {
    window.switchImapEngineTab('imapTabBuzones');
    if (_editingMailboxIndex >= 0 && _tempImapMailboxes[_editingMailboxIndex]) {
        const cur = _tempImapMailboxes[_editingMailboxIndex];
        if (!String(cur.email || '').trim()) {
            document.getElementById(`mboxEmailInput_${_editingMailboxIndex}`)?.focus();
            return;
        }
    }
    _tempImapMailboxes.push({
        id: 'mbox_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        email: '',
        appPassword: '',
        imapHost: ''
    });
    _editingMailboxIndex = _tempImapMailboxes.length - 1;
    _editingMailboxBackup = null;
    _editingMailboxIsNew = true;
    window.renderImapMailboxesEditor();
    setTimeout(() => document.getElementById(`mboxEmailInput_${_editingMailboxIndex}`)?.focus(), 40);
};

window.openImapMailboxEditor = (index) => {
    if (index < 0 || index >= _tempImapMailboxes.length) return;
    if (_editingMailboxIndex >= 0 && _editingMailboxIndex !== index) {
        if (_editingMailboxIsNew && !String(_tempImapMailboxes[_editingMailboxIndex]?.email || '').trim()) {
            _tempImapMailboxes.splice(_editingMailboxIndex, 1);
            if (index > _editingMailboxIndex) index--;
        } else if (_editingMailboxBackup && _tempImapMailboxes[_editingMailboxIndex]) {
            _tempImapMailboxes[_editingMailboxIndex] = JSON.parse(JSON.stringify(_editingMailboxBackup));
        }
    }
    _editingMailboxIndex = index;
    _editingMailboxBackup = JSON.parse(JSON.stringify(_tempImapMailboxes[index]));
    _editingMailboxIsNew = false;
    window.renderImapMailboxesEditor();
};

window.cancelImapMailboxEdit = (index) => {
    if (index < 0 || index >= _tempImapMailboxes.length) return;
    if (_editingMailboxIsNew) {
        _tempImapMailboxes.splice(index, 1);
    } else if (_editingMailboxBackup) {
        _tempImapMailboxes[index] = JSON.parse(JSON.stringify(_editingMailboxBackup));
    }
    _editingMailboxIndex = -1;
    _editingMailboxBackup = null;
    _editingMailboxIsNew = false;
    window.renderImapMailboxesEditor();
};

window.updateImapMailboxField = (index, field, value) => {
    if (!_tempImapMailboxes[index]) return;
    _tempImapMailboxes[index][field] = String(value || '');
};

window.saveImapMailboxRow = async (index) => {
    const m = _tempImapMailboxes[index];
    if (!m) return;
    const cleanMail = String(m.email || '').trim().toLowerCase();
    if (!cleanMail || !cleanMail.includes('@') || cleanMail.startsWith('@')) {
        document.getElementById(`mboxEmailInput_${index}`)?.focus();
        return window.showNotification("⚠️ Escribe un correo receptor real válido (ej: tucorreo@gmail.com).");
    }
    if (!String(m.appPassword || '').trim()) {
        document.getElementById(`mboxPassInput_${index}`)?.focus();
        return window.showNotification("⚠️ Ingresa la contraseña de aplicación de 16 dígitos de ese buzón.");
    }
    const duplicateIdx = _tempImapMailboxes.findIndex((other, idxOther) => idxOther !== index && normalizeEmailForMatch(other.email) === normalizeEmailForMatch(cleanMail));
    if (duplicateIdx >= 0) {
        return window.showNotification("⚠️ Ese buzón receptor ya está en tu lista.");
    }

    m.email = cleanMail;
    m.appPassword = String(m.appPassword || '').trim();
    m.imapHost = String(m.imapHost || '').trim();
    _editingMailboxIndex = -1;
    _editingMailboxBackup = null;
    _editingMailboxIsNew = false;

    window.renderImapMailboxesEditor();
    window.renderCodeEmailBindingsEditor();

    if (window.checkDemo && window.checkDemo()) return;
    await persistImapMailboxesQuietly();
    if (typeof window.playAgcSound === 'function') window.playAgcSound('save');
    window.showNotification("✅ Buzón receptor IMAP guardado.");
};

window.deleteImapMailbox = async (index) => {
    if (index < 0 || index >= _tempImapMailboxes.length) return;
    const targetMail = _tempImapMailboxes[index]?.email || 'este buzón';
    const res = await Swal.fire({
        title: '¿Eliminar buzón receptor?',
        text: `Se quitará "${targetMail}" de tus buzones IMAP.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, borrar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#FF3B30',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });
    if (!res.isConfirmed) return;

    const removedId = _tempImapMailboxes[index]?.id;
    _tempImapMailboxes.splice(index, 1);
    if (_editingMailboxIndex === index) {
        _editingMailboxIndex = -1;
        _editingMailboxBackup = null;
        _editingMailboxIsNew = false;
    } else if (_editingMailboxIndex > index) {
        _editingMailboxIndex--;
    }

    // Reasignar vinculaciones huérfanas al primer buzón disponible si existe
    const fallbackMbox = _tempImapMailboxes[0] || null;
    (_tempCodeEmailBindings || []).forEach(b => {
        if (b && b.mailboxId === removedId) {
            b.mailboxId = fallbackMbox ? fallbackMbox.id : '';
            b.mailboxEmail = fallbackMbox ? fallbackMbox.email : '';
        }
    });

    window.renderImapMailboxesEditor();
    window.renderCodeEmailBindingsEditor();

    if (window.checkDemo && window.checkDemo()) return;
    await persistImapMailboxesQuietly();
    await persistEmailBindingsQuietly();
    if (typeof window.playAgcSound === 'function') window.playAgcSound('sweep');
    window.showNotification("🗑️ Buzón receptor eliminado.");
};

const resolveMailboxForBinding = (binding) => {
    const list = Array.isArray(_tempImapMailboxes) ? _tempImapMailboxes : [];
    if (list.length === 0) return null;
    if (binding?.mailboxId) {
        const byId = list.find(m => m.id === binding.mailboxId);
        if (byId) return byId;
    }
    if (binding?.mailboxEmail) {
        const byMail = list.find(m => normalizeEmailForMatch(m.email) === normalizeEmailForMatch(binding.mailboxEmail));
        if (byMail) return byMail;
    }
    if (binding?.email && !String(binding.email).trim().startsWith('@')) {
        const sameMail = list.find(m => normalizeEmailForMatch(m.email) === normalizeEmailForMatch(binding.email));
        if (sameMail) return sameMail;
    }
    return list[0];
};

window.initCodeEmailBindingsEditor = () => {
    const saved = Array.isArray(currentUserData?.codeEmailBindings)
        ? JSON.parse(JSON.stringify(currentUserData.codeEmailBindings))
        : [];

    _editingBindingIndex = -1;
    _editingBindingBackup = null;
    _editingBindingIsNew = false;

    _tempCodeEmailBindings = saved.map((b, idx) => {
        const rawPlats = Array.isArray(b?.platforms)
            ? b.platforms.map(p => String(p || '').trim()).filter(Boolean)
            : [];
        const isAll = isBindingAllPlatforms(b);
        const resolvedMbox = resolveMailboxForBinding(b);
        return {
            id: String(b?.id || `bind_${Date.now()}_${idx}`),
            email: normalizeBindingPattern(b?.email || ''),
            mailboxId: resolvedMbox ? resolvedMbox.id : String(b?.mailboxId || ''),
            mailboxEmail: resolvedMbox ? resolvedMbox.email : String(b?.mailboxEmail || ''),
            allPlatforms: isAll,
            platforms: isAll ? [] : rawPlats.filter(p => p !== '*' && p !== '__all__')
        };
    });

    window.renderCodeEmailBindingsEditor();
};

const serializeCleanEmailBindings = (list) => {
    return (Array.isArray(list) ? list : [])
        .filter(b => isValidEmailOrDomainPattern(b?.email) && (
            b.allPlatforms === true ||
            (Array.isArray(b.platforms) && b.platforms.some(p => String(p || '').trim() !== ''))
        ))
        .map((b, i) => {
            const mbox = resolveMailboxForBinding(b);
            return {
                id: String(b.id || `bind_${Date.now()}_${i}`).trim(),
                email: normalizeBindingPattern(b.email),
                mailboxId: mbox ? mbox.id : String(b.mailboxId || '').trim(),
                mailboxEmail: mbox ? mbox.email : String(b.mailboxEmail || '').trim().toLowerCase(),
                allPlatforms: Boolean(b.allPlatforms),
                platforms: b.allPlatforms
                    ? ['__all__']
                    : Array.from(new Set((b.platforms || []).map(p => String(p || '').trim()).filter(p => p && p !== '*' && p !== '__all__')))
            };
        });
};

const persistEmailBindingsQuietly = async () => {
    if (window.isDemoMode === true || !currentUser || !currentUser.uid) return;
    try {
        const cleanEmailBindings = serializeCleanEmailBindings(_tempCodeEmailBindings);
        await updateDoc(doc(db, "users", currentUser.uid), { codeEmailBindings: cleanEmailBindings });
        if (currentUserData) currentUserData.codeEmailBindings = cleanEmailBindings;
    } catch (err) {
        console.error("Error guardando vinculación de correos:", err);
    }
};

window.renderCodeEmailBindingsEditor = () => {
    const container = document.getElementById('codeEmailBindingsListContainer');
    if (!container) return;

    if (!Array.isArray(_tempCodeEmailBindings) || _tempCodeEmailBindings.length === 0) {
        container.innerHTML = `<p class="code-rule-locked-hint" style="text-align:center; margin:0;">Sin vinculaciones específicas aún (si no vinculas correos para una plataforma, se buscará automáticamente en tus Buzones Receptores configurados arriba). Pulsa <b>+ Agregar Vinculación</b> para asociar correos o dominios.</p>`;
        return;
    }

    const basePlatforms = getUserPlatformOptions();
    const availableMailboxes = (_tempImapMailboxes || []).filter(m => String(m.email || '').trim().includes('@'));

    container.innerHTML = _tempCodeEmailBindings.map((binding, idx) => {
        const isEditing = _editingBindingIndex === idx;
        const resolvedMbox = resolveMailboxForBinding(binding);

        if (!isEditing) {
            const pat = normalizeBindingPattern(binding.email);
            const isDomain = pat.startsWith('@');
            const mboxBadgeHtml = resolvedMbox
                ? `<span class="code-binding-pwd-badge is-custom"><i class='bx bx-inbox'></i> Llega a: ${escapeCodeUiHtml(resolvedMbox.email)}</span>`
                : `<span class="code-binding-pwd-badge is-shared" style="color:var(--mac-orange);"><i class='bx bx-error-circle'></i> Sin buzón asignado</span>`;
            const domainBadgeHtml = isDomain
                ? `<span class="code-binding-pwd-badge is-domain"><i class='bx bx-globe'></i> Dominio completo</span>`
                : '';

            let tagsHtml = '';
            if (binding.allPlatforms) {
                tagsHtml = `<span class="code-binding-mini-tag is-all"><i class='bx bx-globe'></i> Todas las plataformas</span>`;
            } else {
                const plats = Array.isArray(binding.platforms) ? binding.platforms : [];
                const visible = plats.slice(0, 4);
                const hiddenCount = Math.max(0, plats.length - visible.length);
                tagsHtml = visible.map(p => `<span class="code-binding-mini-tag"><i class='${getPlatformIconClass(p)}'></i> ${escapeCodeUiHtml(p)}</span>`).join('') +
                    (hiddenCount > 0 ? `<span class="code-binding-mini-tag is-more">+${hiddenCount} más</span>` : '');
            }

            return `
            <div class="code-binding-compact-row">
                <div class="code-binding-compact-info">
                    <div class="code-binding-compact-primary">
                        <span class="code-binding-email-text"><i class='bx ${isDomain ? 'bx-at' : 'bx-envelope'}'></i> ${escapeCodeUiHtml(binding.email || 'Sin definir')}</span>
                        ${domainBadgeHtml}
                        ${mboxBadgeHtml}
                    </div>
                    <div class="code-binding-tags-inline">${tagsHtml}</div>
                </div>
                <div class="code-binding-compact-actions">
                    <button type="button" class="action-btn code-binding-btn-edit" onclick="window.openCodeEmailBindingEditor(${idx})">
                        <i class='bx bx-edit-alt'></i> Editar
                    </button>
                    <button type="button" class="action-btn btn-del code-binding-btn-del" onclick="window.deleteCodeEmailBinding(${idx})">
                        <i class='bx bx-trash'></i> Borrar
                    </button>
                </div>
            </div>`;
        }

        // MODO EDICIÓN EXPANDIDO (CORREO O @DOMINIO + BUZÓN RECEPTOR + PLATAFORMAS)
        const allOptions = [...basePlatforms];
        (Array.isArray(binding.platforms) ? binding.platforms : []).forEach(savedPlat => {
            if (savedPlat && !allOptions.some(o => platformsMatchForBinding(o, savedPlat))) {
                allOptions.push(savedPlat);
            }
        });

        const chipsHtml = allOptions.map(plat => {
            const isSelected = !binding.allPlatforms && (binding.platforms || []).some(p => platformsMatchForBinding(p, plat));
            const safePlatJs = String(plat).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            return `<button type="button" class="code-plat-chip ${isSelected ? 'is-active' : ''}" onclick="window.toggleCodeEmailBindingPlatform(${idx}, '${safePlatJs}')"><i class='${getPlatformIconClass(plat)}'></i> ${escapeCodeUiHtml(plat)}</button>`;
        }).join('');

        const selectedMboxId = resolvedMbox ? resolvedMbox.id : '';
        const mailboxSelectOptionsHtml = availableMailboxes.length > 0
            ? availableMailboxes.map(m => `<option value="${escapeCodeUiHtml(m.id)}" ${m.id === selectedMboxId ? 'selected' : ''}>📥 ${escapeCodeUiHtml(m.email)}</option>`).join('')
            : `<option value="">⚠️ Primero agrega un Buzón Receptor en Buzones IMAP</option>`;

        const bridgePlatforms = binding.allPlatforms
            ? Array.from(new Set((_tempCodeRules || []).map(r => r.plataforma).filter(Boolean).concat(allOptions.slice(0, 4))))
            : (Array.isArray(binding.platforms) ? binding.platforms : []);

        const rulesBridgeHtml = bridgePlatforms.length > 0 ? `
            <div class="code-binding-rules-bridge">
                <span class="code-binding-rules-bridge-title">🔗 Reglas de extracción asociadas (clic para revisar o crear):</span>
                <div class="code-binding-rules-bridge-list">
                    ${bridgePlatforms.map(plat => {
                        const existingRule = (_tempCodeRules || []).find(r => platformsMatchForBinding(r.plataforma, plat));
                        const safePlatJs = String(plat).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                        return existingRule
                            ? `<button type="button" class="code-binding-rule-link-btn has-rule" onclick="window.focusOrCreateRuleForPlatform('${safePlatJs}')"><i class='bx bx-check-circle'></i> Revisar regla: ${escapeCodeUiHtml(existingRule.plataforma)}</button>`
                            : `<button type="button" class="code-binding-rule-link-btn needs-rule" onclick="window.focusOrCreateRuleForPlatform('${safePlatJs}')"><i class='bx bx-plus-circle'></i> Crear regla: ${escapeCodeUiHtml(plat)}</button>`;
                    }).join('')}
                </div>
            </div>
        ` : '';

        return `
        <div class="code-binding-editor-panel">
            <div class="code-binding-editor-header">
                <span><i class='bx ${_editingBindingIsNew ? 'bx-plus-circle' : 'bx-edit-alt'}'></i> ${_editingBindingIsNew ? 'Nueva vinculación de correo o dominio' : 'Editando vinculación'}</span>
            </div>

            <div class="code-binding-editor-grid">
                <div class="imap-field">
                    <label for="bindEmailInput_${idx}">Correo exacto o dominio completo:</label>
                    <input type="text" inputmode="email" id="bindEmailInput_${idx}" name="agc_bind_mail_${idx}" class="imap-input"
                        value="${escapeCodeUiHtml(binding.email)}" placeholder="Ej: cuenta@tudominio.com o @tudominio.com"
                        autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                        data-lpignore="true" data-form-type="other"
                        oninput="window.updateCodeEmailBindingMail(${idx}, this.value)">
                </div>

                <div class="imap-field">
                    <label for="bindMailboxSelect_${idx}">Buzón Receptor donde llega:</label>
                    <select id="bindMailboxSelect_${idx}" class="imap-input" onchange="window.updateCodeEmailBindingMailbox(${idx}, this.value)">
                        ${mailboxSelectOptionsHtml}
                    </select>
                </div>
            </div>

            <div class="code-email-binding-chips-wrap">
                <span class="code-email-binding-chips-label">Marca a qué plataforma(s) de tu perfil aplica:</span>
                <div class="code-email-binding-chips">
                    <button type="button" class="code-plat-chip is-all ${binding.allPlatforms ? 'is-active' : ''}" onclick="window.toggleCodeEmailBindingAll(${idx})">
                        <i class='bx bx-globe'></i> Todas las plataformas
                    </button>
                    ${chipsHtml}
                </div>
            </div>

            ${rulesBridgeHtml}

            <div class="code-binding-editor-actions">
                <button type="button" class="btn-secondary" onclick="window.cancelCodeEmailBindingEdit(${idx})">Cancelar</button>
                <button type="button" class="btn-primary" onclick="window.saveCodeEmailBindingRow(${idx})"><i class='bx bx-check'></i> Guardar Vinculación</button>
            </div>
        </div>`;
    }).join('');
};

window.addNewCodeEmailBinding = () => {
    const validMailboxes = (_tempImapMailboxes || []).filter(m => String(m.email || '').trim().includes('@'));
    if (validMailboxes.length === 0) {
        window.showNotification("⚠️ Primero agrega al menos un Buzón Receptor en la pestaña Buzones IMAP.");
        window.addNewImapMailbox();
        return;
    }
    window.switchImapEngineTab('imapTabVinculacion');
    if (_editingBindingIndex >= 0 && _tempCodeEmailBindings[_editingBindingIndex]) {
        const cur = _tempCodeEmailBindings[_editingBindingIndex];
        if (!String(cur.email || '').trim()) {
            document.getElementById(`bindEmailInput_${_editingBindingIndex}`)?.focus();
            return;
        }
    }
    const defaultMbox = validMailboxes[0];
    const newItem = {
        id: 'bind_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        email: '',
        mailboxId: defaultMbox.id,
        mailboxEmail: defaultMbox.email,
        allPlatforms: true,
        platforms: []
    };
    _tempCodeEmailBindings.push(newItem);
    _editingBindingIndex = _tempCodeEmailBindings.length - 1;
    _editingBindingBackup = null;
    _editingBindingIsNew = true;
    window.renderCodeEmailBindingsEditor();
    setTimeout(() => document.getElementById(`bindEmailInput_${_editingBindingIndex}`)?.focus(), 40);
};

window.openCodeEmailBindingEditor = (index) => {
    if (index < 0 || index >= _tempCodeEmailBindings.length) return;
    if (_editingBindingIndex >= 0 && _editingBindingIndex !== index) {
        if (_editingBindingIsNew && !String(_tempCodeEmailBindings[_editingBindingIndex]?.email || '').trim()) {
            _tempCodeEmailBindings.splice(_editingBindingIndex, 1);
            if (index > _editingBindingIndex) index--;
        } else if (_editingBindingBackup && _tempCodeEmailBindings[_editingBindingIndex]) {
            _tempCodeEmailBindings[_editingBindingIndex] = JSON.parse(JSON.stringify(_editingBindingBackup));
        }
    }
    _editingBindingIndex = index;
    _editingBindingBackup = JSON.parse(JSON.stringify(_tempCodeEmailBindings[index]));
    _editingBindingIsNew = false;
    window.renderCodeEmailBindingsEditor();
};

window.cancelCodeEmailBindingEdit = (index) => {
    if (index < 0 || index >= _tempCodeEmailBindings.length) return;
    if (_editingBindingIsNew) {
        _tempCodeEmailBindings.splice(index, 1);
    } else if (_editingBindingBackup) {
        _tempCodeEmailBindings[index] = JSON.parse(JSON.stringify(_editingBindingBackup));
    }
    _editingBindingIndex = -1;
    _editingBindingBackup = null;
    _editingBindingIsNew = false;
    window.renderCodeEmailBindingsEditor();
};

window.saveCodeEmailBindingRow = async (index) => {
    const item = _tempCodeEmailBindings[index];
    if (!item) return;

    const cleanPattern = normalizeBindingPattern(item.email);
    if (!isValidEmailOrDomainPattern(cleanPattern)) {
        document.getElementById(`bindEmailInput_${index}`)?.focus();
        return window.showNotification("⚠️ Escribe un correo válido (ej: cuenta@tudominio.com) o un dominio completo (ej: @tudominio.com).");
    }
    const mboxSelectVal = document.getElementById(`bindMailboxSelect_${index}`)?.value || item.mailboxId;
    const chosenMbox = (_tempImapMailboxes || []).find(m => m.id === mboxSelectVal) || resolveMailboxForBinding(item);
    if (!chosenMbox) {
        return window.showNotification("⚠️ Selecciona el Buzón Receptor donde llega este correo/dominio.");
    }
    if (!item.allPlatforms && (!Array.isArray(item.platforms) || item.platforms.length === 0)) {
        return window.showNotification("⚠️ Marca al menos una plataforma o elige 'Todas las plataformas'.");
    }

    item.email = cleanPattern;
    item.mailboxId = chosenMbox.id;
    item.mailboxEmail = chosenMbox.email;
    _editingBindingIndex = -1;
    _editingBindingBackup = null;
    _editingBindingIsNew = false;
    window.renderCodeEmailBindingsEditor();

    if (window.checkDemo && window.checkDemo()) return;
    await persistEmailBindingsQuietly();
    if (typeof window.playAgcSound === 'function') window.playAgcSound('save');
    window.showNotification("✅ Vinculación guardada.");
};

window.updateCodeEmailBindingMail = (index, value) => {
    if (!_tempCodeEmailBindings[index]) return;
    _tempCodeEmailBindings[index].email = String(value || '');
};

window.updateCodeEmailBindingMailbox = (index, mailboxId) => {
    if (!_tempCodeEmailBindings[index]) return;
    const found = (_tempImapMailboxes || []).find(m => m.id === mailboxId);
    _tempCodeEmailBindings[index].mailboxId = mailboxId;
    if (found) _tempCodeEmailBindings[index].mailboxEmail = found.email;
};

window.toggleCodeEmailBindingAll = (index) => {
    const item = _tempCodeEmailBindings[index];
    if (!item) return;
    item.allPlatforms = !item.allPlatforms;
    if (item.allPlatforms) {
        item.platforms = [];
    } else if (!Array.isArray(item.platforms) || item.platforms.length === 0) {
        const opts = getUserPlatformOptions();
        if (opts[0]) item.platforms = [opts[0]];
    }
    window.renderCodeEmailBindingsEditor();
};

window.toggleCodeEmailBindingPlatform = (index, platName) => {
    const item = _tempCodeEmailBindings[index];
    if (!item || !platName) return;
    if (!Array.isArray(item.platforms)) item.platforms = [];

    if (item.allPlatforms) {
        item.allPlatforms = false;
        item.platforms = [platName];
    } else {
        const existingIdx = item.platforms.findIndex(p => platformsMatchForBinding(p, platName));
        if (existingIdx >= 0) {
            item.platforms.splice(existingIdx, 1);
        } else {
            item.platforms.push(platName);
        }
    }
    window.renderCodeEmailBindingsEditor();
};

window.deleteCodeEmailBinding = async (index) => {
    if (index < 0 || index >= _tempCodeEmailBindings.length) return;
    const targetMail = _tempCodeEmailBindings[index]?.email || 'este correo';
    const res = await Swal.fire({
        title: '¿Eliminar correo vinculado?',
        text: `Se quitará "${targetMail}" de la vinculación de códigos.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, borrar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#FF3B30',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });
    if (!res.isConfirmed) return;

    _tempCodeEmailBindings.splice(index, 1);
    if (_editingBindingIndex === index) {
        _editingBindingIndex = -1;
        _editingBindingBackup = null;
        _editingBindingIsNew = false;
    } else if (_editingBindingIndex > index) {
        _editingBindingIndex--;
    }
    window.renderCodeEmailBindingsEditor();

    if (window.checkDemo && window.checkDemo()) return;
    await persistEmailBindingsQuietly();
    if (typeof window.playAgcSound === 'function') window.playAgcSound('sweep');
    window.showNotification("🗑️ Correo vinculado eliminado.");
};

window.removeCodeEmailBinding = window.deleteCodeEmailBinding;

const serializeCleanCodeRules = (list) => {
    return (Array.isArray(list) ? list : [])
        .filter(r => r && String(r.plataforma || '').trim() !== '')
        .map((r, i) => {
            const cleanLen = ['4', '6', '8', 'auto', 'link'].includes(String(r.longitudCodigo)) ? String(r.longitudCodigo) : 'auto';
            const fallbackName = cleanLen === 'link'
                ? `${r.plataforma} - Enlace de Verificación`
                : `${r.plataforma} - Código de Verificación`;
            const rawBlocked = r.frasesBloqueadas !== undefined && r.frasesBloqueadas !== null
                ? String(r.frasesBloqueadas).trim()
                : (cleanLen === 'link' ? DEFAULT_BLOCKED_LINK_PHRASES : DEFAULT_BLOCKED_CODE_PHRASES);
            return {
                id: String(r.id || `rule_${Date.now()}_${i}`).trim(),
                enabled: r.enabled !== false,
                nombre: String(r.nombre || fallbackName).trim(),
                plataforma: String(r.plataforma || 'Streaming').trim(),
                remitenteFiltro: String(r.remitenteFiltro || '').trim(),
                frasesObligatorias: String(r.frasesObligatorias || '').trim(),
                frasesBloqueadas: rawBlocked,
                longitudCodigo: cleanLen
            };
        });
};

const persistCodeRulesQuietly = async () => {
    if (window.isDemoMode === true || !currentUser || !currentUser.uid) return;
    try {
        const cleanRules = serializeCleanCodeRules(_tempCodeRules);
        await updateDoc(doc(db, "users", currentUser.uid), { codeRules: cleanRules });
        if (currentUserData) currentUserData.codeRules = cleanRules;
    } catch (err) {
        console.error("Error guardando reglas de códigos IMAP:", err);
    }
};

const formatRuleLengthBadgeLabel = (lenVal) => {
    const v = String(lenVal || 'auto');
    if (v === '4') return '4 dígitos';
    if (v === '6') return '6 dígitos';
    if (v === '8') return '8 dígitos';
    if (v === 'link') return 'Enlace (URL)';
    return 'Auto';
};

window.focusOrCreateRuleForPlatform = (platName) => {
    if (!platName) return;
    window.switchImapEngineTab('imapTabReglas');

    let ruleIdx = (_tempCodeRules || []).findIndex(r => platformsMatchForBinding(r.plataforma, platName));
    if (ruleIdx < 0) {
        const meta = getPlatformBrandMeta(platName);
        _tempCodeRules.push({
            id: 'rule_' + Date.now(),
            enabled: true,
            nombre: `${platName} - Código de Verificación`,
            plataforma: platName,
            remitenteFiltro: meta.sender || '',
            frasesObligatorias: '',
            frasesBloqueadas: DEFAULT_BLOCKED_CODE_PHRASES,
            longitudCodigo: '6'
        });
        ruleIdx = _tempCodeRules.length - 1;
        _editingRuleIndex = ruleIdx;
        _editingRuleBackup = null;
        _editingRuleIsNew = true;
        window.renderCodeRulesEditor();
        window.renderCodeEmailBindingsEditor();
    } else {
        window.openCodeRuleEditor(ruleIdx);
    }

    setTimeout(() => {
        const cardEl = document.getElementById(`codeRuleCard_${ruleIdx}`);
        if (cardEl) {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            cardEl.classList.add('rule-focus-pulse');
            setTimeout(() => cardEl.classList.remove('rule-focus-pulse'), 1800);
        }
    }, 60);
};

window.initCodeRulesEditor = () => {
    const saved = Array.isArray(currentUserData?.codeRules)
        ? JSON.parse(JSON.stringify(currentUserData.codeRules))
        : [];

    _editingRuleIndex = -1;
    _editingRuleBackup = null;
    _editingRuleIsNew = false;

    _tempCodeRules = saved.map((r, idx) => {
        const lenVal = ['4', '6', '8', 'auto', 'link'].includes(String(r.longitudCodigo)) ? String(r.longitudCodigo) : 'auto';
        const defaultBlocked = lenVal === 'link' ? DEFAULT_BLOCKED_LINK_PHRASES : DEFAULT_BLOCKED_CODE_PHRASES;
        return {
            id: r.id || `rule_${Date.now()}_${idx}`,
            enabled: r.enabled !== false,
            nombre: String(r.nombre || ''),
            plataforma: String(r.plataforma || ''),
            remitenteFiltro: String(r.remitenteFiltro || ''),
            frasesObligatorias: Array.isArray(r.frasesObligatorias) ? r.frasesObligatorias.join('\n') : String(r.frasesObligatorias ?? ''),
            frasesBloqueadas: Array.isArray(r.frasesBloqueadas) ? r.frasesBloqueadas.join(', ') : String(r.frasesBloqueadas ?? defaultBlocked),
            longitudCodigo: lenVal
        };
    });

    window.renderCodeRulesEditor();
};

window.renderCodeRulesEditor = () => {
    const container = document.getElementById('codeRulesListContainer');
    if (!container) return;

    if (!Array.isArray(_tempCodeRules) || _tempCodeRules.length === 0) {
        container.innerHTML = `<p class="code-rule-locked-hint" style="text-align:center; margin:0;">Aún no tienes reglas creadas. Pulsa <b>+ Nueva Regla</b> para configurar la extracción de tu primera plataforma.</p>`;
        return;
    }

    const baseOptions = getUserPlatformOptions();

    container.innerHTML = _tempCodeRules.map((rule, idx) => {
        const isEditing = _editingRuleIndex === idx;
        const hasPlatform = String(rule.plataforma || '').trim() !== '';
        const color = getPlatformColor(rule.plataforma);
        const titleText = rule.nombre || rule.plataforma || 'Nueva regla';

        // VISTA COMPACTA (UNA SOLA FILA/TARJETA CORTA CON EDITAR Y ELIMINAR)
        if (!isEditing) {
            const lenBadgeText = formatRuleLengthBadgeLabel(rule.longitudCodigo);
            const isLinkMode = rule.longitudCodigo === 'link';
            const statusBadge = rule.enabled
                ? `<span class="code-binding-pwd-badge is-custom"><i class='bx bx-check-circle'></i> Activa</span>`
                : `<span class="code-binding-pwd-badge is-shared"><i class='bx bx-pause-circle'></i> Inactiva</span>`;

            return `
            <div id="codeRuleCard_${idx}" class="code-binding-compact-row code-rule-compact-row ${rule.enabled ? '' : 'is-disabled'}">
                <div class="code-binding-compact-info">
                    <div class="code-binding-compact-primary">
                        <span class="code-rule-logo-badge is-compact" style="--plat-color: ${color};"><i class='${getPlatformIconClass(rule.plataforma)}'></i></span>
                        <span class="code-binding-email-text">${escapeCodeUiHtml(titleText)}</span>
                    </div>
                    <div class="code-binding-tags-inline">
                        <span class="code-binding-mini-tag"><i class='${getPlatformIconClass(rule.plataforma)}'></i> ${escapeCodeUiHtml(rule.plataforma || 'Sin plataforma')}</span>
                        <span class="code-binding-pwd-badge ${isLinkMode ? 'is-domain' : 'is-shared'}"><i class='bx ${isLinkMode ? 'bx-link' : 'bx-dialpad-alt'}'></i> ${escapeCodeUiHtml(lenBadgeText)}</span>
                        ${statusBadge}
                    </div>
                </div>
                <div class="code-binding-compact-actions">
                    <button type="button" class="action-btn code-binding-btn-edit" onclick="window.openCodeRuleEditor(${idx})">
                        <i class='bx bx-edit-alt'></i> Editar
                    </button>
                    <button type="button" class="action-btn btn-del code-binding-btn-del" onclick="window.deleteCodeRuleItem(${idx})">
                        <i class='bx bx-trash'></i> Eliminar
                    </button>
                </div>
            </div>`;
        }

        // PANEL DE EDICIÓN DESPLEGADO (SOLO PARA LA REGLA ACTIVA)
        const options = [...baseOptions];
        if (hasPlatform && !options.some(o => o.toLowerCase() === rule.plataforma.toLowerCase())) options.push(rule.plataforma);
        const optionsHtml = `<option value="">Selecciona la plataforma...</option>` +
            options.map(o => `<option value="${escapeCodeUiHtml(o)}" ${o.toLowerCase() === String(rule.plataforma).toLowerCase() ? 'selected' : ''}>${escapeCodeUiHtml(o)}</option>`).join('');

        const detailHtml = hasPlatform ? `
            <div class="code-rule-grid-4" style="margin-top: 10px;">
                <div class="imap-field">
                    <label>Nombre visible al cliente:</label>
                    <input type="text" class="imap-input" value="${escapeCodeUiHtml(rule.nombre)}"
                        placeholder="Ej: ${escapeCodeUiHtml(rule.plataforma)} - Inicio de Sesión"
                        autocomplete="off" data-lpignore="true" data-form-type="other"
                        oninput="window.updateCodeRuleField(${idx}, 'nombre', this.value)">
                </div>
                <div class="imap-field">
                    <label>Filtro Remitente (Opcional):</label>
                    <input type="text" class="imap-input" value="${escapeCodeUiHtml(rule.remitenteFiltro)}"
                        placeholder="Ej: dominio.com"
                        autocomplete="off" data-lpignore="true" data-form-type="other"
                        oninput="window.updateCodeRuleField(${idx}, 'remitenteFiltro', this.value)">
                </div>
                <div class="imap-field">
                    <label>Formato / Dígitos:</label>
                    <select class="imap-input" onchange="window.updateCodeRuleField(${idx}, 'longitudCodigo', this.value)">
                        <option value="4" ${rule.longitudCodigo === '4' ? 'selected' : ''}>4 dígitos</option>
                        <option value="6" ${rule.longitudCodigo === '6' ? 'selected' : ''}>6 dígitos</option>
                        <option value="8" ${rule.longitudCodigo === '8' ? 'selected' : ''}>8 dígitos</option>
                        <option value="auto" ${rule.longitudCodigo === 'auto' ? 'selected' : ''}>Auto (4 a 8)</option>
                        <option value="link" ${rule.longitudCodigo === 'link' ? 'selected' : ''}>Enlace (URL)</option>
                    </select>
                </div>
            </div>

            <div class="code-rule-grid-2">
                <div class="imap-field">
                    <label style="color: var(--mac-green, #34C759);">✅ Frases Obligatorias (1 por línea · Multi-idioma):</label>
                    <textarea class="imap-textarea" rows="3"
                        placeholder="Escribe la frase exacta que trae el correo (cualquier idioma)"
                        oninput="window.updateCodeRuleField(${idx}, 'frasesObligatorias', this.value)">${escapeCodeUiHtml(rule.frasesObligatorias)}</textarea>
                    <span class="code-rule-hint">Si el correo NO contiene ninguna de estas frases exactas, se ignora por completo.</span>
                </div>
                <div class="imap-field">
                    <label style="color: var(--mac-red, #FF3B30);">🚫 Frases Bloqueadas (Anti-Robo · separadas por coma):</label>
                    <textarea class="imap-textarea" rows="3"
                        placeholder="cambiar contraseña, restablecer, password reset, cambiar correo, passwort"
                        oninput="window.updateCodeRuleField(${idx}, 'frasesBloqueadas', this.value)">${escapeCodeUiHtml(rule.frasesBloqueadas)}</textarea>
                    <span class="code-rule-hint">Si aparece alguna de estas palabras en asunto o cuerpo, bloquea la entrega.</span>
                </div>
            </div>` : `
            <div class="code-rule-locked-hint" style="margin-top: 10px;">👆 Selecciona primero la plataforma. Solo aparecen las plataformas que tienes registradas en tu perfil.</div>`;

        return `
        <div id="codeRuleCard_${idx}" class="code-binding-editor-panel">
            <div class="code-rule-editor-header-bar">
                <div class="code-binding-editor-header">
                    <span><i class='bx ${_editingRuleIsNew ? 'bx-plus-circle' : 'bx-edit-alt'}'></i> ${_editingRuleIsNew ? 'Nueva regla de extracción' : `Editando regla: ${escapeCodeUiHtml(titleText)}`}</span>
                </div>
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; color:var(--mac-text-main); cursor:pointer;">
                    <span>Regla activa</span>
                    <input type="checkbox" ${rule.enabled ? 'checked' : ''} onchange="window.updateCodeRuleField(${idx}, 'enabled', this.checked)">
                </label>
            </div>

            <div class="imap-field">
                <label for="codeRulePlatSelect_${idx}">Plataforma de esta regla:</label>
                <select id="codeRulePlatSelect_${idx}" class="imap-input" onchange="window.onCodeRulePlatformChange(${idx}, this.value)">${optionsHtml}</select>
            </div>
            ${detailHtml}

            <div class="code-binding-editor-actions">
                <button type="button" class="btn-secondary" onclick="window.cancelCodeRuleEdit(${idx})">Cancelar</button>
                <button type="button" class="btn-primary" onclick="window.saveCodeRuleRow(${idx})"><i class='bx bx-check'></i> Guardar Regla</button>
            </div>
        </div>`;
    }).join('');
};

window.openCodeRuleEditor = (index) => {
    if (index < 0 || index >= _tempCodeRules.length) return;
    if (_editingRuleIndex >= 0 && _editingRuleIndex !== index) {
        if (_editingRuleIsNew && !String(_tempCodeRules[_editingRuleIndex]?.plataforma || '').trim()) {
            const removedIdx = _editingRuleIndex;
            _tempCodeRules.splice(removedIdx, 1);
            if (index > removedIdx) index--;
        } else if (_editingRuleBackup && _tempCodeRules[_editingRuleIndex]) {
            _tempCodeRules[_editingRuleIndex] = JSON.parse(JSON.stringify(_editingRuleBackup));
        }
    }
    _editingRuleIndex = index;
    _editingRuleBackup = JSON.parse(JSON.stringify(_tempCodeRules[index]));
    _editingRuleIsNew = false;
    window.renderCodeRulesEditor();
};

window.cancelCodeRuleEdit = (index) => {
    if (_editingRuleIndex !== index) return;
    if (_editingRuleIsNew) {
        _tempCodeRules.splice(index, 1);
    } else if (_editingRuleBackup && _tempCodeRules[index]) {
        _tempCodeRules[index] = JSON.parse(JSON.stringify(_editingRuleBackup));
    }
    _editingRuleIndex = -1;
    _editingRuleBackup = null;
    _editingRuleIsNew = false;
    window.renderCodeRulesEditor();
};

window.saveCodeRuleRow = async (index) => {
    const rule = _tempCodeRules[index];
    if (!rule) return;
    if (!String(rule.plataforma || '').trim()) {
        document.getElementById(`codeRulePlatSelect_${index}`)?.focus();
        return window.showNotification("⚠️ Selecciona la plataforma de esta regla antes de guardar.");
    }
    if (!String(rule.nombre || '').trim()) {
        rule.nombre = rule.longitudCodigo === 'link'
            ? `${rule.plataforma} - Restablecer Contraseña`
            : `${rule.plataforma} - Código de Verificación`;
    }

    _editingRuleIndex = -1;
    _editingRuleBackup = null;
    _editingRuleIsNew = false;
    window.renderCodeRulesEditor();
    window.renderCodeEmailBindingsEditor();

    if (window.checkDemo && window.checkDemo()) return;
    await persistCodeRulesQuietly();
    if (typeof window.playAgcSound === 'function') window.playAgcSound('save');
    window.showNotification("✅ Regla de extracción guardada.");
};

window.updateCodeRuleField = (index, field, value) => {
    const rule = _tempCodeRules[index];
    if (!rule) return;
    const prevVal = rule[field];
    rule[field] = value;

    if (field === 'longitudCodigo' && prevVal !== value) {
        if (value === 'link') {
            if (String(rule.frasesBloqueadas || '').trim() === DEFAULT_BLOCKED_CODE_PHRASES) {
                rule.frasesBloqueadas = DEFAULT_BLOCKED_LINK_PHRASES;
            }
            if (rule.plataforma && rule.nombre === `${rule.plataforma} - Código de Verificación`) {
                rule.nombre = `${rule.plataforma} - Restablecer Contraseña`;
            }
            window.renderCodeRulesEditor();
        } else if (prevVal === 'link') {
            if (String(rule.frasesBloqueadas || '').trim() === DEFAULT_BLOCKED_LINK_PHRASES) {
                rule.frasesBloqueadas = DEFAULT_BLOCKED_CODE_PHRASES;
            }
            if (rule.plataforma && rule.nombre === `${rule.plataforma} - Restablecer Contraseña`) {
                rule.nombre = `${rule.plataforma} - Código de Verificación`;
            }
            window.renderCodeRulesEditor();
        }
    }
};

window.onCodeRulePlatformChange = (index, newPlatform) => {
    const rule = _tempCodeRules[index];
    if (!rule) return;
    const prevPlat = String(rule.plataforma || '');
    const prevAutoName = prevPlat ? `${prevPlat} - Código de Verificación` : '';
    const prevAutoLinkName = prevPlat ? `${prevPlat} - Restablecer Contraseña` : '';
    rule.plataforma = String(newPlatform || '');

    if (rule.plataforma) {
        if (!rule.nombre || rule.nombre === prevAutoName || rule.nombre === prevAutoLinkName) {
            rule.nombre = rule.longitudCodigo === 'link'
                ? `${rule.plataforma} - Restablecer Contraseña`
                : `${rule.plataforma} - Código de Verificación`;
        }
        if (!rule.remitenteFiltro) {
            const meta = getPlatformBrandMeta(rule.plataforma);
            if (meta.sender) rule.remitenteFiltro = meta.sender;
        }
    }
    window.renderCodeRulesEditor();
};

window.addNewCodeRule = () => {
    if (getUserPlatformOptions().length === 0) {
        return window.showNotification("⚠️ Primero agrega servicios en Mi Perfil → Datos y Marca.");
    }
    window.switchImapEngineTab('imapTabReglas');

    if (_editingRuleIndex >= 0 && _editingRuleIsNew && !String(_tempCodeRules[_editingRuleIndex]?.plataforma || '').trim()) {
        document.getElementById(`codeRulePlatSelect_${_editingRuleIndex}`)?.focus();
        return;
    }
    if (_editingRuleIndex >= 0 && _editingRuleBackup && _tempCodeRules[_editingRuleIndex]) {
        _tempCodeRules[_editingRuleIndex] = JSON.parse(JSON.stringify(_editingRuleBackup));
    }

    _tempCodeRules.push({
        id: 'rule_' + Date.now(),
        enabled: true,
        nombre: '',
        plataforma: '',
        remitenteFiltro: '',
        frasesObligatorias: '',
        frasesBloqueadas: DEFAULT_BLOCKED_CODE_PHRASES,
        longitudCodigo: '6'
    });
    _editingRuleIndex = _tempCodeRules.length - 1;
    _editingRuleBackup = null;
    _editingRuleIsNew = true;
    window.renderCodeRulesEditor();
    setTimeout(() => document.getElementById(`codeRulePlatSelect_${_editingRuleIndex}`)?.focus(), 40);
};

window.deleteCodeRuleItem = async (index) => {
    if (index < 0 || index >= _tempCodeRules.length) return;
    const rule = _tempCodeRules[index];
    const label = rule?.nombre || rule?.plataforma || 'esta regla';

    const res = await Swal.fire({
        title: '¿Eliminar regla de extracción?',
        text: `Se eliminará "${label}" de tus reglas de códigos.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Sí, eliminar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#FF3B30',
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
    });
    if (!res.isConfirmed) return;

    _tempCodeRules.splice(index, 1);
    if (_editingRuleIndex === index) {
        _editingRuleIndex = -1;
        _editingRuleBackup = null;
        _editingRuleIsNew = false;
    } else if (_editingRuleIndex > index) {
        _editingRuleIndex--;
    }

    window.renderCodeRulesEditor();
    window.renderCodeEmailBindingsEditor();

    if (window.checkDemo && window.checkDemo()) return;
    await persistCodeRulesQuietly();
    if (typeof window.playAgcSound === 'function') window.playAgcSound('sweep');
    window.showNotification("🗑️ Regla de extracción eliminada.");
};

window.removeCodeRuleItem = window.deleteCodeRuleItem;

window.showImapHelpModal = (topic = 'gmail16') => {
    const isDark = document.body.classList.contains('dark-mode');
    const box = (inner) => `<div style="text-align:left; font-size:13px; line-height:1.55; color:${isDark ? '#e5e5ea' : '#1c1c1e'};">${inner}</div>`;
    let title = '';
    let html = '';

    if (topic === 'server') {
        title = '🖥️ Servidor IMAP';
        html = box(`
            <p style="margin:0 0 10px 0;"><b>Gmail</b> (<code>imap.gmail.com</code>) se detecta <b>automáticamente</b>: puedes dejar este campo vacío.</p>
            <p style="margin:0 0 10px 0;">Si tu correo tiene <b>dominio propio</b> (por ejemplo <code>ventas@tudominio.com</code>), escribe el <b>servidor IMAP entrante</b> que te da tu correo o hosting (normalmente <code>mail.tudominio.com</code> o <code>imap.tudominio.com</code>).</p>
            <p style="margin:0; padding:10px 12px; border-radius:10px; background:rgba(255,149,0,0.12); border:1px solid rgba(255,149,0,0.35);">⚠️ <b>Hotmail / Outlook:</b> Microsoft puede exigir autenticación moderna (OAuth2) y no aceptar contraseñas simples por IMAP. Por eso te recomendamos usar un <b>buzón Gmail con contraseña de aplicación de 16 dígitos</b>.</p>
        `);
    } else {
        title = '🔑 Contraseña de aplicación (16 dígitos)';
        html = box(`
            <p style="margin:0 0 10px 0;">En <b>Correo Receptor</b> escribe el <b>buzón real</b> al que llegan los correos, por ejemplo <code>tucorreo@gmail.com</code>. Aunque la cuenta de Prime u otro servicio se haya registrado con variantes o puntos como <code>tu.correo@gmail.com</code>, el correo llega al mismo buzón.</p>
            <p style="margin:0 0 6px 0;"><b>Pasos para crear la clave de 16 caracteres:</b></p>
            <ol style="margin:0 0 10px 0; padding-left:20px;">
                <li>Entra a <b>myaccount.google.com</b> con ese Gmail.</li>
                <li>Abre <b>Seguridad</b>.</li>
                <li>Activa la <b>Verificación en 2 pasos</b> (si aún no la tienes).</li>
                <li>Busca <b>"Contraseñas de aplicaciones"</b>.</li>
                <li>Crea una clave (ponle el nombre que quieras) y <b>copia los 16 caracteres</b>.</li>
                <li>Pégalos aquí (con o sin espacios, ambos funcionan).</li>
            </ol>
            <p style="margin:0; font-size:12px; opacity:0.8;">Nunca uses la contraseña normal de tu Gmail.</p>
        `);
    }

    Swal.fire({
        title,
        html,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#007AFF',
        width: 520,
        background: isDark ? '#1c1c1e' : '#ffffff',
        color: isDark ? '#ffffff' : '#000000'
    });
};

window.copyPublicCodesUrl = () => {
    const url = document.getElementById('publicCodesUrlInput')?.value || window.getCodesUrl();
    window.copyToClipboard(url, "Enlace Externo de Códigos");
};

window.openPublicCodesPreview = () => {
    const url = document.getElementById('publicCodesUrlInput')?.value || window.getCodesUrl();
    window.open(url, '_blank');
};

window.saveImapCodeEngine = async (triggerBtn = null) => {
    if (window.checkDemo && window.checkDemo()) return;
    if (!currentUser || !currentUser.uid) return window.showNotification("⚠️ Inicia sesión primero.");

    const imapWindowMinutes = Math.min(30, Math.max(5, parseInt(document.getElementById('imapWindowMinutesInput')?.value, 10) || 15));

    const nonEmptyMailboxes = (_tempImapMailboxes || []).filter(m => String(m?.email || '').trim() !== '');
    if (nonEmptyMailboxes.some(m => !String(m.email || '').trim().includes('@') || String(m.email || '').trim().startsWith('@'))) {
        window.switchImapEngineTab('imapTabBuzones');
        return window.showNotification("⚠️ Revisa que cada Buzón Receptor tenga un correo real válido (ej. tucorreo@gmail.com).");
    }
    if (nonEmptyMailboxes.some(m => !String(m.appPassword || '').trim())) {
        window.switchImapEngineTab('imapTabBuzones');
        return window.showNotification("⚠️ Todos los Buzones Receptores requieren su contraseña de aplicación de 16 dígitos.");
    }
    const cleanMailboxes = serializeCleanImapMailboxes(nonEmptyMailboxes);
    const primaryMbox = cleanMailboxes[0] || { email: '', appPassword: '', imapHost: '' };

    const nonEmptyBindings = (_tempCodeEmailBindings || []).filter(b => String(b?.email || '').trim() !== '');
    if (nonEmptyBindings.some(b => !isValidEmailOrDomainPattern(b.email))) {
        window.switchImapEngineTab('imapTabVinculacion');
        return window.showNotification("⚠️ Revisa que cada vinculación sea un correo válido (cuenta@tudominio.com) o un dominio completo (@tudominio.com).");
    }
    if (nonEmptyBindings.length > 0 && cleanMailboxes.length === 0) {
        window.switchImapEngineTab('imapTabBuzones');
        return window.showNotification("⚠️ Agrega al menos un Buzón Receptor en la pestaña Buzones IMAP para tus vinculaciones.");
    }
    if (nonEmptyBindings.some(b => !b.allPlatforms && (!Array.isArray(b.platforms) || b.platforms.length === 0))) {
        window.switchImapEngineTab('imapTabVinculacion');
        return window.showNotification("⚠️ Marca al menos una plataforma (o 'Todas las plataformas') en cada vinculación.");
    }

    const cleanEmailBindings = serializeCleanEmailBindings(nonEmptyBindings);
    _editingMailboxIndex = -1;
    _editingMailboxBackup = null;
    _editingMailboxIsNew = false;
    _editingBindingIndex = -1;
    _editingBindingBackup = null;
    _editingBindingIsNew = false;

    if ((_tempCodeRules || []).some(r => !String(r.plataforma || '').trim())) {
        window.switchImapEngineTab('imapTabReglas');
        return window.showNotification("⚠️ Selecciona la plataforma en todas las reglas (o elimina la regla vacía).");
    }

    const cleanRules = serializeCleanCodeRules(_tempCodeRules);
    _editingRuleIndex = -1;
    _editingRuleBackup = null;
    _editingRuleIsNew = false;

    const origHtml = triggerBtn ? triggerBtn.innerHTML : '';
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.innerText = "Guardando... ⏳";
    }

    try {
        await updateDoc(doc(db, "users", currentUser.uid), {
            imapMailboxes: cleanMailboxes,
            imapEmail: primaryMbox.email,
            imapPassword: primaryMbox.appPassword,
            imapHost: primaryMbox.imapHost,
            imapWindowMinutes,
            codeEmailBindings: cleanEmailBindings,
            codeRules: cleanRules
        });

        currentUserData.imapMailboxes = cleanMailboxes;
        currentUserData.imapEmail = primaryMbox.email;
        currentUserData.imapPassword = primaryMbox.appPassword;
        currentUserData.imapHost = primaryMbox.imapHost;
        currentUserData.imapWindowMinutes = imapWindowMinutes;
        currentUserData.codeEmailBindings = cleanEmailBindings;
        currentUserData.codeRules = cleanRules;

        if (typeof window.playAgcSound === 'function') window.playAgcSound('save');
        window.renderImapMailboxesEditor();
        window.renderCodeEmailBindingsEditor();
        window.renderCodeRulesEditor();
        window.showNotification("✅ Buzones IMAP, vinculaciones y reglas guardados.");
    } catch (err) {
        console.error("Error guardando Motor de Códigos IMAP:", err);
        window.showNotification("❌ Error al guardar: " + err.message);
    } finally {
        if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.innerHTML = origHtml || `<i class='bx bx-save'></i> Guardar Motor de Códigos IMAP`;
        }
    }
};

// --- FORMATEADOR VISUAL DE RESULTADO DE CÓDIGO (CON HORA EXACTA, BOTÓN COPIAR E HISTORIAL RECIENTE) ---
const formatArrivalTimeBadge = (isoDateStr) => {
    if (!isoDateStr) return 'Reciente';
    const d = new Date(isoDateStr);
    if (Number.isNaN(d.getTime())) return 'Reciente';
    const timeStr = d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const diffMins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
    const relStr = diffMins === 0 ? 'hace instantes' : `hace ${diffMins} min`;
    return `${timeStr} (${relStr})`;
};

window.buildCodeLookupResultHtml = (data) => {
    const matches = Array.isArray(data?.matches) && data.matches.length > 0
        ? data.matches
        : [{
            code: data.code || data.link || '-',
            link: data.link || null,
            isLink: Boolean(data.isLink),
            emailDate: data.emailDate || null,
            snippet: data.fullText || '',
            sender: data.sender || ''
        }];

    const resolveHttpLink = (entry) => {
        const candidate = String(entry?.link || entry?.code || '').trim();
        return /^https?:\/\/\S+$/i.test(candidate) ? candidate : '';
    };

    const latest = matches[0];
    const latestLinkUrl = resolveHttpLink(latest);
    const safeMainCodeJs = String(latestLinkUrl || latest.code || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const timeBadge = formatArrivalTimeBadge(latest.emailDate);

    const olderList = matches.slice(1);
    let olderHtml = '';
    if (olderList.length > 0) {
        const itemsHtml = olderList.map(m => {
            const olderLinkUrl = resolveHttpLink(m);
            const safeOlderJs = String(olderLinkUrl || m.code || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            if (olderLinkUrl) {
                return `
                    <div class="code-older-match-item is-link-item">
                        <div style="min-width:0; width:100%; flex:1 1 auto;">
                            <div class="code-older-match-link" title="${escapeCodeUiHtml(olderLinkUrl)}">${escapeCodeUiHtml(olderLinkUrl)}</div>
                            <small style="color:var(--mac-text-secondary); font-size:11px;">⏰ ${escapeCodeUiHtml(formatArrivalTimeBadge(m.emailDate))}</small>
                        </div>
                        <div class="code-older-link-btns">
                            <a href="${escapeCodeUiHtml(olderLinkUrl)}" target="_blank" rel="noopener noreferrer" class="btn-secondary imap-btn-inline" style="min-height:34px; padding:6px 11px !important; text-decoration:none;">
                                <i class='bx bx-link-external'></i> Abrir
                            </a>
                            <button type="button" class="btn-secondary imap-btn-inline" style="min-height:34px; padding:6px 11px !important;" onclick="window.copyToClipboard('${safeOlderJs}', 'Enlace anterior')">
                                <i class='bx bx-copy'></i> Copiar
                            </button>
                        </div>
                    </div>
                `;
            }
            return `
                <div class="code-older-match-item">
                    <div>
                        <div class="code-older-match-code">${escapeCodeUiHtml(m.code)}</div>
                        <small style="color:var(--mac-text-secondary); font-size:11px;">⏰ ${escapeCodeUiHtml(formatArrivalTimeBadge(m.emailDate))}</small>
                    </div>
                    <button type="button" class="btn-secondary imap-btn-inline" style="min-height:34px; padding:6px 12px !important;" onclick="window.copyToClipboard('${safeOlderJs}', 'Código anterior')">
                        <i class='bx bx-copy'></i> Copiar
                    </button>
                </div>
            `;
        }).join('');

        olderHtml = `
            <div class="code-older-matches-box">
                <div class="code-older-matches-title">🕘 Mensajes válidos anteriores (${olderList.length})</div>
                ${itemsHtml}
            </div>
        `;
    }

    const hasTechDetails = Boolean(latest.snippet || latest.sender);
    const techDetailsHtml = hasTechDetails ? `
        <details class="code-tech-details">
            <summary class="code-tech-summary"><i class='bx bx-chevron-right'></i> Ver detalle del correo (opcional)</summary>
            <div class="code-tech-body">
                ${latest.snippet ? `<div class="code-result-snippet" style="margin-top:0;">${escapeCodeUiHtml(latest.snippet)}</div>` : ''}
                ${latest.sender ? `<div style="margin-top:6px; font-size:11px; color:var(--mac-text-secondary); opacity:0.85;">Remitente: ${escapeCodeUiHtml(latest.sender)}</div>` : ''}
            </div>
        </details>
    ` : '';

    const mainResultContentHtml = latestLinkUrl
        ? `
            <div class="code-result-link-box" title="${escapeCodeUiHtml(latestLinkUrl)}">${escapeCodeUiHtml(latestLinkUrl)}</div>
            <div class="code-result-link-actions">
                <a href="${escapeCodeUiHtml(latestLinkUrl)}" target="_blank" rel="noopener noreferrer" class="code-btn-open-link">
                    <i class='bx bx-link-external'></i> Abrir enlace
                </a>
                <button type="button" class="code-btn-copy-instant" onclick="window.copyToClipboard('${safeMainCodeJs}', 'Enlace')">
                    <i class='bx bx-copy'></i> Copiar enlace
                </button>
            </div>
        `
        : `
            <div class="code-result-digits">${escapeCodeUiHtml(latest.code)}</div>
            <button type="button" class="code-btn-copy-instant" onclick="window.copyToClipboard('${safeMainCodeJs}', 'Código de verificación')">
                <i class='bx bx-copy'></i> Copiar Código al Instante
            </button>
        `;

    return `
        <div class="code-result-hero">
            <div class="code-result-meta-top">
                <i class='bx bx-time-five'></i> Recibido: ${escapeCodeUiHtml(timeBadge)}
            </div>
            <div style="font-size:11.5px; font-weight:700; color:var(--mac-text-secondary); text-transform:uppercase; letter-spacing:0.06em;">
                ${escapeCodeUiHtml(data.ruleName || (latestLinkUrl ? 'Enlace de Verificación' : 'Código de Verificación'))}
            </div>
            ${mainResultContentHtml}
            ${techDetailsHtml}
        </div>
        ${olderHtml}
    `;
};

// --- VISTA PÚBLICA EXTERNA (?codigos=ALIAS_O_UID) + AUTO-ACTUALIZACIÓN CADA 25S ---
const PUBLIC_CODE_POLL_INTERVAL_MS = 25000;
let _publicCodePollIntervalId = null;
let _publicCodePollStartedAt = 0;
let _publicCodePollQueryKey = '';
let _publicCodePollInFlight = false;
let _publicCodePollListenersBound = false;

const isPublicCodesViewVisible = () => {
    const viewEl = document.getElementById('publicCodesView');
    if (!viewEl) return false;
    return viewEl.style.display !== 'none' && getComputedStyle(viewEl).display !== 'none';
};

const buildPublicPollQueryKey = (emailStr, ruleIdStr) => {
    return `${normalizeEmailForMatch(emailStr)}::${String(ruleIdStr || '')}`;
};

window.stopPublicCodeAutoPolling = (showManualStopNote = false) => {
    if (_publicCodePollIntervalId) {
        clearInterval(_publicCodePollIntervalId);
        _publicCodePollIntervalId = null;
    }
    _publicCodePollStartedAt = 0;
    _publicCodePollQueryKey = '';
    _publicCodePollInFlight = false;

    if (showManualStopNote) {
        const statusEl = document.getElementById('publicCodePollStatusText');
        if (statusEl) {
            statusEl.textContent = 'Búsqueda automática pausada. Pulsa "Consultar Código Ahora" para reanudar.';
        }
        const pillEl = document.getElementById('publicCodeAutoPollPill');
        if (pillEl) {
            pillEl.style.opacity = '0.6';
            pillEl.innerHTML = `<i class='bx bx-pause-circle'></i> <span>Auto-actualización detenida</span>`;
        }
        const stopBtn = document.getElementById('btnStopPublicCodePoll');
        if (stopBtn) stopBtn.style.display = 'none';
    }
};

const bindPublicCodesLifecycleCleanup = () => {
    if (_publicCodePollListenersBound) return;
    _publicCodePollListenersBound = true;

    const emailInput = document.getElementById('publicCodesTargetEmail');
    if (emailInput) {
        emailInput.addEventListener('input', () => {
            if (!_publicCodePollQueryKey) return;
            const currentKey = buildPublicPollQueryKey(emailInput.value, _selectedPublicRuleId);
            if (currentKey !== _publicCodePollQueryKey) {
                window.stopPublicCodeAutoPolling();
            }
        });
    }

    window.addEventListener('pagehide', () => window.stopPublicCodeAutoPolling());
    window.addEventListener('beforeunload', () => window.stopPublicCodeAutoPolling());
    window.addEventListener('popstate', () => {
        const params = new URLSearchParams(window.location.search);
        if (!params.get('codigos') || !isPublicCodesViewVisible()) {
            window.stopPublicCodeAutoPolling();
        }
    });
};

const renderPublicCodesWaitingHtml = (messageText, windowMins) => {
    return `
        <div class="code-waiting-autopoll-card">
            <div class="code-autopoll-pill" id="publicCodeAutoPollPill">
                <span class="code-autopoll-dot"></span>
                <span>Buscando automáticamente cada 25 s · Ventana de ${escapeCodeUiHtml(windowMins)} min</span>
            </div>
            <strong class="code-waiting-title">Esperando la llegada del código...</strong>
            <p class="code-waiting-desc">${escapeCodeUiHtml(messageText || 'Solicita el código en tu aplicación; se mostrará aquí en grande automáticamente en cuanto llegue.')}</p>
            <div class="code-autopoll-meta">
                <span id="publicCodePollStatusText">Próxima revisión automática en 25 s (sin necesidad de recargar)</span>
                <button type="button" id="btnStopPublicCodePoll" class="code-autopoll-stop-btn" onclick="window.stopPublicCodeAutoPolling(true)">Detener</button>
            </div>
        </div>
    `;
};

const startPublicCodeAutoPolling = (targetEmail, ruleId, windowMinutes) => {
    window.stopPublicCodeAutoPolling();
    const maxDurationMs = Math.min(30, Math.max(5, Number(windowMinutes) || 15)) * 60 * 1000;
    _publicCodePollStartedAt = Date.now();
    _publicCodePollQueryKey = buildPublicPollQueryKey(targetEmail, ruleId);

    _publicCodePollIntervalId = setInterval(async () => {
        if (!isPublicCodesViewVisible()) {
            window.stopPublicCodeAutoPolling();
            return;
        }

        const currentEmailVal = document.getElementById('publicCodesTargetEmail')?.value?.trim() || '';
        const liveKey = buildPublicPollQueryKey(currentEmailVal, _selectedPublicRuleId);
        if (!currentEmailVal || liveKey !== _publicCodePollQueryKey) {
            window.stopPublicCodeAutoPolling();
            return;
        }

        if (Date.now() - _publicCodePollStartedAt >= maxDurationMs) {
            window.stopPublicCodeAutoPolling();
            const statusEl = document.getElementById('publicCodePollStatusText');
            if (statusEl) {
                statusEl.textContent = `Tiempo automático finalizado (${windowMinutes} min). Pulsa "Consultar Código Ahora" si solicitaste uno nuevo.`;
            }
            const pillEl = document.getElementById('publicCodeAutoPollPill');
            if (pillEl) {
                pillEl.style.opacity = '0.7';
                pillEl.innerHTML = `<i class='bx bx-time'></i> <span>Ventana de espera completada</span>`;
            }
            const stopBtn = document.getElementById('btnStopPublicCodePoll');
            if (stopBtn) stopBtn.style.display = 'none';
            return;
        }

        if (document.visibilityState === 'hidden' || _publicCodePollInFlight) {
            return;
        }

        await window.submitPublicCodeLookup({ isAutoPoll: true });
    }, PUBLIC_CODE_POLL_INTERVAL_MS);
};

window.selectPublicCodeRule = (ruleId) => {
    if (_selectedPublicRuleId && _selectedPublicRuleId !== ruleId) {
        window.stopPublicCodeAutoPolling();
    }
    _selectedPublicRuleId = ruleId;
    document.querySelectorAll('#publicCodesRulesGrid .code-rule-pick-card').forEach(card => {
        card.classList.toggle('is-selected', card.dataset.ruleId === ruleId);
    });
};

window.checkPublicCodesView = async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const codigosParam = urlParams.get('codigos');
    if (!codigosParam) return;

    ['authView', 'appView', 'adminView', 'publicStoreView', 'clientPortalView', 'planesPublicView'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    document.body.classList.remove('logged-in');

    const viewEl = document.getElementById('publicCodesView');
    if (!viewEl) return;
    window.stopPublicCodeAutoPolling();
    bindPublicCodesLifecycleCleanup();
    viewEl.style.display = 'block';

    const gridEl = document.getElementById('publicCodesRulesGrid');
    if (gridEl) gridEl.innerHTML = `<p style="font-size:12.5px; color:var(--mac-text-secondary);">Cargando servicios disponibles...</p>`;

    try {
        const seller = await window.resolveUserByAliasOrUid(codigosParam);
        if (!seller || !seller.uid) {
            if (gridEl) gridEl.innerHTML = `<p style="color:var(--mac-red); font-size:13px;">❌ Enlace no encontrado. Verifica la dirección con tu vendedor.</p>`;
            return;
        }

        _publicCodesSellerData = seller;
        document.title = `${seller.name || 'Códigos'} - Verificación`;

        const logoEl = document.getElementById('publicCodesLogo');
        if (logoEl && seller.logoUrl) {
            logoEl.src = seller.logoUrl;
            logoEl.style.display = 'block';
        }
        const nameEl = document.getElementById('publicCodesStoreName');
        if (nameEl) nameEl.textContent = seller.name || 'Centro de Códigos';

        const waBtn = document.getElementById('publicCodesSupportWaBtn');
        if (waBtn && seller.phone) {
            const cleanWa = String(seller.phone).replace(/[^\d]/g, '');
            if (cleanWa) {
                waBtn.href = `https://wa.me/${cleanWa}?text=${encodeURIComponent('Hola, necesito ayuda para consultar mi código de verificación.')}`;
                waBtn.style.display = 'inline-flex';
            }
        }

        const enabledRules = getEffectiveSellerCodeRules(seller).filter(r => r && r.enabled !== false);
        if (enabledRules.length === 0) {
            if (gridEl) gridEl.innerHTML = `<p style="color:var(--mac-orange); font-size:13px;">Este vendedor aún no tiene reglas públicas habilitadas.</p>`;
            return;
        }

        _selectedPublicRuleId = enabledRules[0].id;
        const layoutEl = document.querySelector('#publicCodesView .public-codes-layout');
        if (layoutEl) layoutEl.classList.remove('has-results');

        if (gridEl) {
            gridEl.innerHTML = enabledRules.map((r, i) => {
                const lenLabel = r.longitudCodigo === 'link'
                    ? 'Enlace (URL)'
                    : (r.longitudCodigo === 'auto' ? 'Código automático' : `Código de ${r.longitudCodigo} dígitos`);
                const safeIdJs = String(r.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                const platColor = getPlatformColor(r.plataforma);
                return `
                    <div class="code-rule-pick-card ${i === 0 ? 'is-selected' : ''}" data-rule-id="${escapeCodeUiHtml(r.id)}" onclick="window.selectPublicCodeRule('${safeIdJs}')">
                        <div class="code-rule-pick-icon" style="--plat-color: ${platColor};"><i class='${getPlatformIconClass(r.plataforma)}'></i></div>
                        <div class="code-rule-pick-body">
                            <span class="code-rule-pick-name">${escapeCodeUiHtml(r.nombre || r.plataforma)}</span>
                            <span class="code-rule-pick-plat">${escapeCodeUiHtml(r.plataforma)} · ${escapeCodeUiHtml(lenLabel)}</span>
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        console.error("Error cargando vista pública de códigos:", err);
        if (gridEl) gridEl.innerHTML = `<p style="color:var(--mac-red); font-size:13px;">Error de conexión al cargar el centro de códigos.</p>`;
    }
};

window.submitPublicCodeLookup = async (opts = {}) => {
    const isAutoPoll = Boolean(opts && opts.isAutoPoll === true);

    if (!_publicCodesSellerData?.uid) {
        if (!isAutoPoll) window.showNotification("⚠️ Centro de códigos no válido.");
        return;
    }
    const emailInput = document.getElementById('publicCodesTargetEmail');
    const targetEmail = emailInput ? emailInput.value.trim() : '';
    if (!targetEmail || !targetEmail.includes('@')) {
        if (!isAutoPoll) {
            emailInput?.focus();
            window.showNotification("⚠️ Escribe el correo válido de la cuenta (ej. usuario@dominio.com).");
        }
        return;
    }
    if (!_selectedPublicRuleId) {
        if (!isAutoPoll) window.showNotification("⚠️ Selecciona una plataforma/regla.");
        return;
    }

    if (!isAutoPoll) {
        window.stopPublicCodeAutoPolling();
    } else if (_publicCodePollInFlight) {
        return;
    }

    let enabledRules = getEffectiveSellerCodeRules(_publicCodesSellerData).filter(r => r && r.enabled !== false);
    let chosenRule = enabledRules.find(r => r.id === _selectedPublicRuleId);

    let bindingCheck = validateEmailAgainstSellerBindings(_publicCodesSellerData, targetEmail, chosenRule?.plataforma || '');
    if (!bindingCheck.allowed && !isAutoPoll && _publicCodesSellerData?.uid) {
        // Refrescar datos del vendedor en caso de que acaba de guardar cambios en otra pestaña
        try {
            const freshSnap = await getDoc(doc(db, "users", _publicCodesSellerData.uid));
            if (freshSnap.exists()) {
                _publicCodesSellerData = { uid: _publicCodesSellerData.uid, ...freshSnap.data() };
                enabledRules = getEffectiveSellerCodeRules(_publicCodesSellerData).filter(r => r && r.enabled !== false);
                chosenRule = enabledRules.find(r => r.id === _selectedPublicRuleId) || chosenRule;
                bindingCheck = validateEmailAgainstSellerBindings(_publicCodesSellerData, targetEmail, chosenRule?.plataforma || '');
            }
        } catch (_) { }
    }

    if (!bindingCheck.allowed) {
        window.stopPublicCodeAutoPolling();
        const resBoxWarn = document.getElementById('publicCodesResultsBox');
        if (resBoxWarn) {
            const layoutEl = document.querySelector('#publicCodesView .public-codes-layout');
            if (layoutEl) layoutEl.classList.add('has-results');
            resBoxWarn.style.display = 'flex';
            resBoxWarn.innerHTML = `
                <div style="background: var(--mac-surface); border: 1px solid rgba(255, 59, 48, 0.4); border-radius: 16px; padding: 18px; text-align: center;">
                    <i class='bx bx-shield-x' style="font-size: 28px; color: var(--mac-red); display: block; margin-bottom: 6px;"></i>
                    <strong style="font-size: 14px; color: var(--mac-text-main); display: block; margin-bottom: 4px;">Correo no vinculado a esta plataforma</strong>
                    <p style="margin: 0; font-size: 12.5px; color: var(--mac-text-secondary); line-height: 1.45;">${escapeCodeUiHtml(bindingCheck.message)}</p>
                </div>
            `;
        }
        return;
    }

    const btn = document.getElementById('btnPublicCodesSearch');
    const resBox = document.getElementById('publicCodesResultsBox');
    const origHtml = btn ? btn.innerHTML : '';
    const sellerWindowMins = Math.min(30, Math.max(5, parseInt(_publicCodesSellerData?.imapWindowMinutes, 10) || 15));

    _publicCodePollInFlight = true;

    if (!isAutoPoll) {
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class='bx bx-loader-alt bx-spin'></i> Buscando correo reciente...`;
        }
        if (resBox) {
            resBox.style.display = 'none';
            resBox.innerHTML = '';
        }
    } else {
        const statusEl = document.getElementById('publicCodePollStatusText');
        if (statusEl) statusEl.textContent = 'Revisando buzón automáticamente...';
    }

    try {
        const response = await fetch('https://bot.panelagc.com/api/get-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                vendedorId: _publicCodesSellerData.uid,
                ruleId: _selectedPublicRuleId,
                platformName: chosenRule?.plataforma || '',
                targetEmail
            })
        });
        const data = await response.json();

        if (!isPublicCodesViewVisible()) {
            window.stopPublicCodeAutoPolling();
            return;
        }

        if (resBox) {
            const layoutEl = document.querySelector('#publicCodesView .public-codes-layout');
            if (layoutEl) layoutEl.classList.add('has-results');
            resBox.style.display = 'flex';

            if (data.status === 'success') {
                window.stopPublicCodeAutoPolling();
                resBox.innerHTML = window.buildCodeLookupResultHtml(data);
                if (typeof window.playAgcSound === 'function') window.playAgcSound('save');
                if (window.innerWidth <= 768) {
                    setTimeout(() => resBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
                }
            } else if (!response.ok || data.codeStatus === 'imap_error' || data.codeStatus === 'blocked' || String(data.message || '').includes('🛡️')) {
                // Error de autenticación/configuración IMAP (HTTP 400/500), correo no autorizado (403) o bloqueo anti-robo: detener auto-refresco de inmediato
                window.stopPublicCodeAutoPolling();
                const errTitle = response.status === 403
                    ? 'Correo no autorizado'
                    : (response.status >= 500 || response.status === 400 || data.codeStatus === 'imap_error'
                        ? 'Error de configuración o buzón IMAP'
                        : 'Consulta bloqueada');
                resBox.innerHTML = `
                    <div style="background: var(--mac-surface); border: 1px solid rgba(255, 59, 48, 0.4); border-radius: 16px; padding: 18px; text-align: center;">
                        <i class='bx bx-error-circle' style="font-size: 28px; color: var(--mac-red); display: block; margin-bottom: 6px;"></i>
                        <strong style="font-size: 14px; color: var(--mac-text-main); display: block; margin-bottom: 4px;">${escapeCodeUiHtml(errTitle)}</strong>
                        <p style="margin: 0; font-size: 12.5px; color: var(--mac-text-secondary); line-height: 1.45;">${escapeCodeUiHtml(data.message || 'Verifica la configuración del buzón con tu proveedor.')}</p>
                    </div>
                `;
            } else {
                if (!isAutoPoll) {
                    resBox.innerHTML = renderPublicCodesWaitingHtml(data.message, sellerWindowMins);
                    startPublicCodeAutoPolling(targetEmail, _selectedPublicRuleId, sellerWindowMins);
                    if (window.innerWidth <= 768) {
                        setTimeout(() => resBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
                    }
                } else {
                    const nowTimeStr = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                    const statusEl = document.getElementById('publicCodePollStatusText');
                    if (statusEl) {
                        statusEl.textContent = `Última revisión: ${nowTimeStr} · Próxima búsqueda en 25 s`;
                    }
                }
            }
        }
    } catch (err) {
        console.error("Error consultando /api/get-code:", err);
        if (!isAutoPoll) {
            window.showNotification("❌ No se pudo conectar con el servidor de códigos.");
        } else {
            const statusEl = document.getElementById('publicCodePollStatusText');
            if (statusEl) statusEl.textContent = 'Reintentando conexión automáticamente en 25 s...';
        }
    } finally {
        _publicCodePollInFlight = false;
        if (!isAutoPoll && btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml || `<i class='bx bx-search-alt-2'></i> Consultar Código Ahora`;
        }
    }
};

// --- SELECTOR INTEGRADO DENTRO DEL PORTAL DE CLIENTES (?portal=...) ---
window._portalSelectedRuleId = '';
window.selectModalPortalCodeRule = (ruleId) => {
    window._portalSelectedRuleId = ruleId;
    document.querySelectorAll('#swalPortalRulesGrid .code-rule-pick-card').forEach(el => {
        el.classList.toggle('is-selected', el.dataset.ruleId === ruleId);
    });
};

window.openPortalCodeSelectorModal = async (defaultEmail = '', platName = '', accessLevel = 'Perfil') => {
    const seller = window._activePortalSellerData;
    if (!seller || !seller.uid) {
        return window.showNotification("⚠️ No se encontraron datos del vendedor en el portal.");
    }

    const allEnabledRules = getEffectiveSellerCodeRules(seller).filter(r => r && r.enabled !== false);
    const basePortalPlat = getBasePlatformName(platName);

    // Priorizar reglas que coincidan con la plataforma (o plataforma base sin sufijo "(2)") de esa tarjeta
    const matchingPlatRules = allEnabledRules.filter(r =>
        (platName && platformsMatchForBinding(r.plataforma, platName)) ||
        (basePortalPlat && platformsMatchForBinding(getBasePlatformName(r.plataforma), basePortalPlat))
    );
    const rulesToOffer = matchingPlatRules.length > 0 ? matchingPlatRules : allEnabledRules;
    window._portalSelectedRuleId = rulesToOffer[0]?.id || '';

    const rulesCardsHtml = rulesToOffer.length > 0
        ? `<div id="swalPortalRulesGrid" class="code-rule-pick-grid" style="margin-top:8px;">
            ${rulesToOffer.map((r, idx) => {
                const safeRId = String(r.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                const platColor = getPlatformColor(r.plataforma);
                return `
                    <div class="code-rule-pick-card ${idx === 0 ? 'is-selected' : ''}" data-rule-id="${escapeCodeUiHtml(r.id)}" onclick="window.selectModalPortalCodeRule('${safeRId}')">
                        <div class="code-rule-pick-icon" style="--plat-color: ${platColor};"><i class='${getPlatformIconClass(r.plataforma)}'></i></div>
                        <div class="code-rule-pick-body">
                            <span class="code-rule-pick-name">${escapeCodeUiHtml(r.nombre || r.plataforma)}</span>
                            <span class="code-rule-pick-plat">${escapeCodeUiHtml(r.plataforma)}</span>
                        </div>
                    </div>
                `;
            }).join('')}
           </div>`
        : '';

    const initialMail = (defaultEmail && defaultEmail !== '-') ? defaultEmail : '';

    const { value: formData } = await Swal.fire({
        title: '🔎 Solicitar Código de Acceso',
        html: `
            <div style="text-align: left; display: flex; flex-direction: column; gap: 12px;">
                <div>
                    <label style="font-size: 12px; font-weight: 700; color: var(--mac-text-main); display: block; margin-bottom: 5px;">Correo de la cuenta:</label>
                    <input id="swal-portal-code-email" type="text" inputmode="email" name="agc_portal_code_mail" class="imap-input" value="${escapeCodeUiHtml(initialMail)}" placeholder="cuenta@dominio.com" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other">
                </div>
                ${rulesCardsHtml ? `<div><label style="font-size: 12px; font-weight: 700; color: var(--mac-text-main); display: block;">Tipo de código:</label>${rulesCardsHtml}</div>` : ''}
            </div>
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Buscar Código',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#007AFF',
        width: 520,
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
        preConfirm: async () => {
            const mailVal = document.getElementById('swal-portal-code-email')?.value?.trim() || '';
            if (!mailVal || !mailVal.includes('@')) {
                Swal.showValidationMessage('Ingresa un correo válido de la cuenta.');
                return false;
            }
            const chosenPortalRule = rulesToOffer.find(r => r.id === window._portalSelectedRuleId);
            const platToCheck = chosenPortalRule?.plataforma || basePortalPlat || platName || '';
            let bindRes = validateEmailAgainstSellerBindings(seller, mailVal, platToCheck);
            if (!bindRes.allowed && seller?.uid) {
                try {
                    const freshSnap = await getDoc(doc(db, "users", seller.uid));
                    if (freshSnap.exists()) {
                        Object.assign(seller, freshSnap.data());
                        bindRes = validateEmailAgainstSellerBindings(seller, mailVal, platToCheck);
                    }
                } catch (_) { }
            }
            if (!bindRes.allowed) {
                Swal.showValidationMessage(bindRes.message);
                return false;
            }
            return { targetEmail: mailVal, ruleId: window._portalSelectedRuleId || '' };
        }
    });

    if (!formData) return;

    Swal.fire({
        title: 'Buscando código...',
        html: `Verificando correos recientes para <b>${escapeCodeUiHtml(formData.targetEmail)}</b>...`,
        allowOutsideClick: false,
        background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
        color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000',
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        const response = await fetch('https://bot.panelagc.com/api/get-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                vendedorId: seller.uid,
                ruleId: formData.ruleId,
                platformName: basePortalPlat || platName,
                saleType: accessLevel,
                targetEmail: formData.targetEmail
            })
        });
        const data = await response.json();

        if (data.status === 'success') {
            const isLinkRes = Boolean(data.isLink || data.link || /^https?:\/\//i.test(String(data.code || '').trim()));
            Swal.fire({
                title: isLinkRes ? '✅ Enlace Recibido' : '✅ Código Recibido',
                html: window.buildCodeLookupResultHtml(data),
                confirmButtonText: 'Listo',
                confirmButtonColor: '#007AFF',
                width: isLinkRes ? 520 : 500,
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            });
        } else {
            Swal.fire({
                icon: 'warning',
                title: 'Aún no disponible',
                text: data.message || 'No se encontró un código reciente válido.',
                confirmButtonColor: '#007AFF',
                background: document.body.classList.contains('dark-mode') ? '#1c1c1e' : '#ffffff',
                color: document.body.classList.contains('dark-mode') ? '#ffffff' : '#000000'
            });
        }
    } catch (err) {
        Swal.fire('Error', 'No se pudo conectar con el servidor de códigos IMAP.', 'error');
    }
};

window.checkPublicCodesView();

/* =========================================================
   NIEVE SUTIL Y DISCRETA EN LAS 3 VISTAS PÚBLICAS
========================================================= */
(() => {
    const isViewDisplayed = (id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        if (el.style && el.style.display === 'none') return false;
        try {
            return window.getComputedStyle(el).display !== 'none';
        } catch (_) {
            return el.style.display !== 'none';
        }
    };

    const PUBLIC_SNOW_STORAGE_KEY = 'agc_public_snow_paused';
    const PUBLIC_SNOW_VIEWS = ['publicStoreView', 'clientPortalView', 'publicCodesView'];
    const PRIVATE_PANEL_VIEWS = ['appView', 'adminView'];
    const SNOWFLAKE_COUNT = 20;
    let _snowParticlesInitialized = false;

    window.isPublicSnowPaused = () => {
        try {
            return localStorage.getItem(PUBLIC_SNOW_STORAGE_KEY) === 'true';
        } catch (_) {
            return false;
        }
    };

    const ensurePublicSnowParticles = (overlay) => {
        if (_snowParticlesInitialized || !overlay) return;
        _snowParticlesInitialized = true;
        overlay.innerHTML = '';
        const frag = document.createDocumentFragment();

        for (let i = 0; i < SNOWFLAKE_COUNT; i++) {
            const flake = document.createElement('span');
            flake.className = 'public-snowflake';
            const leftPct = ((i * 100) / SNOWFLAKE_COUNT + ((i * 7) % 5) + 1.5) % 97 + 1.5;
            const sizePx = 3.2 + ((i * 3) % 4) * 0.85; // 3.2px a 5.75px
            const durationSec = 14 + ((i * 5) % 10);   // 14s a 23s (caída lenta y elegante)
            const delaySec = -((i * 3.7) % durationSec);
            const opacityVal = (0.28 + ((i * 3) % 5) * 0.065).toFixed(2); // 0.28 a 0.54
            const driftPx = ((i % 2 === 0 ? 1 : -1) * (10 + (i * 3) % 14));

            flake.style.left = `${leftPct.toFixed(2)}%`;
            flake.style.width = `${sizePx.toFixed(2)}px`;
            flake.style.height = `${sizePx.toFixed(2)}px`;
            flake.style.opacity = opacityVal;
            flake.style.animationDuration = `${durationSec}s`;
            flake.style.animationDelay = `${delaySec.toFixed(2)}s`;
            flake.style.setProperty('--snow-drift', `${driftPx}px`);
            frag.appendChild(flake);
        }
        overlay.appendChild(frag);
    };

    window.updatePublicSnowButtonsUI = () => {
        const paused = window.isPublicSnowPaused();
        document.querySelectorAll('.public-snow-toggle-btn').forEach(btn => {
            btn.classList.toggle('is-paused', paused);
            btn.setAttribute('aria-pressed', String(!paused));
            btn.title = paused ? 'Activar nieve navideña' : 'Pausar nieve navideña';
        });
    };

    window.syncPublicSnowVisibility = () => {
        const overlay = document.getElementById('publicSnowOverlay');
        window.updatePublicSnowButtonsUI();
        if (!overlay) return;

        const inPrivatePanel = PRIVATE_PANEL_VIEWS.some(id => isViewDisplayed(id));
        const inAllowedPublicView = !inPrivatePanel && PUBLIC_SNOW_VIEWS.some(id => isViewDisplayed(id));

        if (!inAllowedPublicView) {
            overlay.style.display = 'none';
            return;
        }

        ensurePublicSnowParticles(overlay);
        const paused = window.isPublicSnowPaused();
        overlay.classList.toggle('is-paused', paused);
        overlay.style.display = paused ? 'none' : 'block';
    };

    window.togglePublicSnow = () => {
        const nextPaused = !window.isPublicSnowPaused();
        try {
            localStorage.setItem(PUBLIC_SNOW_STORAGE_KEY, nextPaused ? 'true' : 'false');
        } catch (_) {}
        window.syncPublicSnowVisibility();
    };

    const bindPublicViewsObserver = () => {
        window.syncPublicSnowVisibility();

        if (typeof MutationObserver !== 'function') return;
        const watchedIds = [
            'publicStoreView',
            'clientPortalView',
            'publicCodesView',
            'appView',
            'adminView',
            'authView',
            'publicPlanesView',
            'publicReferencesView'
        ];
        const observer = new MutationObserver(() => {
            window.syncPublicSnowVisibility();
        });
        watchedIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) observer.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
        });
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindPublicViewsObserver);
    } else {
        bindPublicViewsObserver();
    }
})();
