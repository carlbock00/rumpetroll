// Canvas setup
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const chatInput = document.getElementById('chatInput');
if (innerWidth <= 800) chatInput.placeholder = 'Chat';
const chatDisplay = document.getElementById('chatDisplay');
const selectionMenu = document.getElementById('selectionMenu');
const deathScreen = document.getElementById('deathScreen');
const upgradeBtn = document.getElementById('upgradeBtn');
const evolveBtn = document.getElementById('evolveBtn');
const supportBtn = document.getElementById('supportBtn');
const hibernateBtn = document.getElementById('hibernateBtn');
const farmBtn = document.getElementById('farmBtn');
const restartBtn = document.getElementById('restartBtn');
const typeStat = document.getElementById('typeStat');
const healthStat = document.getElementById('healthStat');
const strengthStat = document.getElementById('strengthStat');
const creatureList = document.getElementById('creatureList');
const upgradeMenu = document.getElementById('upgradeMenu');
const upgradeCloseBtn = document.getElementById('upgradeCloseBtn');

const testModeBtn = document.getElementById('testModeBtn');

// ===== Hibernation Menu =====
const hibernationMenu = document.getElementById('hibernationMenu');
const hibernationTimeLeft = document.getElementById('hibernationTimeLeft');
const hibernationTadpole = document.getElementById('hibernationTadpole');
const hibernationBacteria = document.getElementById('hibernationBacteria');
const hibernationCancelBtn = document.getElementById('hibernationCancelBtn');

// Flash a button to indicate an action can't be performed
function flashButton(button) {
  if (!button) return;

  // Store original styles
  const originalBackground = button.style.background;
  const originalBorderColor = button.style.borderColor;
  const originalTransform = button.style.transform;

  // Flash sequence
  let flashCount = 0;
  const maxFlashes = 3;
  const flashInterval = setInterval(() => {
    if (flashCount >= maxFlashes * 2) {
      // Restore original styles
      button.style.background = originalBackground;
      button.style.borderColor = originalBorderColor;
      button.style.transform = originalTransform;
      clearInterval(flashInterval);
      return;
    }

    if (flashCount % 2 === 0) {
      // Flash on - bright highlight
      button.style.background = 'rgba(255, 100, 100, 0.6)';
      button.style.borderColor = 'rgba(255, 150, 150, 0.9)';
      button.style.transform = 'scale(1.1)';
    } else {
      // Flash off - return to original
      button.style.background = originalBackground;
      button.style.borderColor = originalBorderColor;
      button.style.transform = originalTransform;
    }
    flashCount++;
  }, 100);
}

// ===== Hibernation Menu System =====
const sleepingCell = () => myTadpoles.find(t => t.isHibernating && selectedTadpoles.has(t.id));

function toggleHibernation(cell) {
  if (cell.isHibernating) return wakeUp(cell);
  const price = { nucleotide: 1 };
  if (!cell.canHibernate || cell.isSplitting || !hasItems(cell, price)) return;
  spendItems(cell, price);
  Object.assign(cell, { isHibernating: true, hibernationStartTime: Date.now(), offspring: 'tadpole' });
}

function wakeUp(cell) {
  Object.assign(cell, { isHibernating: false, hibernationStartTime: null, offspring: null });
}

// Something else to give birth to: it starts over
function chooseOffspring(type) {
  const cell = sleepingCell();
  if (cell && cell.offspring !== type) Object.assign(cell, { offspring: type, hibernationStartTime: Date.now() });
}

// The choice floats below the selected cell while it sleeps
function updateHibernationMenu() {
  const cell = sleepingCell();
  hibernationMenu.classList.toggle('hidden', !cell);
  if (!cell) return;
  const canBearBacteria = hasItems(cell, { ribozyme: 1 }); // Carried until the birth
  if (cell.offspring === 'bacteria' && !canBearBacteria) chooseOffspring('tadpole');
  hibernationBacteria.classList.toggle('locked', !canBearBacteria);
  hibernationBacteria.classList.toggle('selected', cell.offspring === 'bacteria');
  hibernationTadpole.classList.toggle('selected', cell.offspring !== 'bacteria');
  hibernationTimeLeft.textContent = `${Math.max(0, Math.ceil((cell.hibernationStartTime + hibernationDuration(cell) - Date.now()) / 1000))}s`;
  const x = (cell.renderX ?? cell.x) - camera.x + view.width / 2, y = (cell.renderY ?? cell.y) - camera.y + view.height / 2 + cell.radius * 1.3 + 22;
  hibernationMenu.style.transform = `translate(calc(${x.toFixed(1)}px - 50%), ${y.toFixed(1)}px)`;
}

document.getElementById('hibernationPrice').src = itemIcon('ribozyme');
hibernationTadpole.addEventListener('click', () => chooseOffspring('tadpole'));
hibernationBacteria.addEventListener('click', () => { if (!hibernationBacteria.classList.contains('locked')) chooseOffspring('bacteria'); });
hibernationCancelBtn.addEventListener('click', () => { const cell = sleepingCell(); if (cell) wakeUp(cell); });

// The sleep is over: the little one swims out through its mother's skin
function giveBirth(cell) {
  const asBacteria = cell.offspring === 'bacteria' && hasItems(cell, { ribozyme: 1 });
  if (asBacteria) spendItems(cell, { ribozyme: 1 });
  const angle = Terrain.openAngle(cell.x, cell.y, Cells.birthAngle(cell), cell.radius + 40, BACTERIA_RADIUS), at = Date.now();
  const child = {
    id: `${asBacteria ? 'bacteria_' : ''}${myId}_${at}`,
    x: cell.x, y: cell.y, renderX: cell.x, renderY: cell.y, vx: 0, vy: 0, angle,
    bornFrom: { id: cell.id, at, angle, x: cell.x, y: cell.y, radius: cell.radius },
    name: cell.name, food: 0, lastHit: 0, lastAttack: 0,
    ...(asBacteria
      ? { type: 'bacteria', color: '#7fbf7f', radius: BACTERIA_RADIUS, health: BACTERIA_MAX_HEALTH, maxHealth: BACTERIA_MAX_HEALTH, isFarming: false }
      : { type: 'tadpole', color: '#FFFFFF', radius: TADPOLE_RADIUS, health: MAX_HEALTH, score: 0 })
  };
  if (!asBacteria) initializeTadpole(child);
  myTadpoles.push(child);
  birthExtras(cell, child);
  syncCreaturesToServer(); // Immediately sync new creature
  wakeUp(cell);
  cell.gaveBirth = { at, angle, count: hasTech('twins') ? 2 : 1, size: child.radius };
  updateSelectionCount();
}

// ===== End Hibernation Menu System =====

// Tutorial system
const tutorialTooltip = document.getElementById('tutorialTooltip');
const tooltipText = document.getElementById('tooltipText');
const tooltipDismiss = document.getElementById('tooltipDismiss');
const tooltipArrow = tutorialTooltip.querySelector('.tooltip-arrow');

const tutorialSteps = [
  {
    id: 'movement',
    text: "Welcome, little one! Click anywhere to swim, or use Arrow Keys/WASD to explore.",
    trigger: 'immediate',
    dismissOn: 'movement' // Dismissed when player moves
  },
  {
    id: 'food',
    text: "Great! See those glowing orbs? Swim into them to collect plankton!",
    trigger: 'afterMovement',
    dismissOn: 'collectFood' // Dismissed when food is collected
  },
  {
    id: 'upgrade',
    text: "Nice catch! Open 'Upgrades' (U) to make your tadpole stronger!",
    trigger: 'hasFood',
    dismissOn: 'upgrade' // Dismissed when upgrade is purchased
  },
  {
    id: 'combat',
    text: "You're getting stronger! Watch out for cells - they're dangerous. Good luck!",
    trigger: 'afterUpgrade',
    dismissOn: 'timeout' // Auto-dismiss after a few seconds
  }
];

let tutorialState = {
  currentStep: 0,
  completed: JSON.parse(localStorage.getItem('tutorialCompleted') ?? 'true'), // Off by default, use /tutorial on to enable
  hasMoved: false,
  hasCollectedFood: false,
  hasUpgraded: false,
  movementDistance: 0,
  startPos: null,
  tooltipVisible: false,
  tooltipTimeout: null
};

function showTutorialTooltip(step) {
  if (tutorialState.completed) return;
  if (tutorialState.tooltipVisible) return; // Don't show if already showing

  const stepData = tutorialSteps[step];
  if (!stepData) return;

  tooltipText.textContent = stepData.text;
  tooltipDismiss.style.display = 'none'; // Hide the button

  // Set initial position above player (center of screen initially)
  const screenCenterX = view.width / 2;
  const screenCenterY = view.height / 2;
  const offset = 120;

  tutorialTooltip.style.left = screenCenterX + 'px';
  tutorialTooltip.style.top = (screenCenterY - offset) + 'px';
  tutorialTooltip.style.transform = 'translate(-50%, -100%)';
  tooltipArrow.style.display = 'block';
  tooltipArrow.style.left = '50%';
  tooltipArrow.style.bottom = '-10px';
  tooltipArrow.style.transform = 'translateX(-50%)';

  tutorialTooltip.classList.remove('hidden');
  tutorialState.tooltipVisible = true;

  // Auto-dismiss timeout for the last step
  if (stepData.dismissOn === 'timeout') {
    tutorialState.tooltipTimeout = setTimeout(() => {
      advanceTutorial();
    }, 5000);
  }
}

function updateTooltipPosition() {
  if (!tutorialState.tooltipVisible) return;
  if (myTadpoles.length === 0) return;
  if (!camera) return;

  const tad = myTadpoles[0];
  // Convert world position to screen position
  const screenX = (tad.x - camera.x) * camera.zoom + view.width / 2;
  const screenY = (tad.y - camera.y) * camera.zoom + view.height / 2;

  // Responsive tooltip sizing
  const tooltipWidth = Math.min(280, view.width * 0.8);
  const tooltipHeight = 80;
  const offset = Math.max(80, view.height * 0.1); // Distance above player

  let tooltipX = screenX;
  let tooltipY = screenY - offset;

  // Keep tooltip on screen
  tooltipX = Math.max(tooltipWidth / 2 + 10, Math.min(view.width - tooltipWidth / 2 - 10, tooltipX));
  tooltipY = Math.max(20, tooltipY);

  // If too close to top, put it below instead
  if (tooltipY < 60) {
    tooltipY = screenY + offset * 0.8;
    tooltipArrow.style.bottom = 'auto';
    tooltipArrow.style.top = '-10px';
    tooltipArrow.style.transform = 'translateX(-50%) rotate(180deg)';
    tutorialTooltip.style.transform = 'translate(-50%, 0)';
  } else {
    tooltipArrow.style.bottom = '-10px';
    tooltipArrow.style.top = 'auto';
    tooltipArrow.style.transform = 'translateX(-50%)';
    tutorialTooltip.style.transform = 'translate(-50%, -100%)';
  }

  tutorialTooltip.style.left = tooltipX + 'px';
  tutorialTooltip.style.top = tooltipY + 'px';
  tooltipArrow.style.display = 'block';
  tooltipArrow.style.left = '50%';
}

function hideTutorialTooltip() {
  tutorialTooltip.classList.add('hidden');
  tutorialState.tooltipVisible = false;
  if (tutorialState.tooltipTimeout) {
    clearTimeout(tutorialState.tooltipTimeout);
    tutorialState.tooltipTimeout = null;
  }
}

function advanceTutorial() {
  hideTutorialTooltip();
  tutorialState.currentStep++;

  if (tutorialState.currentStep >= tutorialSteps.length) {
    // Tutorial complete
    tutorialState.completed = true;
    localStorage.setItem('tutorialCompleted', 'true');
    return;
  }

  // Check if next step should show immediately
  checkTutorialTriggers();
}

function checkTutorialTriggers() {
  if (tutorialState.completed) return;
  if (tutorialState.currentStep >= tutorialSteps.length) return;

  const currentStepData = tutorialSteps[tutorialState.currentStep];

  switch (currentStepData.trigger) {
    case 'immediate':
      setTimeout(() => showTutorialTooltip(tutorialState.currentStep), 1000);
      break;
    case 'afterMovement':
      if (tutorialState.movementDistance > 200) {
        setTimeout(() => showTutorialTooltip(tutorialState.currentStep), 500);
      }
      break;
    case 'hasFood':
      if (tutorialState.hasCollectedFood) {
        setTimeout(() => showTutorialTooltip(tutorialState.currentStep), 500);
      }
      break;
    case 'afterUpgrade':
      if (tutorialState.hasUpgraded) {
        setTimeout(() => showTutorialTooltip(tutorialState.currentStep), 500);
      }
      break;
  }
}

function checkTutorialDismiss() {
  if (!tutorialState.tooltipVisible) return;
  if (tutorialState.currentStep >= tutorialSteps.length) return;

  const currentStepData = tutorialSteps[tutorialState.currentStep];

  switch (currentStepData.dismissOn) {
    case 'movement':
      if (tutorialState.movementDistance > 100) {
        advanceTutorial();
      }
      break;
    case 'collectFood':
      if (tutorialState.hasCollectedFood) {
        advanceTutorial();
      }
      break;
    case 'upgrade':
      if (tutorialState.hasUpgraded) {
        advanceTutorial();
      }
      break;
    // 'timeout' is handled in showTutorialTooltip
  }
}

function updateTutorialProgress() {
  if (tutorialState.completed) return;

  // Track movement distance
  if (myTadpoles.length > 0) {
    const tad = myTadpoles[0];
    if (!tutorialState.startPos) {
      tutorialState.startPos = { x: tad.x, y: tad.y };
    } else {
      const dx = tad.x - tutorialState.startPos.x;
      const dy = tad.y - tutorialState.startPos.y;
      tutorialState.movementDistance = Math.sqrt(dx * dx + dy * dy);
    }

    // Check if player collected food
    if ((tad.food || 0) > 0 && !tutorialState.hasCollectedFood) {
      tutorialState.hasCollectedFood = true;
    }
  }

  // Update tooltip position to follow player
  updateTooltipPosition();

  // Check if current step should be dismissed
  checkTutorialDismiss();

  // Check if next step should trigger
  checkTutorialTriggers();
}

// Tutorial dismiss button handler (fallback)
tooltipDismiss.addEventListener('click', advanceTutorial);

// Cell upgrade bonuses
const CELL_HEALTH_BONUSES = [30, 60, 90]; // Cumulative health bonus per level
const CELL_STRENGTH_BONUSES = [15, 30, 50, 75]; // Cumulative damage bonus per level (4 levels now)
const CELL_CAPACITY_BONUSES = [15, 30, 50]; // Cumulative capacity bonus per level
const CELL_SPEED_BONUSES = [0.15, 0.25, 0.40]; // Speed multiplier bonus per level

// Delegated click handler for creature list
creatureList.addEventListener('click', (e) => {
  // Find the creature item that was clicked
  let creatureItem = e.target;
  while (creatureItem && !creatureItem.classList.contains('creature-item')) {
    creatureItem = creatureItem.parentElement;
    if (creatureItem === creatureList || !creatureItem) {
      return;
    }
  }

  if (creatureItem && creatureItem.classList.contains('creature-item')) {
    const creatureIndex = parseInt(creatureItem.getAttribute('data-creature-index'));
    const creatureId = creatureItem.getAttribute('data-creature-id');

    // Find the actual creature object - prefer ID over index for robustness
    let tad = myTadpoles.find(t => t.id === creatureId);
    if (!tad && creatureIndex >= 0 && creatureIndex < myTadpoles.length) {
      tad = myTadpoles[creatureIndex]; // Fallback to index
    }
    if (!tad) {
      console.warn('Could not find creature with id:', creatureId, 'or index:', creatureIndex);
      return;
    }

    if (lineTo(tad)) return;

    if (pickForGroup(tad)) return;

    // Normal selection behavior
    const previousSelection = new Set(selectedTadpoles);

    if (e.shiftKey) {
      // Shift-click: toggle selection
      if (selectedTadpoles.has(tad.id)) {
        selectedTadpoles.delete(tad.id);
      } else {
        selectedTadpoles.add(tad.id);
      }
    } else {
      // Regular click: clear selection and select only this one
      selectGroup(tad);
    }

    // Clear move/attack targets when selection changes (not when adding to selection)
    let selectionChanged = false;
    if (selectedTadpoles.size !== previousSelection.size) {
      selectionChanged = true;
    } else {
      for (let id of selectedTadpoles) {
        if (!previousSelection.has(id)) {
          selectionChanged = true;
          break;
        }
      }
    }

    if (selectionChanged && !e.shiftKey) {
      // Clear commands for newly selected creatures (globals)
      moveTarget = null;
      attackTarget = null;
      // Also clear per-creature targets for the newly selected creatures
      // but don't clear targets for deselected creatures - they should continue their commands
      myTadpoles.forEach(t => {
        if (selectedTadpoles.has(t.id)) {
          t.moveTarget = null;
          t.attackTarget = null;
          t.collectFoodAt = null;
        }
      });
    }

    updateSelectionCount();

    // Show menu if any selected
    if (selectedTadpoles.size > 0) {
      selectionMenu.classList.remove('hidden');
    } else {
      selectionMenu.classList.add('hidden');
    }
  }
});

