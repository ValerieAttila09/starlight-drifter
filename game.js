"use strict";

const canvas = document.querySelector("#game-canvas");
const ctx = canvas.getContext("2d");
const canvasWrap = document.querySelector("#canvas-wrap");
const overlay = document.querySelector("#game-overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const playButton = document.querySelector("#play-button");
const playButtonLabel = document.querySelector("#play-button-label");
const spaceHint = document.querySelector("#space-hint");
const scoreValue = document.querySelector("#score-value");
const bestValue = document.querySelector("#best-value");
const recordValue = document.querySelector("#record-value");
const sectorValue = document.querySelector("#sector-value");
const leaderboardList = document.querySelector("#leaderboard-list");
const qualityLabel = document.querySelector("#quality-label");
const soundButton = document.querySelector("#sound-button");
const soundIcon = document.querySelector("#sound-icon");
const soundLabel = document.querySelector("#sound-label");

const STAT_KEY = "best-score";
const LOCAL_BEST_KEY = "starlight-drifter-best";
const QUALITY_COUNTS = { low: 46, medium: 92, high: 148 };
const STAR_COUNTS = { low: 75, medium: 135, high: 210 };
const random = (min, max) => Math.random() * (max - min) + min;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const padded = (value) => String(value).padStart(3, "0");

let width = 0;
let height = 0;
let pixelRatio = 1;
let quality = "high";
let state = "ready";
let score = 0;
let bestScore = loadBestScore();
let sector = 1;
let speed = 176;
let lastTime = 0;
let elapsed = 0;
let spawnClock = 0;
let spawnInterval = 1.55;
let shakeTime = 0;
let shakeStrength = 0;
let actionHeld = false;
let steerDirection = 1;
let pointerHeld = false;
let particles = [];
let stars = [];
let gates = [];
let audioContext = null;
let soundEnabled = true;
let engineClock = 0;
let audioReady = false;

const ship = { x: 0.5, angle: 0, y: 0.77 };

function loadBestScore() {
  try {
    const value = Number(localStorage.getItem(LOCAL_BEST_KEY));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch (error) {
    console.error("Could not load the local high score.", error);
    return 0;
  }
}

function saveBestScore(value) {
  try {
    localStorage.setItem(LOCAL_BEST_KEY, String(value));
  } catch (error) {
    console.error("Could not save the local high score.", error);
  }
}

function updateHud() {
  scoreValue.textContent = padded(score);
  bestValue.textContent = padded(bestScore);
  recordValue.textContent = padded(bestScore);
  sectorValue.textContent = String(sector).padStart(2, "0");
}

function qualityFromPatch() {
  const value = window.patch?.quality;
  return value === "low" || value === "medium" || value === "high" ? value : "high";
}

function setQuality(value) {
  quality = value === "low" || value === "medium" || value === "high" ? value : "high";
  qualityLabel.textContent = `QUALITY: ${quality.toUpperCase()}`;
  if (width > 0) resizeStars();
  const maximum = QUALITY_COUNTS[quality];
  if (particles.length > maximum) particles.length = maximum;
}

function resizeCanvas() {
  const bounds = canvasWrap.getBoundingClientRect();
  width = Math.max(1, bounds.width);
  height = Math.max(1, bounds.height);
  pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ship.y = height * 0.77;
  resizeStars();
}

function resizeStars() {
  const count = STAR_COUNTS[quality];
  while (stars.length < count) {
    stars.push({
      x: random(0, Math.max(width, 1)),
      y: random(0, Math.max(height, 1)),
      depth: random(0.25, 1),
      radius: random(0.45, 1.55),
      phase: random(0, Math.PI * 2),
    });
  }
  stars.length = Math.min(stars.length, count);
}

function setOverlay(visible) {
  overlay.classList.toggle("is-hidden", !visible);
}

function createAudio() {
  if (audioContext) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (AudioContextClass) audioContext = new AudioContextClass();
}

function wakeAudio() {
  if (!soundEnabled) return;
  createAudio();
  if (audioContext && audioContext.state === "suspended") {
    audioContext.resume().catch((error) => console.error("Could not resume game audio.", error));
  }
}

function tone(frequency, duration, type = "sine", volume = 0.045, slide = 0) {
  if (!soundEnabled || !audioContext || audioContext.state !== "running") return;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  if (slide) oscillator.frequency.exponentialRampToValueAtTime(Math.max(35, frequency + slide), now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
}

function playCrystalSound() {
  tone(720, 0.18, "sine", 0.055, 440);
  window.setTimeout(() => tone(970, 0.15, "sine", 0.027, 220), 55);
}

function playCrashSound() {
  tone(155, 0.36, "sawtooth", 0.07, -110);
  tone(72, 0.42, "triangle", 0.055, -28);
}

function setSoundEnabled(enabled) {
  soundEnabled = enabled;
  soundButton.setAttribute("aria-pressed", String(enabled));
  soundButton.setAttribute("aria-label", enabled ? "Matikan suara" : "Nyalakan suara");
  soundIcon.textContent = enabled ? "♫" : "♪";
  soundLabel.textContent = enabled ? "SUARA ON" : "SUARA OFF";
  if (enabled) wakeAudio();
}

function startGame() {
  wakeAudio();
  state = "playing";
  score = 0;
  sector = 1;
  speed = 176;
  spawnInterval = 1.55;
  spawnClock = 0;
  elapsed = 0;
  shakeTime = 0;
  particles = [];
  gates = [];
  ship.x = 0.5;
  ship.angle = 0;
  ship.y = height * 0.77;
  steerDirection = 1;
  gates.push(createGate(-42));
  updateHud();
  setOverlay(false);
}

function createGate(y) {
  const previous = gates.length ? gates[gates.length - 1].center : 0.5;
  const center = clamp(previous + random(-0.27, 0.27), 0.22, 0.78);
  const gapWidth = Math.max(0.185, 0.37 - (sector - 1) * 0.017);
  return {
    y,
    center,
    gapWidth,
    crystalY: y,
    crystalOffset: random(-0.035, 0.035),
    crystalTaken: false,
    passed: false,
    phase: random(0, Math.PI * 2),
  };
}

function updateDifficulty() {
  const nextSector = Math.floor(score / 10) + 1;
  if (nextSector !== sector) {
    sector = nextSector;
    tone(420, 0.24, "triangle", 0.035, 320);
    spawnInterval = Math.max(0.78, 1.55 - (sector - 1) * 0.055);
  }
  speed = 176 + (sector - 1) * 18;
  updateHud();
}

function addScore(amount) {
  score += amount;
  updateDifficulty();
}

function burst(x, y, color, amount) {
  const cap = QUALITY_COUNTS[quality];
  const available = Math.max(0, cap - particles.length);
  const count = Math.min(amount, available);
  for (let i = 0; i < count; i += 1) {
    const angle = random(0, Math.PI * 2);
    const velocity = random(28, 155);
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      life: random(0.28, 0.76),
      maxLife: 0,
      size: random(1, 3.2),
      color,
    });
    particles[particles.length - 1].maxLife = particles[particles.length - 1].life;
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const particle = particles[i];
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= Math.pow(0.25, dt);
    particle.vy *= Math.pow(0.25, dt);
    if (particle.life <= 0) particles.splice(i, 1);
  }
}

function finishGame() {
  if (state !== "playing") return;
  state = "over";
  actionHeld = false;
  pointerHeld = false;
  shakeTime = 0.34;
  shakeStrength = 7;
  burst(ship.x * width, ship.y, "#ff8198", quality === "low" ? 16 : 34);
  playCrashSound();

  const newBest = score > bestScore;
  if (newBest) {
    bestScore = score;
    saveBestScore(bestScore);
  }
  updateHud();

  overlayTitle.innerHTML = "FLIGHT<br><span>OVER</span>";
  overlayCopy.innerHTML = `Skor penerbangan: <strong>${score}</strong><br>${newBest ? "Rekor baru! Mengirim skor ke papan global..." : "Lepas landas lagi dan pecahkan rekor."}`;
  playButtonLabel.textContent = "MAIN LAGI";
  spaceHint.innerHTML = "ATAU TEKAN <kbd>SPASI</kbd>";
  setOverlay(true);
  if (newBest && score > 0) submitHighScore(score);
}

async function submitHighScore(value) {
  if (!window.patch) return;
  try {
    if (window.patch) {
      const player = await window.patch.getPlayer({ signIn: true, reason: "new_high_score" });
      if (!player) {
        overlayCopy.innerHTML = `Rekor lokal: <strong>${value}</strong><br>Masuk ke Patch untuk mengirim skor ke ranking global.`;
        return;
      }
    }
    if (window.patch) {
      const keptScore = await window.patch.score(STAT_KEY, value);
      overlayCopy.innerHTML = `Skor penerbangan: <strong>${value}</strong><br>Rekor global tersimpan: ${keptScore}.`;
      await refreshLeaderboard();
    }
  } catch (error) {
    console.error("Could not submit the high score to Patch.", error);
    overlayCopy.innerHTML = `Rekor lokal: <strong>${value}</strong><br>Skor global belum tersimpan. Coba lagi saat koneksi tersedia.`;
    leaderboardList.innerHTML = '<p class="board-message">Papan skor belum tersedia. Periksa koneksi lalu coba lagi.</p>';
  }
}

function renderLeaderboard(board) {
  const entries = Array.isArray(board?.entries) ? board.entries.slice(0, 5) : [];
  if (entries.length === 0) {
    leaderboardList.innerHTML = '<p class="board-message">Belum ada catatan. Jadilah pilot pertama di ranking!</p>';
    return;
  }

  leaderboardList.replaceChildren();
  for (const entry of entries) {
    const row = document.createElement("div");
    row.className = "board-row";
    const rank = document.createElement("span");
    rank.className = "board-rank";
    rank.textContent = String(entry.rank).padStart(2, "0");
    const name = document.createElement("span");
    name.className = "board-name";
    name.textContent = entry.player?.name || entry.player?.handle || "Pilot";
    const value = document.createElement("span");
    value.className = "board-score";
    value.textContent = Number(entry.value).toLocaleString("id-ID");
    row.append(rank, name, value);
    leaderboardList.append(row);
  }
}

async function refreshLeaderboard() {
  if (!window.patch) {
    leaderboardList.innerHTML = '<p class="board-message">Papan global aktif saat game dimainkan di Patch.gg.</p>';
    return;
  }
  try {
    if (window.patch) {
      const board = await window.patch.leaderboard(STAT_KEY, { limit: 5 });
      renderLeaderboard(board);
    }
  } catch (error) {
    console.error("Could not load the Patch leaderboard.", error);
    leaderboardList.innerHTML = '<p class="board-message">Papan skor belum dapat dimuat. Coba lagi sebentar.</p>';
  }
}

function handleActionStart() {
  if (actionHeld) return;
  actionHeld = true;
  steerDirection *= -1;
  if (state !== "playing") startGame();
}

function updateGame(dt) {
  if (state !== "playing") {
    updateParticles(dt);
    return;
  }
  elapsed += dt;
  const turnTarget = actionHeld ? steerDirection * 0.84 : 0;
  ship.angle += (turnTarget - ship.angle) * Math.min(1, dt * (actionHeld ? 5.5 : 8));
  ship.x += Math.sin(ship.angle) * (0.42 + (sector - 1) * 0.012) * dt;

  if (ship.x < 0.045 || ship.x > 0.955) {
    finishGame();
    updateParticles(dt);
    return;
  }

  spawnClock += dt;
  if (spawnClock >= spawnInterval) {
    spawnClock -= spawnInterval;
    gates.push(createGate(-38));
  }

  const shipY = ship.y;
  const shipX = ship.x * width;
  for (let i = gates.length - 1; i >= 0; i -= 1) {
    const gate = gates[i];
    gate.y += speed * dt;
    gate.crystalY += speed * dt;

    const gapCenter = gate.center * width;
    const gapHalf = (gate.gapWidth * width) / 2;
    if (Math.abs(gate.y - shipY) < 18 && Math.abs(shipX - gapCenter) > gapHalf - 10) {
      finishGame();
      break;
    }

    const crystalX = (gate.center + gate.crystalOffset) * width;
    if (!gate.crystalTaken && Math.abs(gate.crystalY - shipY) < 22 && Math.abs(crystalX - shipX) < 25) {
      gate.crystalTaken = true;
      addScore(2);
      burst(crystalX, shipY, "#69f6df", quality === "low" ? 8 : 16);
      playCrystalSound();
    }

    if (!gate.passed && gate.y > shipY + 20) {
      gate.passed = true;
      addScore(1);
    }
    if (gate.y > height + 60) gates.splice(i, 1);
  }

  engineClock += dt;
  if (engineClock >= (quality === "low" ? 0.09 : 0.055)) {
    engineClock = 0;
    burst(shipX - Math.sin(ship.angle) * 6, shipY + 15, Math.random() > 0.5 ? "#9a83ff" : "#6fe9e0", 1);
  }
  updateParticles(dt);
}

function drawBackdrop(time, dt) {
  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, "#11132a");
  background.addColorStop(0.52, "#0b1021");
  background.addColorStop(1, "#080d18");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.5, height * 0.52, 0, width * 0.5, height * 0.52, width * 0.72);
  glow.addColorStop(0, "rgba(92, 77, 170, 0.16)");
  glow.addColorStop(0.55, "rgba(37, 69, 111, 0.07)");
  glow.addColorStop(1, "rgba(7, 9, 18, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const driftSpeed = state === "playing" ? speed : 28;
  for (const star of stars) {
    star.y += driftSpeed * star.depth * dt;
    if (star.y > height + 4) {
      star.y = -4;
      star.x = random(0, width);
    }
    const twinkle = 0.55 + Math.sin(time * 1.7 + star.phase) * 0.25;
    ctx.globalAlpha = twinkle * (0.4 + star.depth * 0.55);
    ctx.fillStyle = star.depth > 0.75 ? "#c9c5ff" : "#78aaaF";
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.radius, 0, Math.PI * 2);
    ctx.fill();
    if (state === "playing" && star.depth > 0.82) {
      ctx.globalAlpha *= 0.26;
      ctx.fillRect(star.x - 0.5, star.y - 7 * star.depth, 1, 6 * star.depth);
    }
  }
  ctx.globalAlpha = 1;

  const horizon = height * 0.3;
  ctx.strokeStyle = "rgba(131, 133, 198, 0.045)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i += 1) {
    const progress = ((time * 0.17 + i / 7) % 1);
    const y = horizon + progress * progress * (height - horizon);
    ctx.globalAlpha = 0.14 + progress * 0.22;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawGate(gate, time) {
  const gapCenter = gate.center * width;
  const gapWidth = gate.gapWidth * width;
  const leftEdge = gapCenter - gapWidth / 2;
  const rightEdge = gapCenter + gapWidth / 2;
  const gateHeight = 24;
  const shimmer = 0.76 + Math.sin(time * 3 + gate.phase) * 0.15;

  ctx.save();
  ctx.shadowBlur = quality === "low" ? 4 : 14;
  ctx.shadowColor = "rgba(151, 123, 255, 0.42)";
  const obstacleFill = ctx.createLinearGradient(0, gate.y - gateHeight, 0, gate.y + gateHeight);
  obstacleFill.addColorStop(0, "rgba(48, 43, 91, 0.96)");
  obstacleFill.addColorStop(0.48, "rgba(35, 37, 76, 0.98)");
  obstacleFill.addColorStop(1, "rgba(21, 30, 58, 0.96)");
  ctx.fillStyle = obstacleFill;
  ctx.fillRect(0, gate.y - gateHeight / 2, Math.max(0, leftEdge), gateHeight);
  ctx.fillRect(rightEdge, gate.y - gateHeight / 2, Math.max(0, width - rightEdge), gateHeight);

  ctx.shadowBlur = quality === "low" ? 2 : 8;
  ctx.strokeStyle = `rgba(170, 146, 255, ${shimmer})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, gate.y + gateHeight / 2);
  ctx.lineTo(leftEdge, gate.y + gateHeight / 2);
  ctx.moveTo(rightEdge, gate.y + gateHeight / 2);
  ctx.lineTo(width, gate.y + gateHeight / 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(102, 240, 224, 0.64)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(leftEdge, gate.y - gateHeight / 2);
  ctx.lineTo(leftEdge, gate.y + gateHeight / 2);
  ctx.moveTo(rightEdge, gate.y - gateHeight / 2);
  ctx.lineTo(rightEdge, gate.y + gateHeight / 2);
  ctx.stroke();

  ctx.globalAlpha = 0.3;
  ctx.fillStyle = "#d7d0ff";
  ctx.fillRect(0, gate.y - gateHeight / 2, Math.max(0, leftEdge), 1);
  ctx.fillRect(rightEdge, gate.y - gateHeight / 2, Math.max(0, width - rightEdge), 1);
  ctx.restore();

  if (!gate.crystalTaken) {
    const crystalX = (gate.center + gate.crystalOffset) * width;
    const crystalY = gate.crystalY;
    const rotation = time * 1.8 + gate.phase;
    ctx.save();
    ctx.translate(crystalX, crystalY);
    ctx.rotate(rotation);
    if (quality !== "low") {
      ctx.shadowColor = "rgba(102, 240, 224, 0.88)";
      ctx.shadowBlur = 17;
    }
    ctx.fillStyle = "#73f2df";
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 8);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(234, 255, 250, 0.88)";
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(2, 0);
    ctx.lineTo(0, 3);
    ctx.lineTo(-2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawShip(time) {
  const x = ship.x * width;
  const y = ship.y;
  const angle = ship.angle * 0.52;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (quality !== "low") {
    const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 32);
    aura.addColorStop(0, "rgba(117, 236, 227, 0.26)");
    aura.addColorStop(1, "rgba(117, 236, 227, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
  }

  const flameLength = 12 + Math.sin(time * 27) * 3;
  const flame = ctx.createLinearGradient(0, 8, 0, flameLength + 10);
  flame.addColorStop(0, "rgba(134, 234, 255, 0.86)");
  flame.addColorStop(1, "rgba(143, 116, 255, 0)");
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.moveTo(-3, 7);
  ctx.lineTo(0, flameLength + 10);
  ctx.lineTo(3, 7);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = "rgba(124, 236, 236, 0.65)";
  ctx.shadowBlur = quality === "low" ? 5 : 15;
  ctx.fillStyle = "#e2fbff";
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(8, 8);
  ctx.lineTo(0, 5);
  ctx.lineTo(-8, 8);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#8582d9";
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(3, 4);
  ctx.lineTo(0, 2);
  ctx.lineTo(-3, 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#7bf1e4";
  ctx.fillRect(-1, -3, 2, 4);
  ctx.restore();
}

function drawParticles() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const particle of particles) {
    const alpha = Math.max(0, particle.life / particle.maxLife);
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size * (0.55 + alpha * 0.45), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function frame(timeMs) {
  const now = timeMs / 1000;
  const dt = Math.min(0.04, lastTime ? now - lastTime : 0.016);
  lastTime = now;
  updateGame(dt);
  if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

  ctx.save();
  if (shakeTime > 0) {
    const strength = shakeStrength * (shakeTime / 0.34);
    ctx.translate(random(-strength, strength), random(-strength, strength));
  }
  drawBackdrop(now, dt);
  for (const gate of gates) drawGate(gate, now);
  drawParticles();
  if (state !== "over") drawShip(now);
  ctx.restore();

  requestAnimationFrame(frame);
}

playButton.addEventListener("click", () => {
  actionHeld = false;
  startGame();
});

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (pointerHeld) return;
  pointerHeld = true;
  canvas.setPointerCapture(event.pointerId);
  handleActionStart();
});

canvas.addEventListener("pointerup", () => {
  pointerHeld = false;
  actionHeld = false;
});

canvas.addEventListener("pointercancel", () => {
  pointerHeld = false;
  actionHeld = false;
});

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat) return;
  event.preventDefault();
  handleActionStart();
});

window.addEventListener("keyup", (event) => {
  if (event.code === "Space") actionHeld = false;
});

window.addEventListener("blur", () => {
  actionHeld = false;
  pointerHeld = false;
});

soundButton.addEventListener("click", () => setSoundEnabled(!soundEnabled));
window.addEventListener("resize", resizeCanvas);

if (window.patch) {
  setQuality(qualityFromPatch());
  if (typeof window.patch.addEventListener === "function") {
    window.patch.addEventListener("qualitychange", (event) => {
      const changedQuality = event?.detail?.quality || qualityFromPatch();
      setQuality(changedQuality);
    });
  }
} else {
  setQuality("high");
}

resizeCanvas();
updateHud();
setOverlay(true);
refreshLeaderboard();
requestAnimationFrame(frame);
