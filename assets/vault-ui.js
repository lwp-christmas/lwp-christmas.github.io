import { unlock } from './crypto.js';

const COOLDOWN_MS = 1000;
const DOOR_SWING_MS = 740;
const REDUCED_SWING_MS = 220;

const reducedMotionQuery = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : { matches: false };

function prefersReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

function vibrate(pattern) {
  try {
    if (navigator && typeof navigator.vibrate === 'function' && navigator.userActivation?.hasBeenActive !== false) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on browsers that block or lack vibration support.
  }
}

function storageKey(id) {
  return `hunt:${id}`;
}

function readSavedPin(id) {
  try {
    const value = window.localStorage.getItem(storageKey(id));
    if (typeof value === 'string' && /^\d+$/.test(value)) {
      return value;
    }
  } catch {
    // Ignore storage access errors (private mode, blocked storage).
  }
  return null;
}

function writeSavedPin(id, pin) {
  try {
    window.localStorage.setItem(storageKey(id), pin);
  } catch {
    // Ignore quota / private-mode storage errors.
  }
}

function clearSavedPin(id) {
  try {
    window.localStorage.removeItem(storageKey(id));
  } catch {
    // Ignore storage access errors.
  }
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderClueMarkdown(source) {
  const escaped = escapeHtml(source ?? '').replace(/\r\n?/g, '\n');
  return escaped
    .replace(/\*\*\*(\S(?:[^*\n]*?\S)?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(\S(?:[^\n]*?\S)?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(\S(?:[^*\n]*?\S)?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
}

function isSafeImageSrc(src) {
  return typeof src === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(src.trim());
}

function createConfettiController(canvas) {
  let rafId = null;
  let particles = [];

  function stop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    particles = [];
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.hidden = true;
    }
  }

  function launch() {
    if (!canvas || prefersReducedMotion()) return;
    stop();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.hidden = false;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette = ['#f2cf7e', '#d4a853', '#fff4d4', '#38c97a', '#cbd3df', '#e59a4a'];
    const origins = [
      { x: width * 0.2, y: height * 0.28, angleMin: -1.15, angleMax: -0.35 },
      { x: width * 0.8, y: height * 0.28, angleMin: -2.79, angleMax: -1.99 },
      { x: width * 0.5, y: height * 0.18, angleMin: -2.4, angleMax: -0.74 },
    ];

    particles = [];
    for (let i = 0; i < 110; i++) {
      const origin = origins[i % origins.length];
      const angle = origin.angleMin + Math.random() * (origin.angleMax - origin.angleMin);
      const speed = 4.5 + Math.random() * 7.5;
      particles.push({
        x: origin.x + (Math.random() - 0.5) * 24,
        y: origin.y + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        w: 6 + Math.random() * 5,
        h: 3.5 + Math.random() * 4,
        color: palette[i % palette.length],
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.08 + Math.random() * 0.14,
        life: 0,
        maxLife: 190 + Math.random() * 90,
      });
    }

    function frame() {
      ctx.clearRect(0, 0, width, height);
      let alive = 0;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.life += 1;
        if (p.life > p.maxLife || p.y > height + 30) continue;
        alive += 1;

        p.vx *= 0.985;
        p.vy = p.vy * 0.99 + 0.19;
        p.x += p.vx + Math.sin(p.tilt) * 0.45;
        p.y += p.vy;
        p.rot += p.vRot;
        p.tilt += p.vTilt;

        const fadeStart = p.maxLife * 0.72;
        const alpha = p.life > fadeStart
          ? Math.max(0, 1 - (p.life - fadeStart) / (p.maxLife - fadeStart))
          : 1;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.tilt));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (alive > 0) {
        rafId = requestAnimationFrame(frame);
      } else {
        stop();
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  return { launch, stop };
}

function initVault() {
  const root = document.getElementById('vault-app');
  if (!root) return;

  const vault = window.VAULT;
  const doorEl = document.getElementById('vault-door');
  const interiorEl = document.getElementById('vault-interior');
  const bezelEl = document.getElementById('pin-bezel');
  const slotsEl = document.getElementById('pin-slots');
  const statusTextEl = document.getElementById('pin-status-text');
  const countEl = document.getElementById('pin-count');
  const ledLabelEl = document.getElementById('vault-led-label');
  const keypadEl = document.getElementById('vault-keypad');
  const stageLabels = document.querySelectorAll('[data-stage-label]');
  const clueTextEl = document.getElementById('clue-text');
  const clueMediaEl = document.getElementById('clue-media');
  const clueImageBtn = document.getElementById('clue-image-btn');
  const clueImageEl = document.getElementById('clue-image');
  const celebrationEl = document.getElementById('celebration-plaque');
  const celebrationSubEl = document.getElementById('celebration-sub');
  const replayConfettiBtn = document.getElementById('replay-confetti-btn');
  const lockAgainBtn = document.getElementById('lock-again-btn');
  const lightboxEl = document.getElementById('clue-lightbox');
  const lightboxImgEl = document.getElementById('lightbox-img');
  const lightboxCloseBtn = document.getElementById('lightbox-close');
  const confettiCanvas = document.getElementById('confetti-canvas');

  if (!vault || typeof vault.pinLength !== 'number' || vault.pinLength < 1) {
    root.dataset.state = 'wrong';
    if (statusTextEl) statusTextEl.textContent = 'Vault configuration missing';
    if (keypadEl) {
      keypadEl.querySelectorAll('button').forEach((btn) => {
        btn.disabled = true;
      });
    }
    return;
  }

  const stageNum = Number.isFinite(vault.stage) ? vault.stage : 1;
  const totalNum = Number.isFinite(vault.total) ? vault.total : 12;
  const pinLength = Math.max(1, Math.floor(vault.pinLength));
  const vaultId = String(vault.id || `stage-${stageNum}`);

  const stageText = `Stage ${stageNum} of ${totalNum}`;
  stageLabels.forEach((el) => {
    el.textContent = stageText;
  });
  document.title = `Vault · ${stageText}`;
  if (celebrationSubEl) {
    celebrationSubEl.textContent = `All ${totalNum} vaults unlocked.`;
  }

  // Configure slot density so 1 to 16+ digits sit cleanly on 360px phones.
  let density = 'standard';
  if (pinLength >= 9) {
    density = 'multiline';
    const rows = Math.ceil(pinLength / 6);
    const cols = Math.ceil(pinLength / rows);
    slotsEl.style.setProperty('--pin-cols', String(cols));
  } else if (pinLength >= 7) {
    density = 'compact';
  }
  slotsEl.dataset.density = density;

  const slotNodes = [];
  slotsEl.textContent = '';
  for (let i = 0; i < pinLength; i++) {
    const slot = document.createElement('div');
    slot.className = 'pin-slot';
    slot.setAttribute('aria-hidden', 'true');
    const digitSpan = document.createElement('span');
    digitSpan.className = 'pin-slot-digit';
    slot.appendChild(digitSpan);
    slotsEl.appendChild(slot);
    slotNodes.push({ slot, digitSpan });
  }

  const keyButtons = Array.from(keypadEl.querySelectorAll('button[data-key]'));
  const confetti = createConfettiController(confettiCanvas);

  let state = 'idle'; // 'idle' | 'checking' | 'cooldown' | 'unlocked'
  let pin = '';
  let cooldownTimer = null;
  let doorTimer = null;
  let attemptToken = 0;

  function setKeypadDisabled(disabled) {
    keyButtons.forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function setStatus(nextState, message, ledText) {
    state = nextState;
    root.dataset.state = nextState;
    if (statusTextEl) statusTextEl.textContent = message;
    if (ledLabelEl && ledText !== undefined) ledLabelEl.textContent = ledText;
    setKeypadDisabled(nextState !== 'idle');
  }

  function renderSlots(justFilledIndex = -1) {
    for (let i = 0; i < pinLength; i++) {
      const { slot, digitSpan } = slotNodes[i];
      const ch = pin[i] || '';
      digitSpan.textContent = ch;
      slot.classList.toggle('is-filled', ch !== '');
      slot.classList.toggle('is-active', state === 'idle' && i === pin.length);

      if (i === justFilledIndex) {
        slot.classList.remove('is-just-filled');
        void slot.offsetWidth;
        slot.classList.add('is-just-filled');
      } else {
        slot.classList.remove('is-just-filled');
      }
    }

    if (countEl) {
      if (pinLength >= 7) {
        countEl.textContent = `${pin.length} / ${pinLength}`;
        countEl.hidden = false;
      } else {
        countEl.textContent = '';
        countEl.hidden = true;
      }
    }
  }

  function triggerBezelShake() {
    if (!bezelEl || prefersReducedMotion()) return;
    bezelEl.classList.remove('is-shaking');
    void bezelEl.offsetWidth;
    bezelEl.classList.add('is-shaking');
  }

  function openLightbox() {
    if (!lightboxEl || !lightboxImgEl || !clueImageEl || !clueImageEl.src) return;
    lightboxImgEl.src = clueImageEl.src;
    lightboxEl.hidden = false;
    if (lightboxCloseBtn) lightboxCloseBtn.focus();
  }

  function closeLightbox() {
    if (!lightboxEl || lightboxEl.hidden) return;
    lightboxEl.hidden = true;
    if (lightboxImgEl) lightboxImgEl.removeAttribute('src');
    if (clueImageBtn) clueImageBtn.focus();
  }

  function revealUnlocked(payload, { skipDoorSwing = false } = {}) {
    if (doorTimer !== null) {
      clearTimeout(doorTimer);
      doorTimer = null;
    }

    clueTextEl.innerHTML = renderClueMarkdown(payload.clue || '');

    if (isSafeImageSrc(payload.image)) {
      clueImageEl.src = payload.image;
      clueMediaEl.hidden = false;
    } else {
      clueImageEl.removeAttribute('src');
      clueMediaEl.hidden = true;
    }

    const isFinal = Boolean(payload.final);
    celebrationEl.hidden = !isFinal;

    setStatus('unlocked', 'Unlocked', 'Open');

    if (skipDoorSwing) {
      doorEl.hidden = true;
      doorEl.classList.remove('is-swinging-open', 'is-closing');
      doorEl.style.height = '';
      interiorEl.hidden = false;
      interiorEl.classList.remove('is-revealing');
    } else {
      const doorHeight = doorEl.getBoundingClientRect().height;
      interiorEl.hidden = false;
      interiorEl.classList.remove('is-revealing');
      void interiorEl.offsetWidth;
      interiorEl.classList.add('is-revealing');

      doorEl.style.height = `${doorHeight}px`;
      doorEl.classList.remove('is-closing', 'is-swinging-open');
      void doorEl.offsetWidth;
      doorEl.classList.add('is-swinging-open');

      const swingDuration = prefersReducedMotion() ? REDUCED_SWING_MS : DOOR_SWING_MS;
      doorTimer = setTimeout(() => {
        doorTimer = null;
        doorEl.hidden = true;
        doorEl.classList.remove('is-swinging-open');
        doorEl.style.height = '';
        interiorEl.classList.remove('is-revealing');
      }, swingDuration);
    }

    if (isFinal) {
      const delay = skipDoorSwing ? 80 : (prefersReducedMotion() ? 0 : 280);
      setTimeout(() => {
        if (state === 'unlocked') confetti.launch();
      }, delay);
    }

    interiorEl.focus({ preventScroll: true });
  }

  function startWrongCooldown() {
    vibrate([28, 45, 28]);
    pin = '';
    setStatus('cooldown', 'Wrong PIN — wait…', 'Denied');
    renderSlots();
    triggerBezelShake();

    if (cooldownTimer !== null) clearTimeout(cooldownTimer);
    cooldownTimer = setTimeout(() => {
      cooldownTimer = null;
      if (state === 'cooldown') {
        setStatus('idle', 'Enter PIN', 'Locked');
        renderSlots();
      }
    }, COOLDOWN_MS);
  }

  async function submitPin(candidate, { isAutoRestore = false } = {}) {
    const token = ++attemptToken;
    setStatus('checking', isAutoRestore ? 'Restoring vault…' : 'Checking…', 'Busy');
    renderSlots();

    let payload = null;
    try {
      payload = await unlock(vault, candidate);
    } catch {
      payload = null;
    }

    if (token !== attemptToken) return;

    if (payload && typeof payload === 'object') {
      writeSavedPin(vaultId, candidate);
      vibrate([18, 40, 32]);
      revealUnlocked(payload);
      return;
    }

    if (isAutoRestore) {
      clearSavedPin(vaultId);
      pin = '';
      setStatus('idle', 'Enter PIN', 'Locked');
      renderSlots();
      return;
    }

    startWrongCooldown();
  }

  function handleDigit(digit) {
    if (state !== 'idle' || pin.length >= pinLength) return;
    vibrate(10);
    const nextIndex = pin.length;
    pin += digit;
    renderSlots(nextIndex);

    if (pin.length === pinLength) {
      submitPin(pin);
    }
  }

  function handleBackspace() {
    if (state !== 'idle' || pin.length === 0) return;
    vibrate(8);
    pin = pin.slice(0, -1);
    renderSlots();
  }

  function handleClear() {
    if (state !== 'idle' || pin.length === 0) return;
    vibrate(12);
    pin = '';
    renderSlots();
  }

  function lockAgain() {
    attemptToken += 1;
    if (cooldownTimer !== null) {
      clearTimeout(cooldownTimer);
      cooldownTimer = null;
    }
    if (doorTimer !== null) {
      clearTimeout(doorTimer);
      doorTimer = null;
    }

    clearSavedPin(vaultId);
    confetti.stop();
    closeLightbox();

    clueTextEl.textContent = '';
    clueImageEl.removeAttribute('src');
    clueMediaEl.hidden = true;
    celebrationEl.hidden = true;

    pin = '';
    interiorEl.hidden = true;
    interiorEl.classList.remove('is-revealing');

    doorEl.hidden = false;
    doorEl.style.height = '';
    doorEl.classList.remove('is-swinging-open', 'is-closing');
    void doorEl.offsetWidth;
    doorEl.classList.add('is-closing');

    setStatus('idle', 'Enter PIN', 'Locked');
    renderSlots();
  }

  function flashKeyVisual(keyValue) {
    const btn = keypadEl.querySelector(`button[data-key="${keyValue}"]`);
    if (!btn || btn.disabled) return;
    btn.classList.add('is-pressed');
    setTimeout(() => btn.classList.remove('is-pressed'), 110);
  }

  keypadEl.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-key]');
    if (!btn || btn.disabled) return;
    const key = btn.dataset.key;
    if (key === 'clear') {
      handleClear();
    } else if (key === 'backspace') {
      handleBackspace();
    } else if (/^\d$/.test(key)) {
      handleDigit(key);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (!lightboxEl.hidden) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeLightbox();
      }
      return;
    }

    if (state !== 'idle') return;

    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      flashKeyVisual(event.key);
      handleDigit(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      flashKeyVisual('backspace');
      handleBackspace();
    } else if (event.key === 'Escape' || event.key === 'Delete') {
      event.preventDefault();
      flashKeyVisual('clear');
      handleClear();
    }
  });

  if (clueImageBtn) {
    clueImageBtn.addEventListener('click', openLightbox);
  }
  if (lightboxCloseBtn) {
    lightboxCloseBtn.addEventListener('click', closeLightbox);
  }
  if (lightboxEl) {
    lightboxEl.addEventListener('click', (event) => {
      if (event.target === lightboxEl) closeLightbox();
    });
  }
  if (replayConfettiBtn) {
    replayConfettiBtn.addEventListener('click', () => {
      vibrate(14);
      confetti.launch();
    });
  }
  if (lockAgainBtn) {
    lockAgainBtn.addEventListener('click', () => {
      vibrate(12);
      lockAgain();
    });
  }

  // Initial render + check for saved PIN to auto-unlock on revisit.
  setStatus('idle', 'Enter PIN', 'Locked');
  renderSlots();

  const savedPin = readSavedPin(vaultId);
  if (savedPin) {
    pin = savedPin.slice(0, pinLength);
    renderSlots();
    submitPin(savedPin, { isAutoRestore: true });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initVault);
} else {
  initVault();
}