// Double-click on creature list to center camera on that creature (useful for finding lost ones)
creatureList.addEventListener('dblclick', (e) => {
  if (e.target.closest('.inv-slot')) return; // Two quick clicks on an item
  let creatureItem = e.target;
  while (creatureItem && !creatureItem.classList.contains('creature-item')) {
    creatureItem = creatureItem.parentElement;
    if (creatureItem === creatureList || !creatureItem) {
      return;
    }
  }

  if (creatureItem && creatureItem.classList.contains('creature-item')) {
    const creatureIndex = parseInt(creatureItem.getAttribute('data-creature-index'));
    const creatureId = creatureItem.getAttribute('data-creature-id');
    // Prefer ID over index for robustness
    let tad = myTadpoles.find(t => t.id === creatureId);
    if (!tad && creatureIndex >= 0 && creatureIndex < myTadpoles.length) {
      tad = myTadpoles[creatureIndex];
    }
    if (tad) {
      // Center camera on this creature
      camera.x = tad.x;
      camera.y = tad.y;
    }
  }
});

// The part of the world in view, in its own pixels. The canvas is finer than that on sharp screens
const view = { width: 0, height: 0, dpr: 1 };
function resizeCanvas() {
  view.width = window.innerWidth;
  view.height = window.innerHeight;
  view.dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  canvas.width = Math.round(view.width * view.dpr);
  canvas.height = Math.round(view.height * view.dpr);
  canvas.style.width = view.width + 'px';
  canvas.style.height = view.height + 'px';
  Sea.resize();
}
resizeCanvas();
Sea.init();
window.addEventListener('resize', resizeCanvas);

// Game state
let myTadpoles = []; // Array of tadpoles the player controls
let npcs = {}; // NPC tadpoles
let keys = {};
let food = {};
let selectedTadpoles = new Set(); // Set of selected tadpole IDs
let isDead = false;
let testMode = false; // Cheat mode: infinite food, NPCs ignore you
let particles = []; // Ambient floating particles
let damageTexts = []; // Array of damage text instances
let vanishingFood = []; // Food items that are fading out
let fullMapVisible = false; // True when full map overlay is shown
let waitingForSupportTarget = false; // True when selecting a creature to support
let supportSourceId = null; // ID of creature that will do the supporting

// Cheat modes
let invincibilityMode = false; // /op command - allow negative health without dying

// Fog of war - track explored regions (grid-based)
const FOG_REGION_SIZE = 100; // Size of each fog region (smaller = more granular)
let exploredRegions = new Set(); // Set of "x,y" region keys

// Bonuses per level (cumulative)
const HEALTH_BONUSES = [25, 55, 95, 145, 200]; // +25, +30, +40, +50, +55
const STRENGTH_BONUSES = [8, 18, 32, 50, 75];  // +8, +10, +14, +18, +25

// Food capacity
const TADPOLE_BASE_FOOD_CAPACITY = 10; // Starting capacity
const TADPOLE_MAX_FOOD_CAPACITY = 30; // After full upgrades
const CELL_FOOD_CAPACITY = 50;
const FOOD_CAPACITY_BONUSES = [7, 14, 20]; // +7, +7, +6 = 20 total (10 → 30)
const MITOSIS_COST = 20;
const SPLIT_COST = 15;

// Hibernation
const HIBERNATION_DURATION = 30 * 1000; // 30 seconds, as the menus say
const TRANSFORMATION_DURATION = 10 * 1000; // 10 seconds to transform to cell

// Camera system
let camera = {
  x: 0,
  y: 0,
  targetX: 0,
  targetY: 0
};

// Target for movement
let moveTarget = null;
let attackTarget = null;

// Constants
const INTERPOLATION_FACTOR = 0.2;
const MOVE_SPEED = 0.034; // 20% slower top speed
const NPC_MOVE_SPEED = 0.034; // Same as player tadpoles
const FRICTION = 0.988; // Balanced: quick accel, natural gliding
const TOP_SPEED = MOVE_SPEED * FRICTION / (1 - FRICTION); // A tadpole's, in px per step
const topSpeedOf = (tad) => Math.max(0.02, TOP_SPEED * paceOf(tad));
const CAMERA_SMOOTHING = 0.1;
const ARRIVAL_THRESHOLD = 30; // ~1.5 tadpole lengths - comfortable arrival distance
const TAIL_SEGMENTS = 8;
const TAIL_LENGTH = 35;
const TAIL_WIGGLE_SPEED = 0.15;
const TRAIL_LENGTH = 15;
const WORLD_SIZE = 4000;
const FOOD_RADIUS = 4; // Slightly smaller
const TADPOLE_RADIUS = 9; // Player tadpoles - smaller
const NPC_TADPOLE_RADIUS = 11.2; // NPCs are bigger
const CELL_RADIUS = 30; // Player cells
const NPC_CELL_RADIUS = 40; // NPC cells are bigger than player cells
const BACTERIA_RADIUS = 18; // Bacteria are medium-sized
const BACTERIA_MAX_HEALTH = 60; // Bacteria are weaker
const BACTERIA_FOOD_CAPACITY = 30; // Medium capacity
const BACTERIA_FARM_RATE = 0.0005; // Food per frame when farming (~0.03 food/sec at 60fps, ~1 food every 33 sec)
// Combat stats - NPCs have advantage until player upgrades
const MAX_HEALTH = 70; // Player base health (weak at start)
const CELL_MAX_HEALTH = 120; // Player cell base health
const NPC_TADPOLE_HEALTH = 60; // As on the server
const NPC_CELL_HEALTH = 130;
const NPC_MAX_HEALTH = 100; // Default NPC health (used for generic NPCs)
const REST_TIME = 5000, REST_HEAL = 3; // Unhurt for this long, creatures heal this much faster
const HEALTH_REGEN_RATE = 0.02; // HP per frame (~1.2 HP/sec at 60fps)
const NPC_HEALTH_REGEN_RATE = 0.015; // NPCs regen a bit faster

// Attack stats - NPCs win 1v1 until 2 upgrades
const ATTACK_DAMAGE = 14; // Base player damage (weak at start)
const NPC_TADPOLE_DAMAGE = 20; // NPC tadpoles hit harder than players!
const NPC_CELL_DAMAGE = 30; // NPC cells hit harder
const ATTACK_RANGE = 80; // Tighter attack range
const TADPOLE_ATTACK_COOLDOWN = 650; // ms - slightly slower player attacks
const CELL_ATTACK_COOLDOWN = 900; // ms - cells attack slower but harder
const NPC_ATTACK_COOLDOWN = 700; // ms - NPCs attack faster!
const ATTACK_LUNGE_DISTANCE = 18; // Slightly longer lunge
const ATTACK_LUNGE_DURATION = 120; // ms - snappier lunge
const CELL_DAMAGE_RESISTANCE = 0.6; // Cells take 40% less damage

// Player stats (can be modified with cheat commands)
let playerHealth = MAX_HEALTH;
let playerStrength = ATTACK_DAMAGE;


const SPOILS_TIME = 20000, SPOILS_RADIUS = 90;
let spoils = []; // Where your creatures killed something: { leaderId, x, y, until }

// Something died: if one of yours was fighting it, what it leaves behind is for its group
function claimSpoils(foeId, x, y) {
  const now = Date.now();
  spoils = spoils.filter(s => s.until > now);
  const killer = myTadpoles.find(t => t.lastFoe && t.lastFoe.id === foeId && now - t.lastFoe.time < 5000);
  if (!killer) return;
  killer.lastFoe = null;
  spoils.push({ leaderId: headOf(killer).id, x, y, until: now + SPOILS_TIME });
}

const canStoreFood = (tad) => (tad.food || 0) < getFoodCapacity(tad) || !!overflowTaker(tad);
function getFoodCapacity(tad) {
  const mutationBonus = 0;
  if (tad.job === 'storage') return Structures.STORAGE.plankton;
  if (tad.type === 'cell') {
    const level = tad.cellCapacityLevel || 0;
    return CELL_FOOD_CAPACITY + (level > 0 ? CELL_CAPACITY_BONUSES[level - 1] : 0) + mutationBonus;
  }
  if (tad.type === 'bacteria') {
    return BACTERIA_FOOD_CAPACITY + mutationBonus;
  }
  // Tadpole: base + upgrade bonuses
  const capacityLevel = tad.capacityLevel || 0;
  const bonus = capacityLevel > 0 ? FOOD_CAPACITY_BONUSES[capacityLevel - 1] : 0;
  return TADPOLE_BASE_FOOD_CAPACITY + bonus + mutationBonus;
}

// Update stats display
function updateStatsDisplay() {
  // Show stats for selected tadpole, or first tadpole if none selected
  const displayTad = selectedCreature() || myTadpoles[0];

  if (displayTad) {
    // Show creature type
    typeStat.textContent = titleOf(displayTad);
    healthStat.textContent = Math.round(displayTad.health);
    strengthStat.textContent = Math.round(attackDamageOf(displayTad));
  } else {
    typeStat.textContent = '-';
    healthStat.textContent = '0';
    strengthStat.textContent = '0';
  }
  renderCreatureList();
}

// The run is over: every creature is gone. The colony keeps its tree
function showDeath(title = 'You Died', text = '') {
  isDead = true;
  myTadpoles = [];
  selectedTadpoles.clear();
  resetColony();
  document.getElementById('deathTitle').textContent = title;
  document.getElementById('deathText').textContent = text;
  deathScreen.classList.remove('hidden');
  updateSelectionCount();
}

// Food event handlers
socket.on('foodSpawned', (newFood) => {
  if (newFood) {
    newFood.spawnTime = Date.now(); // For spawn animation
    if (newFood.vent) {
      newFood.goneAt = Date.now() + newFood.ttl;
      // Puffed out of its vent: starts there and glides to its place
      Object.assign(newFood, { fixX: newFood.x - newFood.fromX, fixY: newFood.y - newFood.fromY, x: newFood.fromX, y: newFood.fromY });
    }
    food[newFood.id] = newFood;
  }
});

// Is anyone close enough to have eaten it?
const eaterNear = ({ x, y }) => [...myTadpoles, ...Object.values(npcs), ...Object.values(strangers)]
  .some(c => Math.hypot(c.x - x, c.y - y) < (c.radius || 9) + 60);

socket.on('foodEaten', (data) => {
  // Only add to vanishing if food still exists (wasn't already eaten locally)
  // This prevents double-animations when we eat food ourselves
  const foodItem = food[data.foodId];
  if (foodItem && !eaterNear(foodItem)) {
    if (!foodItem.goneAt) Dust.wilt(foodItem); // Its time was up. From a vent it has faded away already
  } else if (foodItem) {
    // Food eaten by another player - add vanish animation (no suck target)
    vanishingFood.push({
      ...foodItem,
      vanishTime: Date.now()
    });
  }
  delete food[data.foodId];
});

// Fights
socket.on('npcDamaged', (data) => {
  // Show damage text when NPC is hit
  if (npcs[data.npcId]) {
    npcs[data.npcId].health = data.health;
    spawnDamageText(data.x, data.y, data.damage, data.crit ? `CRIT ${Math.round(data.damage)}` : null);
  }
});

socket.on('npcDied', (data) => {
  claimSpoils(data.id, data.x, data.y);
  const npc = npcs[data.id];
  if (!npc?.isIdlePlayer) Dust.die(data.x, data.y, data.radius, npc, false, true); // A sleeper only goes because its owner is back

  // Remove the NPC from local state
  delete npcs[data.id];
});

socket.on('idlePlayerDied', (data) => {
  Dust.die(data.x, data.y, data.radius, npcs[data.id], false, true);

  // Remove from NPCs
  delete npcs[data.id];
});

socket.on('npcAttack', (data) => {
  // NPC attacked us - apply damage to our tadpole
  if (myTadpoles.length > 0) {
    // Find the closest tadpole to damage (for multi-tadpole scenarios)
    const npc = npcs[data.npcId];
    if (npc) {
      let closestTad = myTadpoles[0];
      let closestDist = Infinity;
      for (let tad of myTadpoles) {
        const dx = tad.x - npc.x;
        const dy = tad.y - npc.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < closestDist) {
          closestDist = dist;
          closestTad = tad;
        }
      }

      // The server says who was bitten; others (guards, bosses) hit whoever is closest
      closestTad = myTadpoles.find(t => t.id === data.creatureId) || closestTad;
      const victim = takeHit(closestTad, npc, data.damage, data.pierce);
      victim.vx += data.knockbackX;
      victim.vy += data.knockbackY;
    }
  }
});

// Somebody struck a creature of another player
socket.on('playerDamaged', (data) => { if (data.playerId !== myId) spawnDamageText(data.x, data.y, data.damage); });

// Another player's creature died
socket.on('otherCreatureDied', ({ creatureId, x, y }) => {
  const creature = strangers[creatureId];
  claimSpoils(creatureId, x, y);
  Dust.die(x, y, creature?.radius || 8, creature, false, false);
  if (creature) loseStranger(creature);
});

// Another player struck one of ours. How much that hurts is worked out here
socket.on('playerAttacked', (data) => {
  const target = myTadpoles.find(t => t.id === data.creatureId);
  if (!target) return;
  const victim = takeHit(target, data, data.damage);
  raiseAlarm(victim, strangers[data.by]);
  victim.vx += data.knockbackX || 0;
  victim.vy += data.knockbackY || 0;
});

// Initialize ambient particles around a center point
function initializeParticles(centerX = 0, centerY = 0) {
  particles.length = 0; // Clear existing
  const particleCount = 500; // Number of particles
  const particleRange = 2500; // Spawn range around center

  for (let i = 0; i < particleCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * particleRange;
    particles.push({
      x: centerX + Math.cos(angle) * dist,
      y: centerY + Math.sin(angle) * dist,
      radius: 0.5 + Math.random() * 1.5, // 0.5-2 pixels (much smaller than food)
      brightness: 0.3 + Math.random() * 0.7, // Varying shades of white (0.3-1.0)
      driftSpeed: 0.02 + Math.random() * 0.03, // Slow drift speed
      driftAngle: Math.random() * Math.PI * 2, // Random drift direction
      phase: Math.random() * Math.PI * 2 // For floating motion
    });
  }
}
initializeParticles(); // Initial spawn around origin, will be recycled when player spawns

// Display a chat message on screen
function displayChatMessage(name, message) {
  const msgDiv = document.createElement('div');
  msgDiv.className = 'chat-message';
  msgDiv.innerHTML = `<span class="chat-name">${escapeHtml(name)}:</span>${escapeHtml(message)}`;
  showChatLine(msgDiv);
}

function showChatLine(msgDiv) {
  chatDisplay.appendChild(msgDiv);

  // Remove message after animation completes (5 seconds)
  setTimeout(() => {
    if (msgDiv.parentNode) {
      msgDiv.remove();
    }
  }, 5000);

  // Limit visible messages to 5
  while (chatDisplay.children.length > 5) {
    chatDisplay.removeChild(chatDisplay.firstChild);
  }
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Chat input with cheat commands (console-style, execute on Enter)
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const input = chatInput.value.trim();
    if (!input) return;

    if (me.cheats || input.startsWith('/tutorial')) runCheat(input);
    if (!chatInput.value) return;
    // The server knows who is speaking. Orders (/kick...) only it can carry out
    socket.emit('chat', { message: input });
    if (!input.startsWith('/')) displayChatMessage(me.name, input);
    chatInput.value = '';
  }
});

