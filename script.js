(function () {
  'use strict';

  // Canvas and UI elements
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const startBtn = document.getElementById('startBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const muteBtn = document.getElementById('muteBtn');
  const confettiCanvas = document.getElementById('confetti');
  const confettiCtx = confettiCanvas ? confettiCanvas.getContext('2d') : null;
  const toastContainer = document.getElementById('toastContainer');
  const floatLayer = document.getElementById('floatLayer');
  const progressRing = document.getElementById('progressRing');
  const ringText = progressRing ? progressRing.querySelector('.ring-text') : null;
  const ringFg = progressRing ? progressRing.querySelector('.ring-fg') : null;
  const settingsPanel = document.getElementById('settingsPanel');
  const reduceEffectsInput = document.getElementById('reduceEffects');
  const highContrastInput = document.getElementById('highContrast');
  const muteToggleInput = document.getElementById('muteToggle');
  const closeSettingsBtn = document.getElementById('closeSettings');
  const endOverlay = document.getElementById('endOverlay');
  const finalScoreEl = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const maxStreakEl = document.getElementById('maxStreak');
  const playAgainBtn = document.getElementById('playAgainBtn');
  const onboarding = document.getElementById('onboarding');
  const onboardingStart = document.getElementById('onboardingStart');
  const welcomeBack = document.getElementById('welcomeBack');
  const welcomeStart = document.getElementById('welcomeStart');
  const dpad = document.getElementById('dpad');

  // Grid configuration
  const CELL_SIZE = 50;              // pixels per grid cell (bigger snake/grid)
  const GRID_COUNT = canvas.width / CELL_SIZE; // 400/25 = 16

  // Colors (kept minimal)
  const COLOR_BG = '#0b0b0b';
  const COLOR_GRID = 'rgba(255,255,255,0.10)';
  let snakeColor = '#60a5fa';
  const COLOR_SNAKE_OUTLINE = 'rgba(255,255,255,0.15)';
  const COLOR_FOOD = '#2dd4bf';

  // Game state
  /** @type {{x:number,y:number}[]} */
  let snake = [];
  /** @type {{x:number,y:number}} */
  let food = { x: 0, y: 0 };
  /** @type {{x:number,y:number}} */
  let direction = { x: 1, y: 0 }; // moving right initially
  /** @type {{x:number,y:number}} */
  let nextDirection = { x: 1, y: 0 };
  let score = 0;
  let loopId = null;
  let running = false;
  let directionChangedThisTick = false;
  let growSegments = 0;

  // Milestones / streaks
  let lastEatAt = 0;
  let streak = 0;
  let maxStreak = 0;

  // Settings & persistence
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let effectsEnabled = !prefersReducedMotion;
  let muted = false;
  let highContrast = false;
  let paletteIndex = 0;
  const palettesDefault = ['#60a5fa', '#f59e0b', '#a78bfa', '#34d399', '#f472b6'];
  const palettesHighContrast = ['#1e90ff', '#ff8c00', '#9932cc', '#00fa9a', '#ff1493'];

  // Progress ring setup
  const ringCircumference = 2 * Math.PI * 16; // r=16
  if (ringFg) {
    ringFg.setAttribute('stroke-dasharray', String(ringCircumference));
    ringFg.setAttribute('stroke-dashoffset', String(ringCircumference));
  }

  // Audio (simple tones)
  let audioCtx = null;
  function initAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
  }
  function playTone(freq, durationMs, type = 'sine', gainVal = 0.05) {
    if (muted) return;
    if (!audioCtx) initAudio();
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = gainVal;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    setTimeout(() => { try { osc.stop(); } catch {} osc.disconnect(); gain.disconnect(); }, durationMs);
  }
  function playEat() { playTone(600, 60, 'square', 0.04); }
  function playMilestone() { playTone(440, 120, 'sawtooth', 0.06); }

  // Fixed speed (constant throughout)
  const TICK_MS = 250; // keep identical to current simple version

  // Public controls
  startBtn.addEventListener('click', () => {
    if (!running) {
      startGame();
    } else {
      // Allow restart at any time
      stopLoop();
      startGame();
    }
  });

  if (playAgainBtn) {
    playAgainBtn.addEventListener('click', () => {
      endOverlay && (endOverlay.hidden = true);
      startBtn.click();
    });
  }

  if (welcomeStart) {
    welcomeStart.addEventListener('click', () => {
      welcomeBack && (welcomeBack.hidden = true);
      startBtn.click();
    });
  }

  // Settings UI
  if (settingsBtn && settingsPanel) {
    settingsBtn.addEventListener('click', () => {
      settingsPanel.hidden = false;
    });
  }
  if (closeSettingsBtn && settingsPanel) {
    closeSettingsBtn.addEventListener('click', () => {
      settingsPanel.hidden = true;
    });
  }
  if (reduceEffectsInput) {
    reduceEffectsInput.addEventListener('change', () => {
      effectsEnabled = !reduceEffectsInput.checked && !prefersReducedMotion;
      persistSettings();
    });
  }
  if (highContrastInput) {
    highContrastInput.addEventListener('change', () => {
      highContrast = highContrastInput.checked;
      updatePaletteFromSettings();
      persistSettings();
    });
  }
  if (muteToggleInput) {
    muteToggleInput.addEventListener('change', () => {
      muted = muteToggleInput.checked;
      updateMuteUI();
      persistSettings();
    });
  }
  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      muted = !muted;
      if (muteToggleInput) muteToggleInput.checked = muted;
      updateMuteUI();
      persistSettings();
    });
  }

  // Prevent reverse direction and throttling multiple changes per tick
  window.addEventListener('keydown', (e) => {
    const key = e.key;
    if (key === 'ArrowUp') {
      queueDirection(0, -1);
    } else if (key === 'ArrowDown') {
      queueDirection(0, 1);
    } else if (key === 'ArrowLeft') {
      queueDirection(-1, 0);
    } else if (key === 'ArrowRight') {
      queueDirection(1, 0);
    } else if (key === ' ') {
      // Space toggles start/restart for convenience
      startBtn.click();
    }
  });

  // D-pad controls
  if (dpad) {
    dpad.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const dir = target.getAttribute('data-dir');
      if (!dir) return;
      if (dir === 'up') queueDirection(0, -1);
      if (dir === 'down') queueDirection(0, 1);
      if (dir === 'left') queueDirection(-1, 0);
      if (dir === 'right') queueDirection(1, 0);
    });
  }

  function startGame() {
    // Reset state
    snake = [
      { x: 8, y: 10 },
      { x: 7, y: 10 },
      { x: 6, y: 10 },
    ];
    direction = { x: 1, y: 0 };
    nextDirection = { x: 1, y: 0 };
    score = 0;
    updateScore(0);
    placeFood();
    running = true;
    startBtn.textContent = 'Restart';
    growSegments = 0;
    streak = 0;
    maxStreak = 0;
    lastEatAt = 0;
    endOverlay && (endOverlay.hidden = true);
    updateProgressRing(0);
    updatePaletteFromSettings();
    startLoop();
    recordFirstAndLastPlay('start');
  }

  function startLoop() {
    if (loopId) clearInterval(loopId);
    loopId = setInterval(tick, TICK_MS);
  }

  function stopLoop() {
    if (loopId) {
      clearInterval(loopId);
      loopId = null;
    }
    running = false;
  }

  function tick() {
    directionChangedThisTick = false;
    // Apply any queued direction if not opposite
    if (!isOpposite(nextDirection, direction)) {
      direction = { ...nextDirection };
    }

    moveSnake();
    const hit = checkCollision();
    if (hit) {
      gameOver();
      return;
    }
    drawFrame();
  }

  function drawFrame() {
    // Clear background
    ctx.fillStyle = COLOR_BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawGrid();
    drawFood();
    drawSnake();
  }

  function drawSnake() {
    for (let i = 0; i < snake.length; i++) {
      const segment = snake[i];
      const x = segment.x * CELL_SIZE;
      const y = segment.y * CELL_SIZE;
      const radius = Math.max(4, CELL_SIZE * 0.25);
      // shadow
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2;
      // body
      roundedRectPath(x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2, radius);
      ctx.fillStyle = snakeColor;
      ctx.fill();
      // outline for subtle depth
      ctx.lineWidth = 1;
      ctx.strokeStyle = COLOR_SNAKE_OUTLINE;
      ctx.stroke();
      // reset shadow for subsequent operations to avoid compounding
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }

    // Draw eyes on head
    const head = snake[0];
    if (head) {
      const hx = head.x * CELL_SIZE;
      const hy = head.y * CELL_SIZE;
      const eyeR = Math.max(2, Math.floor(CELL_SIZE * 0.12));
      const offset = Math.max(3, Math.floor(CELL_SIZE * 0.2));
      const centerX = hx + CELL_SIZE / 2;
      const centerY = hy + CELL_SIZE / 2;
      // Determine eye positions based on current direction
      let ex1, ey1, ex2, ey2;
      if (direction.x === 1) { // right
        ex1 = centerX + offset; ey1 = centerY - offset / 2;
        ex2 = centerX + offset; ey2 = centerY + offset / 2;
      } else if (direction.x === -1) { // left
        ex1 = centerX - offset; ey1 = centerY - offset / 2;
        ex2 = centerX - offset; ey2 = centerY + offset / 2;
      } else if (direction.y === 1) { // down
        ex1 = centerX - offset / 2; ey1 = centerY + offset;
        ex2 = centerX + offset / 2; ey2 = centerY + offset;
      } else { // up
        ex1 = centerX - offset / 2; ey1 = centerY - offset;
        ex2 = centerX + offset / 2; ey2 = centerY - offset;
      }
      ctx.fillStyle = '#ffffff';
      drawCircle(ex1, ey1, eyeR);
      drawCircle(ex2, ey2, eyeR);
      ctx.fillStyle = '#0b0b0b';
      drawCircle(ex1, ey1, eyeR * 0.4);
      drawCircle(ex2, ey2, eyeR * 0.4);
    }
  }

  function drawFood() {
    const x = food.x * CELL_SIZE;
    const y = food.y * CELL_SIZE;
    const r = Math.max(4, CELL_SIZE * 0.25);
    // subtle glow
    ctx.shadowColor = 'rgba(45,212,191,0.5)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    roundedRectPath(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4, r);
    ctx.fillStyle = COLOR_FOOD;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }

  function moveSnake() {
    const head = snake[0];
    let newHead = { x: head.x + direction.x, y: head.y + direction.y };

    // Wrap-around at edges
    if (newHead.x < 0) newHead.x = GRID_COUNT - 1;
    if (newHead.y < 0) newHead.y = GRID_COUNT - 1;
    if (newHead.x >= GRID_COUNT) newHead.x = 0;
    if (newHead.y >= GRID_COUNT) newHead.y = 0;

    // Eating?
    const isEating = newHead.x === food.x && newHead.y === food.y;
    snake.unshift(newHead);
    if (isEating) {
      onEat(newHead);
    } else {
      if (growSegments > 0) {
        growSegments -= 1;
      } else {
        snake.pop();
      }
    }
  }

  function checkCollision() {
    const head = snake[0];
    // Self collision (skip head at index 0)
    for (let i = 1; i < snake.length; i++) {
      if (snake[i].x === head.x && snake[i].y === head.y) {
        return true;
      }
    }
    return false;
  }

  function drawGrid() {
    ctx.strokeStyle = COLOR_GRID;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 1; i < GRID_COUNT; i++) {
      const pos = i * CELL_SIZE + 0.5; // align to pixel grid for crisp lines
      // vertical
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, canvas.height);
      // horizontal
      ctx.moveTo(0, pos);
      ctx.lineTo(canvas.width, pos);
    }
    ctx.stroke();
  }

  function onEat(headPosition) {
    score += 1;
    updateScore(score);
    growSegments += 1; // grow by one
    placeFood();
    playEat();
    showFloat('+1', headPosition);

    const now = performance.now();
    if (now - lastEatAt <= 5000) {
      streak += 1;
    } else {
      streak = 1;
    }
    lastEatAt = now;
    if (streak > maxStreak) maxStreak = streak;

    updateProgressRing(score);

    if (score % 5 === 0) {
      if (effectsEnabled) {
        showConfetti(500);
        if (navigator.vibrate) navigator.vibrate(30);
      }
      showToast(`Milestone ${score}!${streak >= 2 ? `  Streak x${streak}` : ''}`);
      playMilestone();
    }
    if (score % 10 === 0) {
      paletteIndex = (paletteIndex + 1) % getPalettes().length;
      snakeColor = getPalettes()[paletteIndex];
    }
  }

  function updateProgressRing(currentScore) {
    if (!ringFg || !ringText) return;
    const progressInGroup = currentScore % 5;
    const percent = progressInGroup / 5; // 0..1
    const offset = ringCircumference * (1 - percent);
    ringFg.setAttribute('stroke-dashoffset', String(offset));
    ringText.textContent = `${Math.round(percent * 100)}%`;
  }

  function showFloat(text, headPosition) {
    if (!floatLayer || !effectsEnabled) return;
    const el = document.createElement('div');
    el.className = 'float';
    el.textContent = text;
    const x = headPosition.x * CELL_SIZE + CELL_SIZE / 2 - 6;
    const y = headPosition.y * CELL_SIZE + CELL_SIZE / 2 - 6;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    floatLayer.appendChild(el);
    requestAnimationFrame(() => {
      el.style.transform = 'translateY(-18px)';
      el.style.opacity = '0';
    });
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 400);
  }

  function showToast(message, duration = 800) {
    if (!toastContainer) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, duration);
  }

  // Confetti overlay
  let confettiRAF = null;
  function showConfetti(ms) {
    if (!confettiCtx || !effectsEnabled) return;
    const particles = createConfettiParticles(120);
    const start = performance.now();
    function frame(t) {
      const elapsed = t - start;
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      particles.forEach(p => {
        p.vy += 0.05;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vr;
        drawConfettiParticle(p);
      });
      if (elapsed < ms) {
        confettiRAF = requestAnimationFrame(frame);
      } else {
        confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        confettiRAF = null;
      }
    }
    if (confettiRAF) cancelAnimationFrame(confettiRAF);
    confettiRAF = requestAnimationFrame(frame);
  }

  function createConfettiParticles(n) {
    const colors = ['#fde047', '#60a5fa', '#fb7185', '#34d399', '#f472b6'];
    const arr = [];
    for (let i = 0; i < n; i++) {
      arr.push({
        x: Math.random() * confettiCanvas.width,
        y: -10,
        vx: (Math.random() - 0.5) * 2,
        vy: Math.random() * 1 + 1,
        size: Math.random() * 4 + 2,
        color: colors[i % colors.length],
        rotation: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.2,
      });
    }
    return arr;
  }
  function drawConfettiParticle(p) {
    confettiCtx.save();
    confettiCtx.translate(p.x, p.y);
    confettiCtx.rotate(p.rotation);
    confettiCtx.fillStyle = p.color;
    confettiCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
    confettiCtx.restore();
  }

  function roundedRectPath(x, y, w, h, r) {
    const rr = Math.min(r, Math.min(w, h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawCircle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
  }

  function placeFood() {
    // Always place on an empty cell
    while (true) {
      const x = Math.floor(Math.random() * GRID_COUNT);
      const y = Math.floor(Math.random() * GRID_COUNT);
      const onSnake = snake.some(seg => seg.x === x && seg.y === y);
      if (!onSnake) {
        food = { x, y };
        return;
      }
    }
  }

  function queueDirection(x, y) {
    if (directionChangedThisTick) return; // only one change per tick
    const candidate = { x, y };
    if (isOpposite(candidate, direction)) return; // disallow 180° turns
    nextDirection = candidate;
    directionChangedThisTick = true;
  }

  function isOpposite(a, b) {
    return a.x === -b.x && a.y === -b.y;
  }

  function updateScore(val) {
    scoreEl.textContent = String(val);
  }

  function gameOver() {
    stopLoop();
    // Draw final frame
    drawFrame();
    if (endOverlay && finalScoreEl && bestScoreEl && maxStreakEl) {
      const best = Number(localStorage.getItem('bestScore') || '0');
      const newBest = Math.max(best, score);
      localStorage.setItem('bestScore', String(newBest));
      finalScoreEl.textContent = String(score);
      bestScoreEl.textContent = String(newBest);
      maxStreakEl.textContent = String(maxStreak);
      endOverlay.hidden = false;
    }
    recordFirstAndLastPlay('end');
  }

  // Initial draw (idle state)
  drawFrame();
  // Load settings and onboarding flows
  loadSettings();
  maybeShowOnboarding();
  maybeShowWelcomeBack();

  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem('snakeSettings') || '{}');
      if (typeof s.muted === 'boolean') muted = s.muted;
      if (typeof s.highContrast === 'boolean') highContrast = s.highContrast;
      if (typeof s.effectsEnabled === 'boolean') {
        effectsEnabled = s.effectsEnabled && !prefersReducedMotion;
      } else {
        effectsEnabled = !prefersReducedMotion;
      }
    } catch {}
    if (reduceEffectsInput) reduceEffectsInput.checked = !effectsEnabled;
    if (highContrastInput) highContrastInput.checked = highContrast;
    if (muteToggleInput) muteToggleInput.checked = muted;
    updateMuteUI();
    updatePaletteFromSettings();
  }
  function persistSettings() {
    const payload = { muted, highContrast, effectsEnabled };
    localStorage.setItem('snakeSettings', JSON.stringify(payload));
  }
  function updateMuteUI() {
    if (muteBtn) {
      muteBtn.textContent = muted ? '🔇' : '🔊';
      muteBtn.setAttribute('aria-pressed', String(muted));
    }
  }
  function getPalettes() { return highContrast ? palettesHighContrast : palettesDefault; }
  function updatePaletteFromSettings() {
    const palettes = getPalettes();
    snakeColor = palettes[paletteIndex % palettes.length];
  }

  if (onboarding && onboardingStart) {
    onboardingStart.addEventListener('click', () => {
      onboarding.hidden = true;
      startBtn.click();
      localStorage.setItem('onboardingSeen', '1');
    });
  }
  function maybeShowOnboarding() {
    const seen = localStorage.getItem('onboardingSeen') === '1';
    if (!seen && onboarding) {
      onboarding.hidden = false;
      setTimeout(() => { if (onboarding && !running) onboarding.hidden = true; }, 20000);
    }
  }

  function recordFirstAndLastPlay() {
    const now = Date.now();
    if (!localStorage.getItem('firstPlayAt')) localStorage.setItem('firstPlayAt', String(now));
    localStorage.setItem('lastPlayAt', String(now));
  }
  function maybeShowWelcomeBack() {
    const last = Number(localStorage.getItem('lastPlayAt') || '0');
    if (!last || !welcomeBack) return;
    const hours = (Date.now() - last) / 3600000;
    if (hours >= 24 && hours <= 48) {
      welcomeBack.hidden = false;
      setTimeout(() => { if (welcomeBack) welcomeBack.hidden = true; }, 8000);
    }
  }
})();