// Runs a cheat, and empties the input if it was one
function runCheat(input) {
  if (/^\/(plankton|food) /.test(input)) {
    const amount = parseInt(input.split(' ')[1]);
    if (!isNaN(amount)) {
      // Add food to all tadpoles
      myTadpoles.forEach(tad => {
        tad.food = (tad.food || 0) + amount;
      });
      chatInput.value = '';
      console.log(`Food adjusted by ${amount} for all creatures`);
      updateStatsDisplay();
    }
    return;
  }

  if (input.startsWith('/health ')) {
    const amount = parseInt(input.substring(8));
    if (!isNaN(amount)) {
      playerHealth = Math.max(0, amount);
      // Apply to all player's tadpoles
      myTadpoles.forEach(tad => {
        tad.health = playerHealth;
      });
      updateStatsDisplay();
      chatInput.value = '';
      console.log(`Health set to ${playerHealth}`);
    }
    return;
  }

  if (input.startsWith('/strength ')) {
    const amount = parseInt(input.substring(10));
    if (!isNaN(amount)) {
      playerStrength = Math.max(0, amount);
      updateStatsDisplay();
      chatInput.value = '';
      console.log(`Strength set to ${playerStrength}`);
    }
    return;
  }

  if (input === '/split') {
    if (myTadpoles.length > 0) {
      const selectedId = selectedTadpoles.size > 0 ? Array.from(selectedTadpoles)[0] : myTadpoles[0].id;
      const selectedTad = myTadpoles.find(t => t.id === selectedId);
      if (selectedTad) {
        // Create new tadpole
        const newTad = {
          id: `${myId}_${Date.now()}`,
          x: selectedTad.x + 30,
          y: selectedTad.y + 30,
          vx: 0,
          vy: 0,
          renderX: selectedTad.x + 30,
          renderY: selectedTad.y + 30,
          color: '#FFFFFF',
          radius: TADPOLE_RADIUS,
          food: 0,
          name: selectedTad.name,
          health: MAX_HEALTH,
          lastHit: 0,
          lastAttack: 0,
          type: 'tadpole'
        };
        initializeTadpole(newTad);
        myTadpoles.push(newTad);
        syncCreaturesToServer(); // Immediately sync new creature

        chatInput.value = '';
        console.log('New tadpole spawned via /split cheat');
      }
    }
    return;
  }

  if (input.startsWith('/xp ')) {
    const amount = parseInt(input.substring(4));
    if (amount > 0) gainXp(Math.min(amount, 100000));
    chatInput.value = '';
    return;
  }

  if (input.startsWith('/event ')) {
    socket.emit('spawnEvent', input.substring(7).trim());
    chatInput.value = '';
    return;
  }

  // Cheat: raiders at your colony right now
  if (input === '/raid') {
    socket.emit('raidMe');
    chatInput.value = '';
    return;
  }

  if (input === '/op') {
    invincibilityMode = !invincibilityMode;
    chatInput.value = '';
    console.log(`Invincibility mode ${invincibilityMode ? 'enabled' : 'disabled'}`);
    return;
  }

  if (input === '/reset') {
    socket.emit('resetWorld');
    chatInput.value = '';
    console.log('World reset requested');
    return;
  }

  if (input === '/tutorial' || input === '/tutorial off') {
    tutorialState.completed = true;
    localStorage.setItem('tutorialCompleted', 'true');
    hideTutorialTooltip();
    chatInput.value = '';
    console.log('Tutorial disabled');
    return;
  }

  if (input === '/tutorial on' || input === '/tutorial reset') {
    tutorialState.completed = false;
    tutorialState.currentStep = 0;
    tutorialState.hasCollectedFood = false;
    tutorialState.hasUpgraded = false;
    tutorialState.movementDistance = 0;
    tutorialState.startPos = myTadpoles.length > 0 ? { x: myTadpoles[0].x, y: myTadpoles[0].y } : null;
    localStorage.setItem('tutorialCompleted', 'false');
    chatInput.value = '';
    console.log('Tutorial reset');
    checkTutorialTriggers();
    return;
  }

  if (input === '/mitosis') {
    if (myTadpoles.length > 0) {
      const selectedId = selectedTadpoles.size > 0 ? Array.from(selectedTadpoles)[0] : myTadpoles[0].id;
      const selectedTad = myTadpoles.find(t => t.id === selectedId);
      if (selectedTad && selectedTad.type === 'tadpole' && !selectedTad.isTransforming) {
        // Start transformation without cost
        selectedTad.isTransforming = true;
        selectedTad.transformationStartTime = Date.now();
        selectedTad.baseRadius = selectedTad.radius;
        chatInput.value = '';
        console.log('Mitosis cheat: transformation started without cost');
      }
    }
    return;
  }

  // Cheat: two of every item for the selected creature
  if (input === '/items') {
    const tad = activeCreature() || myTadpoles[0];
    for (const kind of Object.keys(Landmarks.ITEMS)) if (tad) changeItem(tad, kind, 2);
    chatInput.value = '';
    return;
  }

  // Cheat: the whole colony tree, researched
  if (input === '/research') {
    researchEverything();
    chatInput.value = '';
    spawnDamageText(myTadpoles[0]?.x || 0, myTadpoles[0]?.y || 0, 0, 'ALL RESEARCHED');
    return;
  }

  // Cheat: nothing costs items any more (again to switch it off)
  if (input === '/freeitems') {
    freeItems = !freeItems;
    chatInput.value = '';
    updateUpgradeMenu();
    spawnDamageText(myTadpoles[0]?.x || 0, myTadpoles[0]?.y || 0, 0, freeItems ? 'ITEMS NOT NEEDED' : 'ITEMS NEEDED AGAIN');
    return;
  }

  // Cheat: swim to the nearest landmark of a kind
  if (input.startsWith('/goto ')) {
    const kind = input.substring(6).trim();
    const from = myTadpoles[0];
    if (from && Biomes.BIOMES[kind]) {
      // In front of the great structure in the middle of it
      const at = Biomes.nearest(kind, from.x, from.y), great = Terrain.structuresNear(at.x, at.y, 10).find(s => s.great);
      const { x, y } = Terrain.clearSpot(at.x, at.y + (great ? great.size + 130 : 0), 60);
      myTadpoles.forEach(tad => Object.assign(tad, { x, y, renderX: x, renderY: y, vx: 0, vy: 0 }));
      moveTarget = null;
    }
    const sight = from && Scenery.visit(kind, from.x, from.y);
    if (sight) {
      myTadpoles.forEach(tad => Object.assign(tad, { x: sight.x, y: sight.y, renderX: sight.x, renderY: sight.y, vx: 0, vy: 0 }));
      moveTarget = null;
    }
    const target = from && Landmarks.KINDS[kind] && Landmarks.landmarksNear(from.x, from.y, 6000)
      .filter(l => l.kind === kind)
      .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
    if (target) {
      // Land beside it, not in a vent's plume
      const x = target.x + (kind === 'vent' ? 140 : 0), y = target.y + (kind === 'reef' ? 0 : kind === 'soup' ? 450 : 60); // Out of sight of a pool's guards
      myTadpoles.forEach(tad => Object.assign(tad, { x, y, renderX: x, renderY: y, vx: 0, vy: 0 }));
      moveTarget = null;
    }
    chatInput.value = '';
    return;
  }

  if (input.startsWith('/tp ')) {
    const coords = input.substring(4).split('/');
    if (coords.length === 2) {
      const x = parseFloat(coords[0]);
      const y = parseFloat(coords[1]);
      if (!isNaN(x) && !isNaN(y)) {
        // Teleport all player's creatures to the coordinates
        myTadpoles.forEach(tad => {
          tad.x = x;
          tad.y = y;
          tad.renderX = x;
          tad.renderY = y;
          tad.vx = 0;
          tad.vy = 0;
        });
        // Clear movement target so creatures stay still
        moveTarget = null;
        chatInput.value = '';
        console.log(`Teleported to ${x}, ${y}`);
      }
    }
    return;
  }

  // Test mode cheat: infinite food + NPC cells ignore you
  if (input === '/testmode' || input === '/god') {
    testMode = !testMode;
    socket.emit('testMode', { enabled: testMode });
    chatInput.value = '';
    console.log(`Test mode ${testMode ? 'ENABLED' : 'DISABLED'}: infinite food, NPCs ignore you`);
    // Visual feedback
    spawnDamageText(myTadpoles[0]?.x || 0, myTadpoles[0]?.y || 0, 0, testMode ? 'TEST MODE ON' : 'TEST MODE OFF');
    return;
  }
}

// Listen for chat messages from other players
socket.on('chat', (data) => {
  displayChatMessage(data.name, data.message);
});

// Tadpole helper functions
function initializeTadpole(entity) {
  entity.tail = [];
  entity.trail = [];
  // Only reset angle if not already set (preserve synced angle for other players)
  if (entity.angle === undefined) {
    entity.angle = 0;
  }
  entity.wiggleOffset = entity.wiggleOffset || Math.random() * Math.PI * 2;

  // Initialize tail segments properly spaced out behind the entity
  const segmentLength = TAIL_LENGTH / TAIL_SEGMENTS;
  for (let i = 0; i < TAIL_SEGMENTS; i++) {
    entity.tail.push({
      x: entity.x - (i + 1) * segmentLength,
      y: entity.y
    });
  }
}

// Cell tail constants - smaller/shorter than tadpole tails
const CELL_TAIL_SEGMENTS = 6;
const CELL_TAIL_LENGTH = 25;

function initializeCellTail(entity) {
  entity.cellTail = [];

  // Tail is always at the back of the body (fixed corner)
  const tailAngle = (entity.angle || 0) + Math.PI; // Point opposite to facing direction
  const segmentLength = CELL_TAIL_LENGTH / CELL_TAIL_SEGMENTS;

  // Start position - at the back edge of the cell
  const startX = entity.x + Math.cos(tailAngle) * entity.radius;
  const startY = entity.y + Math.sin(tailAngle) * entity.radius;

  for (let i = 0; i < CELL_TAIL_SEGMENTS; i++) {
    entity.cellTail.push({
      x: startX + Math.cos(tailAngle) * (i + 1) * segmentLength,
      y: startY + Math.sin(tailAngle) * (i + 1) * segmentLength
    });
  }
}

function updateCellTail(entity, time, isRemote = false) {
  if (!entity.hasCellTail) return;
  if (!entity.cellTail || entity.cellTail.length === 0) {
    initializeCellTail(entity);
  }

  const x = entity.renderX || entity.x;
  const y = entity.renderY || entity.y;
  const vx = entity.vx || 0;
  const vy = entity.vy || 0;
  const speed = Math.sqrt(vx * vx + vy * vy);

  // Only update angle for local entities - remote entities use synced angle
  if (!isRemote) {
    // Update cell's body angle based on movement direction (whole body rotates)
    if (speed > 0.1) {
      const targetAngle = Math.atan2(vy, vx);
      // Smooth rotation towards movement direction
      let angleDiff = targetAngle - entity.angle;
      // Normalize to -PI to PI
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      entity.angle += Math.max(-0.08, Math.min(0.08, angleDiff * 0.06)); // Slower, more gradual turn rate
      // Normalize angle to prevent large value drift
      while (entity.angle > Math.PI) entity.angle -= Math.PI * 2;
      while (entity.angle < -Math.PI) entity.angle += Math.PI * 2;
    }
  }

  // It grows from the middle of the back side, opposite to the front
  const behind = entity.angle + Math.PI;
  const root = { x: x + Math.cos(behind) * entity.radius * 0.8, y: y + Math.sin(behind) * entity.radius * 0.8 };
  swimTail(entity.cellTail, root, behind, speed, time, { length: CELL_TAIL_LENGTH, sweep: 6, offset: entity.wiggleOffset });
}

// Moves a tail one step. How hard it beats follows the speed gradually, and the beat is
// added up step by step: worked out from the clock, it would jump whenever the speed changes.
function swimTail(points, root, behind, speed, time, { length, sweep, offset = 0 }) {
  const swim = points.swim ||= { at: time, beat: offset, pace: speed, effort: 0, spine: points.map(() => behind) };
  const dt = Math.max(0, Math.min(0.05, time - swim.at)); // Seconds
  swim.at = time;
  const ease = (rate) => 1 - Math.exp(-dt * rate);
  const spurt = Math.max(0, speed - swim.pace); // Harder while picking up speed
  swim.pace += (speed - swim.pace) * ease(3);
  swim.effort += (Math.min(1, swim.pace / 2.8 + spurt * 0.5) - swim.effort) * ease(5);
  swim.beat += (5 + 9 * swim.effort) * dt;

  // Each piece swings after the one before it; the wave runs along them to the tip.
  // Kept as directions, so swimming back over the tail can't flip it to the other side
  const piece = length / points.length * (1 + 0.2 * swim.effort), follow = ease(16);
  let from = root, along = behind;
  points.forEach((point, i) => {
    const bend = wrapAngle(swim.spine[i] - along) * (1 - follow);
    along = swim.spine[i] = along + Math.max(-0.35, Math.min(0.35, bend));
    const bone = from = { x: from.x + Math.cos(along) * piece, y: from.y + Math.sin(along) * piece };
    const share = (i + 1) / points.length;
    const wave = Math.sin(swim.beat - i * 0.6) * share * sweep * (0.45 + 0.55 * swim.effort);
    point.x = bone.x - Math.sin(along) * wave;
    point.y = bone.y + Math.cos(along) * wave;
  });
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function updateTail(entity, time, isRemote = false) {
  if (!entity.tail) initializeTadpole(entity);

  const x = entity.renderX || entity.x;
  const y = entity.renderY || entity.y;
  const vx = entity.vx || 0;
  const vy = entity.vy || 0;

  const speed = Math.sqrt(vx * vx + vy * vy);
  // Only update angle for local entities - remote entities use synced angle
  if (!isRemote) {
    // Always update angle when moving, but preserve it when idle
    if (speed > 0.1 || entity.facing != null) {
      // Your own turn their head smoothly; wild ones are turned towards their target afterwards
      const turn = wrapAngle((entity.facing ?? Math.atan2(vy, vx)) - (entity.angle || 0));
      const step = npcs[entity.id] === entity ? turn : Math.max(-0.12, Math.min(0.12, turn * 0.2));
      entity.angle = wrapAngle((entity.angle || 0) + step);
    } else if (entity.angle === undefined) {
      // Initialize angle if not set (pointing left by default)
      entity.angle = Math.PI;
    }
  }

  entity.trail.unshift({ x, y, alpha: 1 });
  if (entity.trail.length > TRAIL_LENGTH) {
    entity.trail.pop();
  }

  entity.trail.forEach((point, i) => {
    point.alpha = 1 - (i / TRAIL_LENGTH);
  });

  swimTail(entity.tail, { x, y }, (entity.angle || 0) + Math.PI, speed, time, { length: TAIL_LENGTH, sweep: 9, offset: entity.wiggleOffset });
}

// Input handling
canvas.addEventListener('click', (e) => {
  if (isDead || myTadpoles.length === 0) return;
  if (isSecondaryWindow) return; // Secondary windows are view-only

  const rect = canvas.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;

  // Check if clicking on minimap to toggle full map view
  const minimapSize = 150;
  const minimapPadding = 20;
  if (clickX >= minimapPadding && clickX <= minimapPadding + minimapSize &&
      clickY >= minimapPadding && clickY <= minimapPadding + minimapSize) {
    fullMapVisible = !fullMapVisible;
    return;
  }

  // If full map is visible, click anywhere to close it
  if (fullMapVisible) {
    fullMapVisible = false;
    return;
  }

  // Convert to world coordinates
  const worldX = clickX - view.width / 2 + camera.x;
  const worldY = clickY - view.height / 2 + camera.y;

  if (joinClick(worldX, worldY, e.shiftKey) || lineClick(worldX, worldY)) return;

  // Clicking a loose item sends the selected creature to fetch it
  if (!waitingForSupportTarget && fetchItemAt(worldX, worldY)) return;

  // Check if clicking on a tadpole (for selection or attack)
  let clickedEntity = null;

  // Check NPCs (bigger hit zone for easier attacking)
  for (let npc of Object.values(npcs)) {
    const dx = worldX - npc.x;
    const dy = worldY - npc.y;
    if (Math.sqrt(dx * dx + dy * dy) < npc.radius + 20) {
      clickedEntity = npc;
      break;
    }
  }

  // Other players' creatures (bigger hit zone for easier attacking)
  if (!clickedEntity) clickedEntity = Object.values(strangers).find(c => Math.hypot(worldX - c.x, worldY - c.y) < c.radius + 20) || null;

  // Check own tadpoles
  if (!clickedEntity) {
    for (let tad of myTadpoles) {
      const dx = worldX - tad.x;
      const dy = worldY - tad.y;
      if (Math.sqrt(dx * dx + dy * dy) < tad.radius + 10) {
        clickedEntity = tad;
        break;
      }
    }
  }

  if (clickedEntity && myTadpoles.includes(clickedEntity) && pickForGroup(clickedEntity)) return;

  // Something to break open is attacked like a creature
  if (!clickedEntity) clickedEntity = objectAt(worldX, worldY);

  // Check if clicking food (bigger hit zone for easier selection)
  let clickedFood = null;
  for (let foodItem of Object.values(food)) {
    const dx = worldX - foodItem.x;
    const dy = worldY - foodItem.y;
    if (Math.sqrt(dx * dx + dy * dy) < foodItem.radius + 15) {
      clickedFood = foodItem;
      break;
    }
  }

  if (clickedFood) {
    // Move to food to eat it - check if any creature can move
    const selectedCreatures = myTadpoles.filter(t => selectedTadpoles.has(t.id));
    const creaturesCanMove = selectedCreatures.filter(t => {
      if (t.isFarming) return false; // Farming bacteria can't move
      return true;
    });

    if (creaturesCanMove.length > 0) {
      // Set per-creature targets for selected creatures that can move
      creaturesCanMove.forEach(t => {
        t.moveTarget = { x: clickedFood.x, y: clickedFood.y, isFoodTarget: true, foodId: clickedFood.id };
        t.attackTarget = null;
        t.collectFoodAt = null; // Clear auto-collect
      });
      // Keep global for backwards compatibility (formations, etc)
      moveTarget = { x: clickedFood.x, y: clickedFood.y, isFoodTarget: true, foodId: clickedFood.id };
      attackTarget = null;
    }
  } else if (clickedEntity && myTadpoles.includes(clickedEntity)) {
    // Selecting own tadpole
    if (e.shiftKey) {
      if (selectedTadpoles.has(clickedEntity.id)) {
        matesOf(clickedEntity).forEach(t => selectedTadpoles.delete(t.id));
      } else {
        selectedTadpoles.add(clickedEntity.id);
      }
      // Keep existing commands when adding to selection
    } else {
      selectGroup(clickedEntity);
      // Don't clear creature's existing command when selecting it
    }
    // Update globals to match newly selected creature's targets
    const newlySelected = myTadpoles.find(t => t.id === clickedEntity.id);
    if (newlySelected) {
      moveTarget = newlySelected.moveTarget || null;
      attackTarget = newlySelected.attackTarget || null;
    }
    updateSelectionCount();
  } else if (clickedEntity) {
    // Attack target - set per-creature
    const selectedCreatures = myTadpoles.filter(t => selectedTadpoles.has(t.id));
    selectedCreatures.forEach(t => {
      if (!t.isFarming) {
        t.attackTarget = clickedEntity;
        t.moveTarget = null;
        t.collectFoodAt = null;
      }
    });
    attackTarget = clickedEntity;
    moveTarget = null;
    wentOnTo.delete(clickedEntity.id);
  } else {
    // Move to location - check if any selected creature can actually move
    const selectedCreatures = myTadpoles.filter(t => selectedTadpoles.has(t.id));

    const creaturesCanMove = selectedCreatures.filter(t => {
      // Farming bacteria can't move
      if (t.isFarming) return false;
      return true;
    });

    if (creaturesCanMove.length > 0) {
      // Set per-creature targets for selected creatures that can move
      creaturesCanMove.forEach(t => {
        t.moveTarget = { x: worldX, y: worldY };
        t.attackTarget = null;
        t.collectFoodAt = null; // Clear auto-collect
      });
      // Keep global for backwards compatibility
      moveTarget = { x: worldX, y: worldY };
      attackTarget = null;
    }
  }
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (stopJoining() || stopLining()) return;
  if (isDead || myTadpoles.length === 0) return;

  const rect = canvas.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;

  const worldX = clickX - view.width / 2 + camera.x;
  const worldY = clickY - view.height / 2 + camera.y;

  // Check if right-clicking on own tadpole
  for (let tad of myTadpoles) {
    const dx = worldX - tad.x;
    const dy = worldY - tad.y;
    if (Math.sqrt(dx * dx + dy * dy) < tad.radius + 10) {
      // Toggle selection - add if not selected, remove if already selected
      const wasSelected = selectedTadpoles.has(tad.id);
      if (wasSelected) {
        matesOf(tad).forEach(t => selectedTadpoles.delete(t.id));
        // Creature was deselected - let it continue its per-creature commands
      } else {
        selectedTadpoles.add(tad.id);
        // Creature was added to selection - clear its per-creature targets
        tad.moveTarget = null;
        tad.attackTarget = null;
        tad.collectFoodAt = null;
      }
      updateSelectionCount();

      // Clear global targets when selecting/deselecting to prevent velocity burst
      moveTarget = null;
      attackTarget = null;

      // Show menu if any are selected
      if (selectedTadpoles.size > 0) {
        selectionMenu.classList.remove('hidden');
      } else {
        selectionMenu.classList.add('hidden');
      }
      return;
    }
  }

  // Right-clicked somewhere else - deselect all and cancel selection modes
  selectedTadpoles.clear();
  waitingForSupportTarget = false;
  supportSourceId = null;
  updateSelectionCount();
  selectionMenu.classList.add('hidden');
  moveTarget = null;
  attackTarget = null;
});

// Keyboard controls
document.addEventListener('keydown', (e) => {
  // Typing in chat or a form must not steer creatures
  if (e.target.closest?.('input, textarea')) return;

  // Secondary windows are view-only - block movement keys
  if (isSecondaryWindow) {
    const movementKeys = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'];
    if (movementKeys.includes(e.key.toLowerCase())) {
      e.preventDefault();
      return;
    }
  }

  keys[e.key.toLowerCase()] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) {
    e.preventDefault();
  }

  // Escape cancels choosing who joins a group
  if (e.key === 'Escape' && waitingForSupportTarget) {
    waitingForSupportTarget = false;
    supportSourceId = null;
    updateSelectionCount();
    
  }

});

document.addEventListener('keyup', (e) => {
  keys[e.key.toLowerCase()] = false;
});

// Menu handlers
upgradeBtn.addEventListener('click', () => {
  openUpgradeMenu();
});
evolveBtn.addEventListener('click', () => showMenuPage('evolution'));

supportBtn.addEventListener('click', clickGroupButton);

hibernateBtn.addEventListener('click', () => {
  const cell = selectedCreature();
  if (cell?.type === 'cell') toggleHibernation(cell);
  updateSelectionCount();
});

farmBtn.addEventListener('click', () => {
  if (selectedTadpoles.size > 0) {
    const selectedId = Array.from(selectedTadpoles)[0];
    const selectedTad = myTadpoles.find(t => t.id === selectedId);

    if (selectedTad && selectedTad.type === 'bacteria') {
      // Toggle farming mode
      selectedTad.isFarming = !selectedTad.isFarming;
      // Clear any movement/attack targets when starting to farm
      if (selectedTad.isFarming) {
        selectedTad.moveTarget = null;
        selectedTad.attackTarget = null;
      }
      console.log(`Bacteria farming mode: ${selectedTad.isFarming ? 'ON' : 'OFF'}`);
      updateSelectionCount();
    }
  }
});

restartBtn.addEventListener('click', () => location.reload());

// Test mode button handler
testModeBtn.addEventListener('click', () => {
  testMode = !testMode;
  testModeBtn.classList.toggle('active', testMode);
  socket.emit('testMode', { enabled: testMode });
  console.log(`Test mode ${testMode ? 'ENABLED' : 'DISABLED'}: infinite food, NPCs ignore you`);
  // Visual feedback
  if (myTadpoles.length > 0) {
    spawnDamageText(myTadpoles[0].x, myTadpoles[0].y, 0, testMode ? 'TEST MODE ON' : 'TEST MODE OFF');
  }
});

// Upgrade menu handlers
upgradeCloseBtn.addEventListener('click', () => {
  upgradeMenu.classList.add('hidden');
});

// The menu window shows one page at a time: the colony tree, a creature's upgrades or its evolution
const pageTechnology = document.getElementById('pageTechnology');
const pageUpgrades = document.getElementById('pageUpgrades');
const pageEvolution = document.getElementById('pageEvolution');

// Evolution actions (Mitosis, Hibernate, Split) change one creature, unlike colony tech
function handleEvolutionAction(actionId) {
  if (selectedTadpoles.size === 0) return;
  const selectedId = Array.from(selectedTadpoles)[0];
  const selectedTad = myTadpoles.find(t => t.id === selectedId);
  if (!selectedTad) return;

  if (actionId === 'techMitosis') {
    if (selectedTad.type !== 'tadpole' || selectedTad.isTransforming || !hasTech('nucleus')) return;
    const price = { plankton: MITOSIS_COST, nucleotide: 1 };
    if (!hasItems(selectedTad, price)) return;
    spendItems(selectedTad, price);
    selectedTad.isTransforming = true;
    selectedTad.transformationStartTime = Date.now();
    selectedTad.baseRadius = selectedTad.radius;
    upgradeMenu.classList.add('hidden');
    updateSelectionCount();
    return;
  }

  if (selectedTad.type !== 'cell') return;

  if (actionId === 'techHibernate') {
    toggleHibernation(selectedTad);
    upgradeMenu.classList.add('hidden');
  } else if (actionId === 'techSplit') {
    const price = { plankton: SPLIT_COST, nucleotide: 1 };
    if (selectedTad.isSplitting || selectedTad.isHibernating || !hasItems(selectedTad, price)) return;
    spendItems(selectedTad, price);
    Object.assign(selectedTad, {
      isSplitting: true, splitStartTime: Date.now(), splitAxis: Cells.splitAxis(selectedTad),
      splitChild: `cell_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    });
    upgradeMenu.classList.add('hidden');
  }
}

// The two halves have let go of each other: now there are two
function finishSplit(cell) {
  const place = Cells.childPlace(cell);
  const newCell = {
    id: cell.splitChild, ...place, vx: 0, vy: 0,
    renderX: (cell.renderX ?? cell.x) + place.x - cell.x, renderY: (cell.renderY ?? cell.y) + place.y - cell.y,
    radius: cell.radius, color: cell.color, name: cell.name, type: 'cell',
    health: CELL_MAX_HEALTH, maxHealth: CELL_MAX_HEALTH, food: 0, lastHit: 0, lastAttack: 0 // Colony tech applies to it on the next step
  };
  cell.health = Math.floor((cell.health || CELL_MAX_HEALTH) / 2);
  cell.isSplitting = false;
  myTadpoles.push(newCell);
  selectedTadpoles.add(newCell.id);
  syncCreaturesToServer(); // Immediately sync new creature
  updateSelectionCount();
}

// Evolution options
document.querySelectorAll('.evolution-option').forEach(node => {
  node.addEventListener('click', (e) => {
    if (e.target.closest('.need-link')) return; // Goes to the colony tree instead
    handleEvolutionAction(node.id);
  });
});

// Of all that are selected, the one that was clicked: it is upgraded, and it gives and takes items
const selectedCreature = () => [...selectedTadpoles].map(id => myTadpoles.find(t => t.id === id)).find(Boolean);

function updateUpgradeMenu() {
  renderColonyTree();
  const selectedTad = selectedCreature();
  document.getElementById('upgradesEmpty').classList.toggle('hidden', !!selectedTad);
  renderBodyPlan(selectedTad);
  renderCreatureUpgrades(selectedTad);
  updateEvolution();
}

// The evolution page, and the button that leads there
function updateEvolution() {
  const selectedTad = selectedCreature();
  const evolves = !!selectedTad && selectedTad.type !== 'bacteria';
  evolveBtn.classList.toggle('hidden', !evolves);
  document.querySelector('.evolution-options').classList.toggle('hidden', !evolves);
  const empty = document.getElementById('evolutionEmpty');
  empty.classList.toggle('hidden', evolves);
  empty.textContent = selectedTad ? 'Bacteria don\'t evolve any further.' : 'Select a creature to evolve it.';
  if (!evolves) return;

  const nucleotides = heldOf(selectedTad, 'nucleotide');
  const isCell = selectedTad.type === 'cell';

  // Update evolution options visibility
  const techMitosis = document.getElementById('techMitosis');
  const techBacteria = document.getElementById('techBacteria');
  const techHibernate = document.getElementById('techHibernate');
  const techSplit = document.getElementById('techSplit');

  if (isCell) {
    // Hide Mitosis and Bacteria for cells, show Hibernate and Split
    if (techMitosis) techMitosis.classList.add('hidden');
    if (techBacteria) techBacteria.classList.add('hidden');
    if (techHibernate) {
      techHibernate.classList.remove('hidden');
      techHibernate.querySelector('.evolution-name').textContent =
        selectedTad.isHibernating ? 'Cancel Hibernation' : 'Hibernate';
      showEvolutionNeeds(techHibernate, selectedTad.isHibernating ? [] : [techNeed('hibernate'), nucleotideNeed(nucleotides)]);
    }
    if (techSplit) {
      techSplit.classList.remove('hidden');
      showEvolutionNeeds(techSplit, [planktonNeed(selectedTad, SPLIT_COST), nucleotideNeed(nucleotides)]);
    }
  } else {
    // Show Mitosis for tadpoles, hide Hibernate, Split, and Bacteria
    // Bacteria (Prokaryosis) is only available during cell hibernation
    if (techMitosis) {
      techMitosis.classList.remove('hidden');
      const canGetNucleotide = canPickUp('nucleotide') || hasItems(selectedTad, { nucleotide: 1 });
      showEvolutionNeeds(techMitosis, [
        techNeed('nucleus'), ...(canGetNucleotide ? [] : [techNeed('endocytosis')]),
        planktonNeed(selectedTad, MITOSIS_COST), nucleotideNeed(nucleotides)
      ]);
    }
    if (techBacteria) techBacteria.classList.add('hidden'); // Prokaryosis only via hibernation
    if (techHibernate) techHibernate.classList.add('hidden');
    if (techSplit) techSplit.classList.add('hidden');
  }

  const possible = document.querySelector('.evolution-option.ready:not(.hidden)');
  evolveBtn.classList.toggle('ready', !!possible && !selectedTad.isHibernating);
}

function updateSelectionCount() {
  // Show/hide selection menu based on whether anything is selected
  if (selectedTadpoles.size > 0) {
    selectionMenu.classList.remove('hidden');
  } else {
    selectionMenu.classList.add('hidden');
  }

  updateGroupButton();
  // Hibernate is on the evolution page - keep button hidden
  hibernateBtn.classList.add('hidden');

  // Show Farm button only for bacteria creatures
  if (selectedTadpoles.size > 0) {
    const selectedId = Array.from(selectedTadpoles)[0];
    const selectedTad = myTadpoles.find(t => t.id === selectedId);
    if (selectedTad && selectedTad.type === 'bacteria') {
      farmBtn.classList.remove('hidden');
      // Update button text based on farming state
      if (selectedTad.isFarming) {
        farmBtn.textContent = 'Stop Farming';
        farmBtn.style.background = 'rgba(100, 255, 100, 0.3)';
        farmBtn.style.borderColor = 'rgba(100, 255, 100, 0.7)';
      } else {
        farmBtn.textContent = 'Farm';
        farmBtn.style.background = '';
        farmBtn.style.borderColor = '';
      }
    } else {
      farmBtn.classList.add('hidden');
    }
  } else {
    farmBtn.classList.add('hidden');
  }

  updateJoinButton();
  updateLineButton();
  renderCreatureList();
}

// Game loop
function update(deltaTime = 1) {
  if (isDead || !isOnline) return; // Cut off, the sea stands still
  updateExpansion();
  planGroups();

  // Once every selected creature has reached the clicked spot, the order is done
  if (moveTarget && !moveTarget.isFoodTarget) {
    const movers = myTadpoles.filter(t => selectedTadpoles.has(t.id) && !t.isHibernating);
    if (movers.length && movers.every(t => t.reachedTarget === moveTarget)) moveTarget = null;
  }

  const now = Date.now();

  // Test mode: give infinite food to all creatures
  if (testMode) {
    myTadpoles.forEach(tad => {
      const maxFood = getFoodCapacity(tad);
      tad.food = maxFood;
    });
  }

  // Auto-select single creature (no yellow highlight)
  if (myTadpoles.length === 1 && selectedTadpoles.size === 0) {
    selectedTadpoles.add(myTadpoles[0].id);
  }

  // Update NPC tails for rendering (NPC behavior is server-controlled)
  const time = Date.now() / 1000;
  for (let npc of Object.values(npcs)) {
    // Only update tail animation for tadpoles
    if (npc.type === 'tadpole') {
      updateTail(npc, time);
    }
    driftOn(npc, now);
    // Smooth interpolation for render position
    const interpFactor = 0.2;
    if (npc.renderX !== undefined) {
      npc.renderX += (npc.x - npc.renderX) * interpFactor;
      npc.renderY += (npc.y - npc.renderY) * interpFactor;
    } else {
      npc.renderX = npc.x;
      npc.renderY = npc.y;
    }

    // Make NPC face toward nearest player/tadpole (unless attacking)
    const isLunging = npc.attackLungeTime && (now - npc.attackLungeTime) < ATTACK_LUNGE_DURATION * 2.5;
    if (!isLunging) {
      // Find nearest target (player's tadpoles)
      let nearestDist = Infinity;
      let nearestTarget = null;
      for (let tad of myTadpoles) {
        const dx = tad.x - npc.x;
        const dy = tad.y - npc.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < nearestDist && dist < 500) { // Only face if within detection range
          nearestDist = dist;
          nearestTarget = tad;
        }
      }
      if (nearestTarget) {
        const targetAngle = Math.atan2(nearestTarget.y - npc.y, nearestTarget.x - npc.x);
        // Smoothly rotate toward target
        let angleDiff = targetAngle - (npc.angle || 0);
        // Normalize to -PI to PI
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        npc.angle = (npc.angle || 0) + angleDiff * 0.1;
      }
    }

    // Apply attack lunge animation for NPCs
    if (npc.attackLungeTime && npc.attackLungeAngle !== undefined) {
      const timeSinceLunge = now - npc.attackLungeTime;
      if (timeSinceLunge < ATTACK_LUNGE_DURATION * 2.5) {
        // Make NPC face the attack direction
        npc.angle = npc.attackLungeAngle;

        // Lunge forward then bob back
        let lungeProgress;

        if (timeSinceLunge < ATTACK_LUNGE_DURATION) {
          // Lunge forward (0 to 1) - sudden jerky motion
          lungeProgress = timeSinceLunge / ATTACK_LUNGE_DURATION;
          lungeProgress = lungeProgress * lungeProgress; // Jerky easing
        } else {
          // Bob back (1 to 0) - slower
          lungeProgress = 1 - (timeSinceLunge - ATTACK_LUNGE_DURATION) / ATTACK_LUNGE_DURATION;
          lungeProgress = Math.sqrt(Math.max(0, lungeProgress)); // Ease out, and stay there
        }

        const lungeOffset = lungeProgress * ATTACK_LUNGE_DISTANCE;
        npc.renderX += Math.cos(npc.attackLungeAngle) * lungeOffset;
        npc.renderY += Math.sin(npc.attackLungeAngle) * lungeOffset;

        // Add squish effect during recoil
        if (timeSinceLunge >= ATTACK_LUNGE_DURATION && timeSinceLunge < ATTACK_LUNGE_DURATION * 2) {
          npc.attackSquish = lungeProgress * 0.25;
          npc.attackSquishAngle = npc.attackLungeAngle;
        } else {
          npc.attackSquish = 0;
        }
      } else {
        npc.attackSquish = 0;
      }
    }
  }

  // Update particles - gentle floating motion with player-relative recycling
  const playerCenterX = myTadpoles.length > 0 ? myTadpoles[0].x : 0;
  const playerCenterY = myTadpoles.length > 0 ? myTadpoles[0].y : 0;
  const particleRange = 2500; // Max distance from player

  particles.forEach(particle => {
    // Gentle sinusoidal floating
    const floatX = Math.sin(time * 0.5 + particle.phase) * particle.driftSpeed;
    const floatY = Math.cos(time * 0.3 + particle.phase) * particle.driftSpeed;

    // Slow drift in a direction
    particle.x += Math.cos(particle.driftAngle) * particle.driftSpeed + floatX;
    particle.y += Math.sin(particle.driftAngle) * particle.driftSpeed + floatY;

    // Recycle particles that are too far from player
    const dx = particle.x - playerCenterX;
    const dy = particle.y - playerCenterY;
    const distSq = dx * dx + dy * dy;
    if (distSq > particleRange * particleRange) {
      // Respawn at random position around player
      const angle = Math.random() * Math.PI * 2;
      const dist = particleRange * 0.5 + Math.random() * particleRange * 0.4;
      particle.x = playerCenterX + Math.cos(angle) * dist;
      particle.y = playerCenterY + Math.sin(angle) * dist;
      particle.driftAngle = Math.random() * Math.PI * 2;
    }
  });

  // Track food eaten this frame to prevent multiple tadpoles eating the same food
  const eatenThisFrame = new Set();

  // Update player tadpoles
  for (let tad of myTadpoles) {
    // SECONDARY WINDOW: Skip all local movement calculation
    // Position is synced from server via playerStateUpdate
    if (isSecondaryWindow) {
      // Still update render position for smooth display
      if (tad.renderX === undefined) tad.renderX = tad.x;
      if (tad.renderY === undefined) tad.renderY = tad.y;
      tad.renderX += (tad.x - tad.renderX) * 0.3;
      tad.renderY += (tad.y - tad.renderY) * 0.3;

      // Update tail animation
      if (tad.type === 'tadpole') {
        updateTail(tad, time);
      }
      continue; // Skip all movement/input handling
    }

    let dx = 0;
    let dy = 0;

    const isSelected = selectedTadpoles.has(tad.id);

    const carried = isCarried(tad);

    // Without an order, a member of a group follows, collects, or defends the others
    const duty = hasOrders(tad) ? null : groupDuty(tad);
    tad.facing = null;

    // Auto-collect food (after a kill)
    // Only if no explicit player command (moveTarget/attackTarget)
    let autoCollectTarget = null;
    if (!duty && tad.collectFoodAt && !moveTarget && !attackTarget) {
      const collectArea = tad.collectFoodAt;
      const foodSearchRadius = 150;

      // Clear collectFoodAt if it's been too long (10 seconds)
      if (Date.now() - collectArea.time > 10000) {
        tad.collectFoodAt = null;
      } else {
        // Find nearest food item within search area
        let nearestFood = null;
        let nearestDist = Infinity;

        for (let foodItem of Object.values(food)) {
          const dx = foodItem.x - collectArea.x;
          const dy = foodItem.y - collectArea.y;
          const distToDeathSpot = Math.sqrt(dx * dx + dy * dy);

          if (distToDeathSpot < foodSearchRadius) {
            const distToTad = Math.sqrt(
              Math.pow(foodItem.x - tad.x, 2) + Math.pow(foodItem.y - tad.y, 2)
            );
            if (distToTad < nearestDist) {
              nearestDist = distToTad;
              nearestFood = foodItem;
            }
          }
        }

        if (nearestFood) {
          autoCollectTarget = { x: nearestFood.x, y: nearestFood.y };
        } else {
          // No more food in area, stop collecting
          tad.collectFoodAt = null;
        }
      }
    }

    // Clear auto-collect if player gives explicit command
    if (tad.collectFoodAt && (moveTarget || attackTarget)) {
      tad.collectFoodAt = null;
    }

    // Can move if has any target (per-creature or global) OR a duty in its group OR auto-collecting (but not if hibernating)
    const hasPerCreatureTarget = tad.moveTarget || tad.attackTarget;
    if ((carried || isSelected || duty || autoCollectTarget || hasPerCreatureTarget) && !tad.isHibernating) {
      // Priority: orders to this creature > orders to the selection > auto-collect, or its duty in the group
      // This allows each creature to have independent commands
      let currentAttackTarget;
      let currentMoveTarget;

      if (duty) {
        currentAttackTarget = duty.attack || null;
        currentMoveTarget = duty.move || null;
      } else {
        // Use per-creature targets if set, otherwise globals. Of a pack, everyone gets one of its own
        const shared = sentAt(tad) && tasks.get(tad)?.foe;
        currentAttackTarget = isAlive(shared) ? shared : tad.attackTarget || (isSelected ? attackTarget : null);
        currentMoveTarget = tad.moveTarget || (isSelected ? moveTarget : null) || autoCollectTarget;
      }

      // A cell in a body strikes what the body fights, but doesn't steer
      if (carried) {
        currentAttackTarget = foeInReach(tad);
        currentMoveTarget = null;
      } else tad.strikeTarget = currentAttackTarget;

      // Attack target - all selected tadpoles attack continuously
      // First check if target is still valid (alive and exists)
      let activeAttackTarget = currentAttackTarget;
      if (activeAttackTarget) {
        // Check if target is dead or no longer exists
        const targetIsDead = activeAttackTarget.health <= 0;
        const targetIsNPC = npcs[activeAttackTarget.id] !== undefined;
        const targetExists = targetIsNPC || strangers[activeAttackTarget.id] || activeAttackTarget.isObject || myTadpoles.includes(activeAttackTarget);

        if (targetIsDead || !targetExists) {
          // Clear the attack target (per-creature only - don't clear global since other creatures may use it)
          tad.attackTarget = null;
          // Skip attack logic for this frame
          activeAttackTarget = null;
        }
      }

      // A body goes by its middle, not by the cell that steers it
      const off = offCentre(tad);
      const isTogether = !bodyOf(tad) && !!tasks.get(tad)?.foe;

      if (activeAttackTarget) {
        const goal = { x: activeAttackTarget.x + off.x, y: activeAttackTarget.y + off.y };
        const via = headRound(tad, goal); // Round any rock in the way

        const distX = via.x - tad.x;
        const distY = via.y - tad.y;
        const distance = Math.sqrt(distX * distX + distY * distY) || 1;

        // Distance to the target itself for attack range
        const actualDistX = activeAttackTarget.x - tad.x;
        const actualDistY = activeAttackTarget.y - tad.y;
        const actualDistance = Math.sqrt(actualDistX * actualDistX + actualDistY * actualDistY);

        // Cells with swords turn to face targets (spike-first attack)
        if (tad.type === 'cell' && tad.hasSword && !tad.body && actualDistance < ATTACK_RANGE * 1.5) {
          const angleToTarget = Math.atan2(activeAttackTarget.y - tad.y, activeAttackTarget.x - tad.x);
          // Quickly turn to face target
          let angleDiff = angleToTarget - (tad.angle || 0);
          // Normalize to -PI to PI
          while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
          while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
          tad.angle = (tad.angle || 0) + angleDiff * 0.2; // Turn towards target
        }

        // Holding its place next to the foe, it looks at it
        if (isTogether && actualDistance < reachTo(activeAttackTarget)) tad.facing = Math.atan2(actualDistY, actualDistX);

        if (actualDistance < reachTo(activeAttackTarget) && Terrain.sees(tad, activeAttackTarget)) {
          // In range of actual target, attack continuously
          const attackCooldown = tad.type === 'cell' ? CELL_ATTACK_COOLDOWN : TADPOLE_ATTACK_COOLDOWN;

          if (Date.now() - tad.lastAttack > attackCooldown) {
            // Calculate damage - include both tadpole and cell strength bonuses
            let damage = attackDamageOf(tad);
            // Pack Hunting: shown like a critical hit
            const isCrit = packHit(tad, activeAttackTarget);
            if (isCrit) damage *= 1.25;

            // Spike-first bonus: if cell has sword and is facing the target, deal massive damage
            if (tad.type === 'cell' && tad.hasSword) {
              const angleToTarget = Math.atan2(activeAttackTarget.y - tad.y, activeAttackTarget.x - tad.x);
              const facingAngle = tad.angle || 0;
              const angleDiff = Math.abs(((angleToTarget - facingAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
              // If facing within ~45 degrees of target, spike hits first - massive damage
              if (angleDiff < Math.PI / 4) {
                damage *= 2; // Double damage for spike-first hit
              }
            }

            tad.lastAttack = Date.now();

            // Start attack animation (lunge)
            tad.attackLungeTime = Date.now();
            const angle = Math.atan2(activeAttackTarget.y - tad.y, activeAttackTarget.x - tad.x);
            tad.attackLungeAngle = angle;

            // If attacking an NPC, send to server (server handles damage, death, provoke)
            if (activeAttackTarget.isObject) {
              hitObject(tad, activeAttackTarget, damage);
            } else if (npcs[activeAttackTarget.id]) {
              tad.lastFoe = { id: activeAttackTarget.id, time: Date.now() };
              socket.emit('attackNPC', {
                npcId: activeAttackTarget.id,
                damage: damage,
                crit: isCrit,
                venom: hasPerk(tad, 'venom'),
                attackerId: tad.id,
                attackerX: tad.x,
                attackerY: tad.y
              });
              // Don't apply damage locally - server will broadcast npcDamaged event
            } else if (strangers[activeAttackTarget.id]) {
              // Another player's creature: its own browser works out what the blow does
              tad.lastFoe = { id: activeAttackTarget.id, time: Date.now() };
              socket.emit('attackPlayer', { targetId: activeAttackTarget.playerId, creatureId: activeAttackTarget.id, damage, attackerId: tad.id, x: tad.x, y: tad.y });
              // Show damage text locally for attacker feedback
              spawnDamageText(activeAttackTarget.x, activeAttackTarget.y, damage);
            } else {
              // Attacking local entity (own tadpole?) - apply damage locally
              activeAttackTarget.health -= damage;
              activeAttackTarget.lastHit = Date.now();

              // Spawn damage text
              spawnDamageText(activeAttackTarget.x, activeAttackTarget.y, damage);

              // Bounce target
              activeAttackTarget.vx += Math.cos(angle) * 1;
              activeAttackTarget.vy += Math.sin(angle) * 1;

              // Check if target died
              if (activeAttackTarget.health <= 0) {
                const deathX = activeAttackTarget.x;
                const deathY = activeAttackTarget.y;
                handleDeath(activeAttackTarget);

                // Auto-collect: tell the killer to collect food
                tad.collectFoodAt = { x: deathX, y: deathY, time: Date.now() };

                if (attackTarget === activeAttackTarget) {
                  attackTarget = null;
                }
              }
            }
          }
          // Stay in position and keep attacking - ultra-slow coast
          dx = 0;
          dy = 0;
          if (isTogether) {
            ({ dx, dy } = closeIn(tad, activeAttackTarget));
          } else if (activeAttackTarget.variant === 'golden') {
            // It never stops fleeing, so stay on its tail
            if (actualDistance > 35) {
              dx = actualDistX / actualDistance;
              dy = actualDistY / actualDistance;
            }
          } else {
            tad.vx *= 0.98;
            tad.vy *= 0.98;
          }
        } else if (isTogether) {
          ({ dx, dy } = closeIn(tad, activeAttackTarget));
        } else {
          // Move towards it to get in range
          dx = distX / distance;
          dy = distY / distance;

          // Gentle deceleration as approaching attack range
          const decelerationZone = ATTACK_RANGE * 1.5;
          if (via === goal && distance < decelerationZone && activeAttackTarget.variant !== 'golden') {
            const speedMultiplier = 0.6 + 0.4 * (distance - ATTACK_RANGE) / (decelerationZone - ATTACK_RANGE);
            dx *= speedMultiplier;
            dy *= speedMultiplier;
          }
        }
      }

      // Hold still where the body's stingers reach
      if (!carried && activeAttackTarget && bodyInReach(tad, activeAttackTarget)) {
        dx = dy = 0;
        tad.vx *= 0.97;
        tad.vy *= 0.97;
      }

      // A creature that has reached its click target is done with it: it stops
      // steering, so it rests (and drifts with any current) instead of holding station
      const isClickTarget = currentMoveTarget && !currentMoveTarget.isFoodTarget &&
        (currentMoveTarget === moveTarget || currentMoveTarget === tad.moveTarget);
      if (isClickTarget && tad.reachedTarget === currentMoveTarget) currentMoveTarget = null;

      if (duty?.swim) ({ dx, dy } = swim(tad, duty.swim));
      if (duty?.rest) {
        tad.vx *= 0.95;
        tad.vy *= 0.95;
      }

      // Move target - everyone who was sent there gets a berth around it
      if (currentMoveTarget && !currentAttackTarget) {
        const isSent = currentMoveTarget === goalOf(tad);
        const berth = isSent ? berthOf(tad, currentMoveTarget) : currentMoveTarget;
        const goal = { x: berth.x + off.x, y: berth.y + off.y };
        const via = headRound(tad, goal); // Round any rock in the way
        const cornering = via !== goal;

        const distX = via.x - tad.x;
        const distY = via.y - tad.y;
        const distance = Math.sqrt(distX * distX + distY * distY) || 1;

        // Calculate current speed
        const currentSpeed = Math.sqrt(tad.vx * tad.vx + tad.vy * tad.vy);

        // Dynamic deceleration zone based on current speed - faster = start slowing earlier
        const minDecelZone = ARRIVAL_THRESHOLD * 3;
        const decelerationZone = Math.max(minDecelZone, currentSpeed * 25);

        // Check if this is a fixed-speed entity (bacteria)
        const isFixedSpeed = tad.type === 'bacteria';

        const isGroupMove = isSent && berths.get(placeKey(currentMoveTarget)).size > 1;
        if (!cornering && (distance < (isGroupMove ? 14 : ARRIVAL_THRESHOLD) || atDeadEnd(tad))) {
          if (isClickTarget) {
            // Stop leaning into the current, so the creature drifts at once
            const flow = colonyFlow(tad);
            tad.vx += flow.x;
            tad.vy += flow.y;
            tad.reachedTarget = currentMoveTarget;
            if (tad.moveTarget === currentMoveTarget) tad.moveTarget = null;
          }
          // Arrived - fixed-speed entities stop immediately, others coast
          if (isFixedSpeed) {
            dx = 0;
            dy = 0;
          } else {
            tad.vx *= 0.95;
            tad.vy *= 0.95;

            // Gentle nudge toward exact target to prevent drifting
            if (distance > 5) {
              tad.vx += (distX / distance) * 0.015;
              tad.vy += (distY / distance) * 0.015;
            }
          }
        } else if (!cornering && distance < decelerationZone && !isFixedSpeed) {
          // Approaching - calculate desired velocity for smooth gliding arrival
          // Bacteria skip deceleration - they move at constant speed
          const arrivalTime = 35; // More frames = smoother coast
          // Lean into any current, or it would hold the creature short of the target
          const flow = colonyFlow(tad);
          const rate = Math.min(1 / arrivalTime, TOP_SPEED * paceOf(tad) / distance); // No faster than it can swim
          const desiredVx = distX * rate - flow.x;
          const desiredVy = distY * rate - flow.y;

          // Gentle blend for natural gliding deceleration
          const blendFactor = 0.08;
          tad.vx += (desiredVx - tad.vx) * blendFactor;
          tad.vy += (desiredVy - tad.vy) * blendFactor;

          // Don't add normal movement input in decel zone
          dx = 0;
          dy = 0;
        } else {
          // Normal movement toward target, round those of ours that won't make room
          dx = distX / distance;
          dy = distY / distance;
          if (isSent) ({ gx: dx, gy: dy } = roundOurs(tad, dx, dy, distance));

          // Check if moving away from target - apply counter-force for quicker turns
          const dotProduct = tad.vx * dx + tad.vy * dy;
          if (dotProduct < 0 && currentSpeed > 0.3) {
            // Moving opposite to target direction - brake very hard and boost turn
            const brakeFactor = 0.85; // Very strong braking when turning around
            tad.vx *= brakeFactor;
            tad.vy *= brakeFactor;

            // Strong thrust toward target for sharp turns
            dx *= 4;
            dy *= 4;
          } else if (dotProduct < currentSpeed * 0.5 && currentSpeed > 0.3) {
            // Moving at an angle to target - apply moderate correction
            const brakeFactor = 0.95;
            tad.vx *= brakeFactor;
            tad.vy *= brakeFactor;
            dx *= 2;
            dy *= 2;
          }
        }
      }

      // Keyboard - only respond to keyboard if selected
      if (isSelected) {
        if (keys['arrowleft'] || keys['a']) {
          dx = -1;
          moveTarget = null;
          tad.moveTarget = null;
        }
        if (keys['arrowright'] || keys['d']) {
          dx = 1;
          moveTarget = null;
          tad.moveTarget = null;
        }
        if (keys['arrowup'] || keys['w']) {
          dy = -1;
          moveTarget = null;
          tad.moveTarget = null;
        }
        if (keys['arrowdown'] || keys['s']) {
          dy = 1;
          moveTarget = null;
          tad.moveTarget = null;
        }
      }
    }

    if (!(carried || isSelected || duty || hasPerCreatureTarget)) tad.strikeTarget = null;
    if (carried) dx = dy = 0;

    // Normalize diagonal
    if (dx !== 0 && dy !== 0) {
      const magnitude = Math.sqrt(dx * dx + dy * dy);
      dx /= magnitude;
      dy /= magnitude;
    }


    // Apply movement
    const moveSpeed = MOVE_SPEED * paceOf(tad);

    if (tad.type === 'bacteria' && !bodyOf(tad)) {
      // Bacteria have fixed constant speed - no acceleration/sprint behavior, no coasting
      const bacteriaSpeed = 0.5; // Constant slow pace
      if (dx !== 0 || dy !== 0) {
        tad.vx = dx * bacteriaSpeed;
        tad.vy = dy * bacteriaSpeed;
      } else {
        // Bacteria stop immediately when no direction input (no coasting)
        tad.vx = 0;
        tad.vy = 0;
      }
    } else {
      // Cells, tadpoles and bodies gather speed
      if (dx !== 0 || dy !== 0) {
        tad.vx += dx * moveSpeed;
        tad.vy += dy * moveSpeed;
      }
    }

    // Friction (skip for bacteria when actively moving - they have fixed speed)
    const isBacteriaActivelyMoving = tad.type === 'bacteria' && !bodyOf(tad) && (dx !== 0 || dy !== 0);
    if (!isBacteriaActivelyMoving) {
      tad.vx *= FRICTION;
      tad.vy *= FRICTION;
    }

    // Come to rest, but not while swimming: a cell setting off is slower than this
    if (dx === 0 && dy === 0) {
      if (Math.abs(tad.vx) < 0.01) tad.vx = 0;
      if (Math.abs(tad.vy) < 0.01) tad.vy = 0;
    }

    const pace = Biomes.valueAt('speed', tad.x, tad.y);
    tad.x += tad.vx * pace;
    tad.y += tad.vy * pace;
    updateDash(tad);
    if (!tad.body) Terrain.collide(tad); // Bodies as a whole: see updateBodies

    // Sanity check: reset position if it becomes invalid (NaN/Infinity)
    if (!isFinite(tad.x) || !isFinite(tad.y)) {
      console.warn('Creature position became invalid, resetting to camera position');
      tad.x = camera.x || 0;
      tad.y = camera.y || 0;
      tad.vx = 0;
      tad.vy = 0;
    }

    tad.renderX = tad.x;
    tad.renderY = tad.y;

    // Apply attack lunge animation
    if (tad.attackLungeTime) {
      const timeSinceLunge = Date.now() - tad.attackLungeTime;
      if (timeSinceLunge < ATTACK_LUNGE_DURATION * 2) {
        // Lunge forward then bob back
        let lungeProgress;
        let isLunging = false;

        if (timeSinceLunge < ATTACK_LUNGE_DURATION) {
          // Lunge forward (0 to 1) - sudden jerky motion
          lungeProgress = timeSinceLunge / ATTACK_LUNGE_DURATION;
          isLunging = true;
          // Jerky easing - fast acceleration
          lungeProgress = lungeProgress * lungeProgress;
        } else {
          // Bob back (1 to 0) - slower, with squish
          lungeProgress = 1 - (timeSinceLunge - ATTACK_LUNGE_DURATION) / ATTACK_LUNGE_DURATION;
          // Ease out with bounce
          lungeProgress = Math.sqrt(lungeProgress);
        }

        const lungeOffset = lungeProgress * ATTACK_LUNGE_DISTANCE;

        tad.renderX += Math.cos(tad.attackLungeAngle) * lungeOffset;
        tad.renderY += Math.sin(tad.attackLungeAngle) * lungeOffset;

        // Add squish effect when pulling back (spring loading)
        if (!isLunging) {
          // Squish gets stronger as we pull back (compress like a spring)
          const squishAmount = (1 - lungeProgress) * 0.7; // Max 70% squish
          tad.attackSquish = squishAmount;
          tad.attackSquishAngle = tad.attackLungeAngle;
        } else {
          tad.attackSquish = 0;
        }
      } else {
        tad.attackLungeTime = null;
        tad.attackSquish = 0;
      }
    }

    // Check for food collisions
    for (let foodItem of Object.values(food)) {
      // Skip if already eaten this frame by another tadpole
      if (eatenThisFrame.has(foodItem.id)) continue;

      const dx = tad.x - foodItem.x;
      const dy = tad.y - foodItem.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Add pickup buffer so you don't have to move exactly over food
      const FOOD_PICKUP_BUFFER = 15;
      if (distance < tad.radius + foodItem.radius + FOOD_PICKUP_BUFFER) {
        // Regular food: check food capacity
        const foodCapacity = getFoodCapacity(tad);
        const currentFood = tad.food || 0;

        const taker = currentFood < foodCapacity ? tad : overflowTaker(tad);
        if (taker) {
          taker.food = Math.min(getFoodCapacity(taker), (taker.food || 0) + eatPlankton(taker));
          eatenThisFrame.add(foodItem.id);
          // Add to vanishing with suck-in animation targeting this tadpole
          vanishingFood.push({
            ...foodItem,
            vanishTime: Date.now(),
            target: tad,
            targetX: tad.x,
            targetY: tad.y,
            startX: foodItem.x,
            startY: foodItem.y
          });
          delete food[foodItem.id];
          socket.emit('eatFood', foodItem.id);
        }
      }
    }

    // Collision with own tadpoles
    for (let otherTad of myTadpoles) {
      if (otherTad.id === tad.id || slidesPast(tad, otherTad) || tad.bornFrom || otherTad.bornFrom) continue;

      const dx = tad.x - otherTad.x;
      const dy = tad.y - otherTad.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const minDistance = tad.radius + otherTad.radius;

      if (distance < minDistance && distance > 0) {
        // Apart, without a bounce, and no faster than it swims: nobody shoves a wall about
        const step = Math.min((minDistance - distance) * wayApart(tad, otherTad), topSpeedOf(tad));
        tad.x += dx / distance * step;
        tad.y += dy / distance * step;
      }
    }

    // Collision with other players' creatures
    for (const other of Object.values(strangers)) {
      const dx = tad.x - other.x;
      const dy = tad.y - other.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const minDistance = tad.radius + other.radius;

      if (distance < minDistance && distance > 0) {
        // Calculate bounce
        const angle = Math.atan2(dy, dx);
        const overlap = minDistance - distance;

        // Push apart
        const pushX = Math.cos(angle) * overlap * 0.5;
        const pushY = Math.sin(angle) * overlap * 0.5;

        tad.x += pushX;
        tad.y += pushY;

        // Bounce velocity
        const bounceStrength = 0.3;
        tad.vx += Math.cos(angle) * bounceStrength;
        tad.vy += Math.sin(angle) * bounceStrength;
      }
    }

    // Collision with NPCs
    for (let npc of Object.values(npcs)) {
      const dx = tad.x - npc.x;
      const dy = tad.y - npc.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const minDistance = tad.radius + npc.radius;

      if (distance < minDistance && distance > 0) {
        // Calculate bounce
        const angle = Math.atan2(dy, dx);
        const overlap = minDistance - distance;

        // Push apart
        const pushX = Math.cos(angle) * overlap * 0.5;
        const pushY = Math.sin(angle) * overlap * 0.5;

        tad.x += pushX;
        tad.y += pushY;

        // Bounce velocity
        const bounceStrength = 0.3;
        tad.vx += Math.cos(angle) * bounceStrength;
        tad.vy += Math.sin(angle) * bounceStrength;
      }
    }

    // Health regeneration
    if (Date.now() - tad.lastHit > 1000) {
      // Use correct max health based on type
      const maxHealth = maxHealthOf(tad);
      tad.maxHealth = maxHealth;
      // Max health never cuts existing health (the /health cheat can exceed it)
      if (tad.health < maxHealth) {
        tad.health = Math.min(maxHealth, tad.health + HEALTH_REGEN_RATE * regenFactor(tad) * (Date.now() - tad.lastHit > REST_TIME ? REST_HEAL : 1));
      }
      // Update playerHealth to track the first tadpole's health
      if (myTadpoles[0] === tad) {
        playerHealth = tad.health;
      }
    }

    // Bacteria farming - passive food generation
    if (tad.type === 'bacteria' && tad.isFarming) {
      // Slow down while farming (bacteria stays mostly still to farm)
      tad.vx *= 0.95;
      tad.vy *= 0.95;

      // Generate food passively (accumulate fractional food, round when displaying)
      const foodCapacity = getFoodCapacity(tad);
      const currentFood = tad.food || 0;
      if (currentFood < foodCapacity) {
        // Accumulate fractional food internally
        tad.farmingAccumulator = (tad.farmingAccumulator || 0) + BACTERIA_FARM_RATE * farmFactor(tad);
        // When accumulator reaches 1, add 1 food
        if (tad.farmingAccumulator >= 1) {
          tad.food = Math.min(Math.floor(currentFood) + 1, foodCapacity);
          tad.farmingAccumulator -= 1;
        }
      }
    }

    if (tad.isHibernating) {
      tad.vx = tad.vy = 0;
      if (Date.now() - tad.hibernationStartTime >= hibernationDuration(tad)) giveBirth(tad);
    }
    if (tad.isSplitting) {
      tad.vx *= 0.9;
      tad.vy *= 0.9;
      if (Date.now() - tad.splitStartTime >= Cells.SPLIT_TIME) finishSplit(tad);
    }
    if (tad.bornFrom) Cells.emerge(tad);

    // Check transformation completion
    if (tad.isTransforming && tad.transformationStartTime) {
      // Stop all movement while transforming
      tad.vx *= 0.9;
      tad.vy *= 0.9;

      const elapsed = Date.now() - tad.transformationStartTime;
      const progress = Math.min(elapsed / TRANSFORMATION_DURATION, 1);

      // Gradually increase radius from tadpole to cell size
      const startRadius = tad.baseRadius || TADPOLE_RADIUS;
      tad.radius = startRadius + (CELL_RADIUS - startRadius) * progress;

      if (elapsed >= TRANSFORMATION_DURATION) {
        // Complete the transformation
        tad.type = 'cell';
        tad.radius = CELL_RADIUS;
        tad.color = '#4a5f7f'; // Less dark hue of dark blue

        tad.tail = null;
        tad.trail = null;
        tad.grownAt = Date.now(); // For the flash of light
        syncCreaturesToServer(); // Wild cells leave it alone from now on

        // Ensure angle and wiggle offset are set for cell
        if (!tad.angle) {
          tad.angle = 0;
        }
        if (!tad.wiggleOffset) {
          tad.wiggleOffset = Math.random() * Math.PI * 2;
        }

        // End transformation
        tad.isTransforming = false;
        tad.transformationStartTime = null;
        tad.baseRadius = null;

        // Update UI to show hibernate button for cell
        updateSelectionCount();

        console.log('Transformation complete! Now a cell.');
      }
    }

    // Check death (unless invincibility mode is enabled)
    if (tad.health <= 0 && !invincibilityMode && !trySecondWind(tad)) {
      handleDeath(tad);
    }

    // Only update tail for tadpoles, not cells
    if (tad.type === 'tadpole' && !bodyOf(tad)) {
      updateTail(tad, time);
    }
    // Update cell tail for cells with speed upgrade level 2+
    if (tad.type === 'cell' && tad.hasCellTail && !bodyOf(tad)) {
      updateCellTail(tad, time);
    }
    // Update angle for cells WITHOUT hasCellTail (so they still face movement direction)
    if (tad.type === 'cell' && !tad.hasCellTail && !bodyOf(tad)) {
      const vx = tad.vx || 0;
      const vy = tad.vy || 0;
      const speed = Math.sqrt(vx * vx + vy * vy);
      if (speed > 0.1) {
        const targetAngle = Math.atan2(vy, vx);
        let angleDiff = targetAngle - (tad.angle || 0);
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        tad.angle = (tad.angle || 0) + angleDiff * 0.06;
        // Normalize angle
        while (tad.angle > Math.PI) tad.angle -= Math.PI * 2;
        while (tad.angle < -Math.PI) tad.angle += Math.PI * 2;
      } else if (tad.angle === undefined) {
        tad.angle = 0;
      }
    }
  }

  if (!isSecondaryWindow) {
    updateBodies();
    blockBySolidCells();
  }

  // Update camera to follow selected tadpole or main tadpole
  if (myTadpoles.length > 0) {
    let cameraTarget = myTadpoles[0];

    // If there's a selected tadpole, track that one
    if (selectedTadpoles.size > 0) {
      const selectedId = Array.from(selectedTadpoles)[0];
      const selectedTad = myTadpoles.find(t => t.id === selectedId);
      if (selectedTad) {
        cameraTarget = selectedTad;
      }
    }

    const watched = centreOf(cameraTarget);
    camera.targetX = watched.x;
    camera.targetY = watched.y;
    camera.x += (camera.targetX - camera.x) * CAMERA_SMOOTHING;
    camera.y += (camera.targetY - camera.y) * CAMERA_SMOOTHING;
  }

  // Show/hide menu based on selection
  if (selectedTadpoles.size > 0) {
    selectionMenu.classList.remove('hidden');
  } else {
    selectionMenu.classList.add('hidden');
  }

  tellServer(now);
}

// One of ours has died
function handleDeath(tad) {
  Dust.die(tad.x, tad.y, tad.radius, tad, true, false);
  dropAllItems(tad);
  report(); // The server should know it where it died
  myTadpoles = myTadpoles.filter(t => t !== tad);
  selectedTadpoles.delete(tad.id);
  socket.emit('creatureDied', { creatureId: tad.id });
  if (myTadpoles.length) {
    syncCreaturesToServer();
    updateSelectionCount();
    return;
  }
  socket.emit('playerDied');
  showDeath();
}

function spawnDamageText(x, y, damage, customText = null) {
  damageTexts.push({
    x: x,
    y: y,
    damage: Math.round(damage),
    customText: customText, // Shown instead of the damage
    startTime: Date.now(),
    duration: 1000 // 1 second
  });
}

function drawDamageTexts() {
  const now = Date.now();

  // Draw and update damage texts
  damageTexts = damageTexts.filter(text => {
    const elapsed = now - text.startTime;

    if (elapsed > text.duration) {
      return false; // Remove expired text
    }

    const progress = elapsed / text.duration;
    const opacity = 1 - progress; // Fade out
    const offsetY = -progress * 60; // Float upward 60 pixels

    // Draw damage text
    ctx.save();
    ctx.font = `700 13px ${LOOK_FONT}`;
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Use custom text if provided, otherwise show damage
    let displayText;
    let fillColor;
    if (text.customText) {
      displayText = text.customText;
      fillColor = displayText.startsWith('CRIT') ? `rgba(255, 200, 60, ${opacity})` : `rgba(100, 200, 255, ${opacity})`; // Blue for special
    } else {
      displayText = `-${text.damage}`;
      fillColor = `rgba(255, 120, 110, ${opacity})`; // Red for damage
    }

    ctx.strokeStyle = `rgba(3, 12, 22, ${opacity * 0.6})`;
    ctx.lineWidth = 3;
    ctx.fillStyle = fillColor;

    ctx.strokeText(displayText, text.x, text.y + offsetY);
    ctx.fillText(displayText, text.x, text.y + offsetY);

    ctx.restore();

    return true; // Keep the text
  });
}

// Render loop
function render() {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); // Before save(): what comes after restore() needs it too
  ctx.save();
  ctx.clearRect(0, 0, view.width, view.height);
  if (!Sea.draw()) {
    drawWater();
    drawPlainRock();
  }

  const offsetX = view.width / 2 - camera.x;
  const offsetY = view.height / 2 - camera.y;
  ctx.translate(offsetX, offsetY);

  const time = Date.now() / 1000;

  drawLandmarks();

  // Draw ambient particles (before food, as background elements)
  particles.forEach(particle => {
    // Only render particles in view
    const viewPadding = 100;
    if (particle.x < camera.x - view.width / 2 - viewPadding ||
        particle.x > camera.x + view.width / 2 + viewPadding ||
        particle.y < camera.y - view.height / 2 - viewPadding ||
        particle.y > camera.y + view.height / 2 + viewPadding) {
      return;
    }

    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${particle.brightness * 0.4})`; // Semi-transparent white
    ctx.fill();
  });

  // Draw food
  Object.values(food).forEach(foodItem => {
    // Spawn animation - pop effect
    let scale = 1;
    let glowAlpha = 0;
    const spawnDuration = 300; // 300ms spawn animation

    if (foodItem.spawnTime) {
      const elapsed = Date.now() - foodItem.spawnTime;
      if (elapsed < spawnDuration) {
        const progress = elapsed / spawnDuration;
        // Pop: start at 0, overshoot to 1.4, settle to 1
        if (progress < 0.4) {
          scale = (progress / 0.4) * 1.4;
        } else {
          const settleProgress = (progress - 0.4) / 0.6;
          scale = 1.4 - 0.4 * settleProgress;
        }
        glowAlpha = (1 - progress) * 0.6;
      } else {
        // Animation complete, remove spawnTime
        delete foodItem.spawnTime;
      }
    }

    // Plankton from vents shrinks and fades through the second half of its life
    const fresh = foodItem.goneAt ? Math.max(0, Math.min(1, (foodItem.goneAt - Date.now()) / (foodItem.ttl / 2))) : 1;
    ctx.globalAlpha = 0.25 + 0.75 * fresh;

    const drawRadius = foodItem.radius * scale * (0.5 + 0.5 * fresh);

    // Spawn glow effect
    if (glowAlpha > 0) {
      ctx.beginPath();
      ctx.arc(foodItem.x, foodItem.y, drawRadius * 2.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(200, 255, 200, ${glowAlpha * 0.4})`;
      ctx.fill();
    }

    drawPlankton(foodItem, foodItem.x, foodItem.y, drawRadius);

    // Cursor around food if targeting
    if (moveTarget && moveTarget.isFoodTarget && moveTarget.foodId === foodItem.id) {
      drawTargetRing(foodItem.x, foodItem.y, drawRadius + 8, '255, 213, 74');
    }
  });

  ctx.globalAlpha = 1;

  // Draw vanishing food with suck-in animation
  const vanishDuration = 250; // Faster for suck-in effect
  for (let i = vanishingFood.length - 1; i >= 0; i--) {
    const foodItem = vanishingFood[i];
    const elapsed = Date.now() - foodItem.vanishTime;

    if (elapsed >= vanishDuration) {
      // Animation complete, remove from array
      vanishingFood.splice(i, 1);
      continue;
    }

    const progress = elapsed / vanishDuration;

    // Calculate position - move towards target if we have one
    let drawX = foodItem.x;
    let drawY = foodItem.y;
    if (foodItem.targetX !== undefined && foodItem.startX !== undefined) {
      // Ease-in curve for accelerating suck effect
      // Food already being pulled in keeps moving instead of stopping first
      const moving = Math.min(1, Math.hypot(foodItem.pullX || 0, foodItem.pullY || 0) / 2);
      const easeProgress = moving * progress + (1 - moving) * progress * progress * progress;
      // Follow the creature: it has moved on since
      const targetX = foodItem.target?.renderX ?? foodItem.targetX, targetY = foodItem.target?.renderY ?? foodItem.targetY;
      drawX = foodItem.startX + (targetX - foodItem.startX) * easeProgress;
      drawY = foodItem.startY + (targetY - foodItem.startY) * easeProgress;
    }

    // Shrink as it gets sucked in
    const scale = 1 - progress * 0.8; // Shrink to 20% of original size
    const alpha = 1 - progress * progress; // Fade out with ease
    const drawRadius = foodItem.radius * scale;

    drawPlankton(foodItem, drawX, drawY, drawRadius, alpha);
  }

  // Draw NPCs
  poseBodies(Object.values(npcs));
  Cells.drawSkins(Object.values(npcs));
  Object.values(npcs).forEach(npc => {
    // Update cell tail for NPCs that have Motor Tail upgrade
    if (npc.type === 'cell' && npc.hasCellTail) {
      updateCellTail(npc, time, true);
    }
    drawEntity(npc, false, true);
  });

  // Draw other players and their creatures
  Object.values(players).forEach(player => {
    // If player has creatures array with data, draw from that (more accurate positions)
    if (player.creatures && player.creatures.length > 0) {
      // Initialize creature render cache if needed (for smooth interpolation)
      if (!player._creatureRenderCache) {
        player._creatureRenderCache = {};
      }

      const shown = player.creatures.map((creature, index) => {
        const creatureId = creature.id || `creature_${index}`;

        // Get or create cached render data for this creature
        let cached = player._creatureRenderCache[creatureId];
        if (!cached) {
          cached = {
            renderX: creature.x,
            renderY: creature.y,
            x: creature.x,
            y: creature.y,
            prevX: creature.x, // For velocity estimation
            prevY: creature.y,
            vx: 0, // Estimated velocity
            vy: 0,
            angle: creature.angle || 0,
            // Cache visual properties so they don't regenerate every frame
            wiggleOffset: Math.random() * Math.PI * 2,
            cellTail: null, // For cells with Motor Tail
            tail: null, // For tadpoles
            trail: null // Trail for tadpoles (needed by updateTail)
          };
          player._creatureRenderCache[creatureId] = cached;
        }

        // Frame-rate independent smooth interpolation
        const targetFPS = 60;
        const posFactor = 1 - Math.pow(1 - 0.08, renderDeltaTime * targetFPS / 1000);
        const renderFactor = 1 - Math.pow(1 - 0.25, renderDeltaTime * targetFPS / 1000);
        const angleFactor = 1 - Math.pow(1 - 0.12, renderDeltaTime * targetFPS / 1000);

        // Store previous position before updating
        const prevX = cached.x;
        const prevY = cached.y;

        cached.x += (creature.x - cached.x) * posFactor;
        cached.y += (creature.y - cached.y) * posFactor;
        cached.renderX += (cached.x - cached.renderX) * renderFactor;
        cached.renderY += (cached.y - cached.renderY) * renderFactor;
        Object.assign(creature, { renderX: cached.renderX, renderY: cached.renderY }); // Whoever attacks it aims there

        // Estimate velocity per frame from position change (for tail animation)
        // Use smooth interpolation to avoid jerky velocity changes
        const velFactor = 0.3;
        const newVx = (cached.x - prevX) * (1000 / 60 / Math.max(renderDeltaTime, 1));
        const newVy = (cached.y - prevY) * (1000 / 60 / Math.max(renderDeltaTime, 1));
        cached.vx += (newVx - cached.vx) * velFactor;
        cached.vy += (newVy - cached.vy) * velFactor;

        // Smooth angle interpolation (handle wrap-around, frame-rate independent)
        let angleDiff = (creature.angle || 0) - cached.angle;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        cached.angle += Math.max(-0.15, Math.min(0.15, angleDiff * angleFactor));

        // Create a renderable creature object with all needed properties
        const renderCreature = {
          ...creature,
          x: cached.x,
          y: cached.y,
          renderX: cached.renderX,
          renderY: cached.renderY,
          vx: cached.vx, // Estimated velocity for tail animation
          vy: cached.vy,
          color: player.color || '#4a5a6a',
          name: player.name,
          // Ensure basic properties exist for rendering
          angle: cached.angle, // Use interpolated angle for smooth rotation
          radius: creature.radius || (creature.type === 'cell' ? 15 : (creature.type === 'bacteria' ? 6 : 8)),
          health: creature.health || 100,
          maxHealth: creature.maxHealth || creature.health || 100,
          lastHit: 0,
          lastAttack: 0,
          // Use cached visual properties to prevent regeneration every frame
          wiggleOffset: cached.wiggleOffset,
          cellTail: cached.cellTail,
          tail: cached.tail,
          trail: cached.trail // Trail for tadpoles (needed by updateTail)
        };

        return { creature, cached, renderCreature };
      });
      poseBodies(shown.map(s => s.renderCreature));
      Cells.drawSkins(shown.map(s => s.renderCreature));

      shown.forEach(({ creature, cached, renderCreature }) => {
        // Update tail animation EVERY FRAME for remote creatures
        // This makes tails move naturally instead of being frozen
        if (creature.type === 'tadpole') {
          updateTail(renderCreature, time, true); // true = isRemote, don't update angle
          // Update cached tail and trail with animated positions
          if (renderCreature.tail) {
            cached.tail = renderCreature.tail;
          }
          if (renderCreature.trail) {
            cached.trail = renderCreature.trail;
          }
        } else if (creature.type === 'cell' && creature.hasCellTail) {
          updateCellTail(renderCreature, time, true); // true = isRemote, don't update angle
          // Update cached cellTail with animated positions
          if (renderCreature.cellTail) {
            cached.cellTail = renderCreature.cellTail;
          }
        }

        drawEntity(renderCreature, false, false);

        // Store any newly generated visual properties back to cache
        if (renderCreature.cellTail && !cached.cellTail) {
          cached.cellTail = renderCreature.cellTail;
        }
        if (renderCreature.tail && !cached.tail) {
          cached.tail = renderCreature.tail;
        }
      });

      // Clean up old cached creatures that no longer exist
      const currentIds = new Set(player.creatures.map((c, i) => c.id || `creature_${i}`));
      for (let id in player._creatureRenderCache) {
        if (!currentIds.has(id)) {
          delete player._creatureRenderCache[id];
        }
      }
    }
  });

  // Draw own tadpoles
  if (isSecondaryWindow) poseBodies(myTadpoles);
  Cells.drawSkins(myTadpoles);
  myTadpoles.forEach(tad => {
    const isSelected = selectedTadpoles.has(tad.id);
    drawEntity(tad, true, false, isSelected);

    // Highlight while choosing who joins a group
    if (waitingForSupportTarget) {
      const x = tad.renderX || tad.x;
      const y = tad.renderY || tad.y;

      if (tad.id === supportSourceId) {
        // Source creature - show it's waiting to select a target
        const pulseTime = Date.now() / 400;
        const pulseAlpha = 0.6 + Math.sin(pulseTime) * 0.2;

        ctx.strokeStyle = `rgba(255, 255, 0, ${pulseAlpha})`; // Consistent yellow
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, tad.radius + 6, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Valid target - show it can be selected
        const pulseTime = Date.now() / 500;
        const pulseAlpha = 0.5 + Math.sin(pulseTime) * 0.3;

        ctx.strokeStyle = `rgba(100, 255, 100, ${pulseAlpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, tad.radius + 8, 0, Math.PI * 2);
        ctx.stroke();

        // Draw inner glow
        ctx.strokeStyle = `rgba(100, 255, 100, ${pulseAlpha * 0.5})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, tad.radius + 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  });

  Scenery.drawAbove();

  // Over all of them, so no rim or neighbour hides which ones are selected
  myTadpoles.forEach(tad => { if ((tad.type === 'cell' || tad.body) && selectedTadpoles.has(tad.id)) Cells.outline(tad); });

  // Cursor around attack target, and fainter around the others of its pack that are being fought
  const markFoe = (foe) => drawTargetRing(foe.renderX ?? foe.x, foe.renderY ?? foe.y, foe.radius + 10, '255, 105, 105');
  if (attackTarget) markFoe(attackTarget);
  ctx.globalAlpha = 0.45;
  otherFoes().forEach(markFoe);
  ctx.globalAlpha = 1;

  // Cursor at move target location (not food target, that's drawn with food)
  if (moveTarget && !moveTarget.isFoodTarget) {
    drawMoveMarker(moveTarget.x, moveTarget.y);
  }

  drawExpansionWorld();
  drawNames();

  // Draw damage texts
  drawDamageTexts();

  ctx.restore();

  // Draw soft vignette effect (screen-space overlay)
  drawDarkness();
  if (!Sea.on) drawVignette();
  drawCreatureArrows();
  updateHibernationMenu();

  // Draw minimap or full map
  if (myTadpoles.length > 0) {
    if (fullMapVisible) {
      drawFullMap();
    } else {
      drawMinimap();
    }
  }
}

function drawVignette() {
  // Create radial gradient from center (transparent) to edges (dark)
  const centerX = view.width / 2;
  const centerY = view.height / 2;
  // Use the diagonal distance to ensure vignette covers corners
  const radius = Math.sqrt(centerX * centerX + centerY * centerY);

  // Gradient from center to edges - start fading at 30% of radius
  const vignette = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(0.3, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(0.7, 'rgba(0, 0, 0, 0.21)');
  vignette.addColorStop(0.9, 'rgba(0, 0, 0, 0.56)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.84)');

  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, view.width, view.height);
}

function drawEntity(entity, isMe, isNPC, isSelected = false) {
  const x = entity.renderX || entity.x;
  const y = entity.renderY || entity.y;

  // Spawn animation for NPCs
  let spawnScale = 1;
  let spawnGlowAlpha = 0;
  const spawnDuration = 400; // 400ms spawn animation

  if (entity.spawnTime && isNPC) {
    const elapsed = Date.now() - entity.spawnTime;
    if (elapsed < spawnDuration) {
      const progress = elapsed / spawnDuration;
      // Pop effect: start at 0, overshoot to 1.3, settle to 1
      if (progress < 0.4) {
        spawnScale = (progress / 0.4) * 1.3;
      } else {
        const settleProgress = (progress - 0.4) / 0.6;
        spawnScale = 1.3 - 0.3 * settleProgress;
      }
      spawnGlowAlpha = (1 - progress) * 0.5;
    } else {
      // Animation complete, remove spawnTime
      delete entity.spawnTime;
    }
  }

  drawShade(entity, x, y);

  // Draw spawn glow effect
  if (spawnGlowAlpha > 0) {
    ctx.beginPath();
    ctx.arc(x, y, entity.radius * 3 * spawnScale, 0, Math.PI * 2);
    const glowColor = entity.type === 'cell'
      ? `rgba(100, 150, 220, ${spawnGlowAlpha * 0.4})`
      : `rgba(200, 100, 100, ${spawnGlowAlpha * 0.4})`;
    ctx.fillStyle = glowColor;
    ctx.fill();
  }

  // Apply spawn scale transform
  if (spawnScale !== 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(spawnScale, spawnScale);
    ctx.translate(-x, -y);
  }

  // Only initialize tail for tadpoles
  if (entity.type === 'tadpole' && !entity.tail) {
    initializeTadpole(entity);
  }

  if (entity.variant === 'dickinsonia') {
    drawDickinsonia(entity, x, y);
  } else if (entity.variant === 'phage' || entity.variant === 'sentinel') {
    drawGuard(entity, x, y);
  } else if (entity.type === 'cell') {
    Cells.draw(entity, isMe, isNPC);
  } else if (entity.type === 'bacteria') {
    Cells.drawBacterium(entity, isMe, isSelected);
  } else {
    drawTadpole(entity, isMe, isNPC, isSelected);
  }

  // Restore transform if we applied spawn scale
  if (spawnScale !== 1) {
    ctx.restore();
  }

  // Draw health bar if damaged
  const maxHealth = entity.maxHealth || (isNPC ? NPC_MAX_HEALTH : MAX_HEALTH);
  if (entity.health < maxHealth) {
    const share = entity.health / maxHealth;
    drawBar(x, isNPC ? (y - entity.radius - 12) : (y + entity.radius + 8), Math.max(22, entity.radius * 2), share, healthRgb(share));
  }
}

function drawTadpole(entity, isMe, isNPC, isSelected) {
  const x = entity.renderX || entity.x;
  const y = entity.renderY || entity.y;
  if (entity.isTransforming || entity.act?.[0] === 'turn') {
    const act = Cells.actOf(entity);
    if (act?.kind === 'turn') return Cells.drawTurning(entity, act.p, isMe, isSelected);
  }
  if (entity.bornFrom) Cells.newborn(entity, x, y);

  // Calculate upgrade visual effects
  const healthLvl = entity.healthLevel || 0;
  const strengthLvl = entity.strengthLevel || 0;
  const totalLvl = healthLvl + strengthLvl;

  // Size bonus: +4% per combined level (max +40% at level 10 total)
  const upgradeSizeBonus = 1 + (totalLvl * 0.04);

  // Glow intensity based on level (starts at level 2)
  const upgradeGlow = totalLvl >= 2 ? Math.min((totalLvl - 1) * 0.12, 0.6) : 0;

  // Strength visual: color saturation boost
  const strengthColorBoost = strengthLvl * 0.08; // More vibrant color

  if (entity.tail && entity.tail.length > 1) {
    drawTaperedTail(entity.tail, { x, y }, entity.radius * 1.5, entity.color, 1, isSelected && myTadpoles.length > 1);
  }

  // Draw upgrade glow aura (before body)
  if (upgradeGlow > 0 && isMe) {
    ctx.save();
    ctx.translate(x, y);

    // Outer glow - health gives blue tint, strength gives orange
    const glowRadius = entity.radius * upgradeSizeBonus * 2;
    const glowGradient = ctx.createRadialGradient(0, 0, entity.radius * upgradeSizeBonus, 0, 0, glowRadius);

    // Mix colors based on health vs strength
    const healthRatio = healthLvl / Math.max(totalLvl, 1);
    const r = Math.round(100 + (1 - healthRatio) * 155);
    const g = Math.round(180 + healthRatio * 40);
    const b = Math.round(255 * healthRatio + 100 * (1 - healthRatio));

    glowGradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${upgradeGlow * 0.4})`);
    glowGradient.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${upgradeGlow * 0.15})`);
    glowGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');

    ctx.beginPath();
    ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
    ctx.fillStyle = glowGradient;
    ctx.fill();
    ctx.restore();
  }

  // Apply upgrade size to effective radius
  const effectiveRadius = entity.radius * upgradeSizeBonus;

  // Draw body
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(entity.angle);

  // Apply squish effect if attacking
  if (entity.attackSquish) {
    // Calculate squish direction relative to body angle
    const squishAngle = entity.attackSquishAngle - entity.angle;

    // Rotate to squish axis
    ctx.rotate(squishAngle);

    // Compress along attack axis, expand perpendicular (preserve volume)
    const compress = 1 - entity.attackSquish;
    const expand = 1 + entity.attackSquish * 0.8;
    ctx.scale(compress, expand);

    // Rotate back
    ctx.rotate(-squishAngle);
  }

  ctx.beginPath();
  ctx.ellipse(0, 0, effectiveRadius * 1.2, effectiveRadius, 0, 0, Math.PI * 2);

  // Enhanced color for strength upgrades
  let bodyColor = entity.color;
  if (strengthLvl > 0 && isMe) {
    // Parse hex color and boost saturation/brightness
    const r = parseInt(entity.color.slice(1, 3), 16);
    const g = parseInt(entity.color.slice(3, 5), 16);
    const b = parseInt(entity.color.slice(5, 7), 16);
    const boost = 1 + strengthColorBoost;
    const newR = Math.min(255, Math.round(r * boost));
    const newG = Math.min(255, Math.round(g * boost));
    const newB = Math.min(255, Math.round(b * boost));
    bodyColor = `rgb(${newR}, ${newG}, ${newB})`;
  }
  fillJelly(effectiveRadius, bodyColor, entity.angle);
  if (isMe && myTadpoles.length > 1) strokeOwn(isSelected);

  // Draw food particles inside body
  const currentFood = entity.food || 0;
  const foodCapacity = getFoodCapacity(entity);
  if (currentFood > 0) {
    const foodRatio = currentFood / foodCapacity;
    const maxParticles = 8; // Max visible food particles
    const particleCount = Math.min(Math.ceil(currentFood / 2), maxParticles);

    // Use entity id to create consistent particle positions
    const seed = entity.id ? entity.id.charCodeAt(0) : 0;

    for (let i = 0; i < particleCount; i++) {
      // Deterministic pseudo-random positions based on entity and particle index
      const angle = ((seed + i * 137.5) % 360) * Math.PI / 180;
      const dist = effectiveRadius * (0.25 + ((seed + i * 73) % 100) / 200);
      const px = Math.cos(angle) * dist * 0.6 - effectiveRadius * 0.2;
      const py = Math.sin(angle) * dist * 0.5;

      // Constant particle size (doesn't scale with food amount)
      const particleSize = effectiveRadius * 0.07;

      drawMeal(px, py, particleSize);
    }
  }

  // Eyes
  const eyeOffset = effectiveRadius * 0.4;
  const eyeSize = effectiveRadius * 0.25; // Fixed size, no weird scaling
  const eyes = (dx, dy, size, style) => {
    ctx.fillStyle = style;
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(eyeOffset + dx, side * eyeOffset * 0.7 + dy, size, 0, Math.PI * 2); ctx.fill(); }
  };
  if (totalLvl >= 3 && isMe) eyes(0, 0, eyeSize * 1.3, 'rgba(255, 255, 255, 0.9)');
  eyes(0, 0, eyeSize, totalLvl >= 5 && isMe ? 'rgba(60, 0, 120, 0.95)' : 'rgba(0, 0, 0, 0.8)');
  eyes(eyeSize * 0.3, -eyeSize * 0.3, eyeSize * 0.35, 'rgba(255, 255, 255, 0.8)');

  ctx.restore();

  // Name (for players and idle players, not regular NPCs)
  if (!isNPC || entity.isIdlePlayer) drawNameTag(entity, x, y - entity.radius - 15, isMe);
}

// +4% per level. A joined cell fills its slot exactly, so that neighbours share their sides
const cellSizeOf = (entity) => (entity.seams ? BODY_CELL / entity.radius : 1 + ((entity.healthLevel || 0) + (entity.strengthLevel || 0)) * 0.04);

// Update explored regions based on creature positions
function updateExploredRegions() {
  for (const tad of myTadpoles) {
    const rx = Math.floor(tad.x / FOG_REGION_SIZE), ry = Math.floor(tad.y / FOG_REGION_SIZE);
    // And the regions around it
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) explore(`${rx + dx},${ry + dy}`);
  }
}

// Check if a world position is in an explored region
function isExplored(worldX, worldY) {
  const rx = Math.floor(worldX / FOG_REGION_SIZE);
  const ry = Math.floor(worldY / FOG_REGION_SIZE);
  return exploredRegions.has(`${rx},${ry}`);
}

function drawMinimap() {
  const minimapSize = 150;
  const minimapPadding = 20;
  const minimapX = minimapPadding;
  const minimapY = minimapPadding;

  // Center minimap around player's position
  const playerX = myTadpoles.length > 0 ? myTadpoles[0].x : 0;
  const playerY = myTadpoles.length > 0 ? myTadpoles[0].y : 0;

  // What lies within a short swim. The full map (click it) shows everything explored
  const minimapWorldSize = 3200;
  const scale = minimapSize / minimapWorldSize;

  // Keep everything on it within the rounded frame
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(minimapX, minimapY, minimapSize, minimapSize, 16);
  ctx.fillStyle = 'rgba(5, 14, 26, 0.82)';
  ctx.fill();
  ctx.clip();

  drawExplored(minimapX, minimapY, minimapSize, scale, playerX, playerY);
  drawLandmarksOnMinimap(minimapX, minimapY, minimapSize, scale, playerX, playerY);
  drawStrandsOnMap(minimapX, minimapY, minimapSize, scale, playerX, playerY);

  // Draw world origin marker (0,0) if visible
  const originMapX = minimapX + minimapSize / 2 + (0 - playerX) * scale;
  const originMapY = minimapY + minimapSize / 2 + (0 - playerY) * scale;
  if (originMapX >= minimapX && originMapX <= minimapX + minimapSize &&
      originMapY >= minimapY && originMapY <= minimapY + minimapSize &&
      isExplored(0, 0)) {
    ctx.fillStyle = 'rgba(150, 180, 220, 0.5)';
    ctx.beginPath();
    ctx.arc(originMapX, originMapY, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw entities on minimap (only if in explored region)
  const drawOnMinimap = (entity) => {
    // Fog of war check - only show entities in explored regions
    if (!isExplored(entity.x, entity.y)) return;

    // Player-centered coordinates
    let mapX = minimapX + minimapSize / 2 + (entity.x - playerX) * scale;
    let mapY = minimapY + minimapSize / 2 + (entity.y - playerY) * scale;

    // Skip if outside minimap bounds
    if (mapX < minimapX || mapX > minimapX + minimapSize ||
        mapY < minimapY || mapY > minimapY + minimapSize) return;

    if (entity.type === 'cell') {
      // Draw hexagon
      ctx.save();
      ctx.translate(mapX, mapY);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        const px = Math.cos(angle) * 3;
        const py = Math.sin(angle) * 3;
        if (i === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 100, 100, 0.9)'; // Red for enemy cells
      ctx.fill();
      ctx.restore();
    } else if (entity.type === 'bacteria') {
      // Draw irregular blob for bacteria
      ctx.fillStyle = 'rgba(150, 255, 150, 0.9)'; // Light green for bacteria
      ctx.beginPath();
      ctx.arc(mapX, mapY, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.beginPath();
      ctx.arc(mapX, mapY, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  Object.values(npcs).forEach(drawOnMinimap);
  Object.values(strangers).forEach(drawOnMinimap);

  // Always draw own tadpoles at center (green/blue)
  myTadpoles.forEach((tad, index) => {
    // First tadpole is always at center, others relative to it
    let mapX, mapY;
    if (index === 0) {
      mapX = minimapX + minimapSize / 2;
      mapY = minimapY + minimapSize / 2;
    } else {
      mapX = minimapX + minimapSize / 2 + (tad.x - playerX) * scale;
      mapY = minimapY + minimapSize / 2 + (tad.y - playerY) * scale;
    }

    if (tad.type === 'cell') {
      ctx.save();
      ctx.translate(mapX, mapY);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        const px = Math.cos(angle) * 4;
        const py = Math.sin(angle) * 4;
        if (i === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(143, 240, 207, 1)';
      ctx.fill();
      ctx.restore();
    } else if (tad.type === 'bacteria') {
      // Own bacteria - bright green blob
      ctx.fillStyle = 'rgba(100, 255, 150, 1)';
      ctx.beginPath();
      ctx.arc(mapX, mapY, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(100, 200, 255, 1)';
      ctx.beginPath();
      ctx.arc(mapX, mapY, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Restore canvas state (removes clipping)
  ctx.restore();

  // Draw border on top (outside clipping region)
  ctx.strokeStyle = 'rgba(150, 215, 240, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(minimapX, minimapY, minimapSize, minimapSize, 16);
  ctx.stroke();
}

// Full map overlay - shows larger map when minimap is clicked
function drawFullMap() {
  const padding = 50;
  const mapSize = Math.min(view.width, view.height) - padding * 2;
  const mapX = (view.width - mapSize) / 2;
  const mapY = (view.height - mapSize) / 2;

  // Semi-transparent background overlay
  ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.fillRect(0, 0, view.width, view.height);

  // Map background
  ctx.fillStyle = 'rgba(5, 8, 15, 0.95)';
  ctx.fillRect(mapX, mapY, mapSize, mapSize);

  // Calculate world bounds based on explored regions
  let minWorldX = Infinity, maxWorldX = -Infinity;
  let minWorldY = Infinity, maxWorldY = -Infinity;

  exploredRegions.forEach(regionKey => {
    const [rx, ry] = regionKey.split(',').map(Number);
    const worldX = rx * FOG_REGION_SIZE;
    const worldY = ry * FOG_REGION_SIZE;
    minWorldX = Math.min(minWorldX, worldX);
    maxWorldX = Math.max(maxWorldX, worldX + FOG_REGION_SIZE);
    minWorldY = Math.min(minWorldY, worldY);
    maxWorldY = Math.max(maxWorldY, worldY + FOG_REGION_SIZE);
  });

  // Include player position in bounds
  const playerX = myTadpoles.length > 0 ? myTadpoles[0].x : 0;
  const playerY = myTadpoles.length > 0 ? myTadpoles[0].y : 0;
  minWorldX = Math.min(minWorldX, playerX - 500);
  maxWorldX = Math.max(maxWorldX, playerX + 500);
  minWorldY = Math.min(minWorldY, playerY - 500);
  maxWorldY = Math.max(maxWorldY, playerY + 500);

  // Ensure minimum world size
  const worldWidth = Math.max(maxWorldX - minWorldX, 2000);
  const worldHeight = Math.max(maxWorldY - minWorldY, 2000);
  const centerX = (minWorldX + maxWorldX) / 2;
  const centerY = (minWorldY + maxWorldY) / 2;

  const scale = mapSize / Math.max(worldWidth, worldHeight);

  // Set up clipping
  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX, mapY, mapSize, mapSize);
  ctx.clip();

  drawExplored(mapX, mapY, mapSize, scale, centerX, centerY);
  drawLandmarksOnMinimap(mapX, mapY, mapSize, scale, centerX, centerY);
  drawStrandsOnMap(mapX, mapY, mapSize, scale, centerX, centerY, true);

  // Draw origin marker
  const originScreenX = mapX + mapSize / 2 + (0 - centerX) * scale;
  const originScreenY = mapY + mapSize / 2 + (0 - centerY) * scale;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.arc(originScreenX, originScreenY, 6, 0, Math.PI * 2);
  ctx.fill();

  // Helper to draw entities
  const drawEntity = (entity, color, size) => {
    if (!isExplored(entity.x, entity.y)) return;
    const screenX = mapX + mapSize / 2 + (entity.x - centerX) * scale;
    const screenY = mapY + mapSize / 2 + (entity.y - centerY) * scale;
    if (screenX < mapX || screenX > mapX + mapSize ||
        screenY < mapY || screenY > mapY + mapSize) return;

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(screenX, screenY, size, 0, Math.PI * 2);
    ctx.fill();
  };

  // Draw NPCs
  Object.values(npcs).forEach(npc => {
    if (npc.health <= 0) return;
    const color = npc.isIdlePlayer ? 'rgba(255, 200, 100, 0.8)' :
                  npc.type === 'cell' ? 'rgba(255, 100, 100, 0.8)' : 'rgba(255, 150, 150, 0.8)';
    drawEntity(npc, color, npc.type === 'cell' ? 5 : 3);
  });

  // Other players' creatures nearby
  for (const c of Object.values(strangers)) if (c.health > 0) drawEntity(c, 'rgba(255, 255, 100, 0.8)', 4);

  // Draw own creatures (larger, bright)
  myTadpoles.forEach(tad => {
    const screenX = mapX + mapSize / 2 + (tad.x - centerX) * scale;
    const screenY = mapY + mapSize / 2 + (tad.y - centerY) * scale;
    ctx.fillStyle = tad.type === 'cell' ? 'rgba(100, 255, 100, 1)' :
                    tad.type === 'bacteria' ? 'rgba(100, 255, 150, 1)' : 'rgba(100, 200, 255, 1)';
    ctx.beginPath();
    ctx.arc(screenX, screenY, 6, 0, Math.PI * 2);
    ctx.fill();

    // Pulse effect for current creature
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(screenX, screenY, 10, 0, Math.PI * 2);
    ctx.stroke();
  });

  ctx.restore();

  // Draw border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(mapX, mapY, mapSize, mapSize);

  // Draw instruction text
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.font = '14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('Click anywhere to close', view.width / 2, mapY + mapSize + 30);
}

function hexToRGBA(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Fixed timestep game loop for frame-rate independent physics
const PHYSICS_FPS = 60;
const PHYSICS_TIMESTEP = 1000 / PHYSICS_FPS; // 16.67ms per physics step
let lastFrameTime = performance.now();
let lastRenderTime = performance.now();
let accumulatedTime = 0;
let renderDeltaTime = PHYSICS_TIMESTEP; // For frame-rate independent interpolation

function gameLoop() {
  const now = performance.now();
  const frameTime = now - lastFrameTime;
  lastFrameTime = now;

  // Track render delta time for frame-rate independent visual interpolation
  renderDeltaTime = now - lastRenderTime;
  lastRenderTime = now;

  // Cap accumulated time to prevent spiral of death on slow frames
  accumulatedTime += Math.min(frameTime, 100);

  // Run physics updates at fixed timestep
  while (accumulatedTime >= PHYSICS_TIMESTEP) {
    update(1); // Always 1 physics step
    accumulatedTime -= PHYSICS_TIMESTEP;
  }

  // Update fog of war explored regions
  updateExploredRegions();

  render();
  updateStatsDisplay();
  updateTutorialProgress();
  requestAnimationFrame(gameLoop);
}

initExpansion();
gameLoop();
goOnline();
