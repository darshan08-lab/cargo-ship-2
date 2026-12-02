/**
 * LevelData & Difficulty Config - 10 progressive cargo missions, container specs, and difficulty modifiers.
 */
(function (global) {
  'use strict';

  const CONTAINER_COLORS = {
    red:    { name: 'Red',    fill: '#d93f34', dark: '#8d2018', light: '#f46a5f', trim: '#ffd6d2' },
    blue:   { name: 'Blue',   fill: '#247ba0', dark: '#134961', light: '#4ea8cf', trim: '#d5f0fc' },
    green:  { name: 'Green',  fill: '#2a9d5c', dark: '#175e35', light: '#54c484', trim: '#d7f9e6' },
    yellow: { name: 'Yellow', fill: '#e8aa24', dark: '#9c6c07', light: '#f6cb5a', trim: '#fff3cf' },
    orange: { name: 'Orange', fill: '#e66c24', dark: '#943c09', light: '#f79554', trim: '#ffe4d1' },
    purple: { name: 'Purple', fill: '#7c4dbd', dark: '#4b287c', light: '#a378de', trim: '#efe4ff' }
  };

  const CONTAINER_SIZES = {
    small:  { label: 'S', width: 58,  height: 34 },
    medium: { label: 'M', width: 84,  height: 38 },
    large:  { label: 'L', width: 112, height: 42 }
  };

  const WEIGHT_CLASSES = {
    light:  { label: 'Light',  tons: 10, matterMass: 2.2, badge: '10t' },
    medium: { label: 'Medium', tons: 25, matterMass: 5.0, badge: '25t' },
    heavy:  { label: 'Heavy',  tons: 45, matterMass: 9.2, badge: '45t' }
  };

  const DIFFICULTIES = {
    easy: {
      id: 'easy',
      label: 'Easy',
      description: 'Calmer waves, lighter cargo impact, generous time, wider balance tolerance.',
      waveFactor: 0.6,
      weightFactor: 0.78,
      timeFactor: 1.35,
      capsizeDeg: 32,
      scoreMultiplier: 0.85
    },
    medium: {
      id: 'medium',
      label: 'Medium',
      description: 'Balanced ocean conditions, authentic container weights, standard timing.',
      waveFactor: 1.0,
      weightFactor: 1.0,
      timeFactor: 1.0,
      capsizeDeg: 26,
      scoreMultiplier: 1.0
    },
    hard: {
      id: 'hard',
      label: 'Hard',
      description: 'Fiercer swells, heavier cargo torque, tighter clocks, strict stability.',
      waveFactor: 1.45,
      weightFactor: 1.25,
      timeFactor: 0.8,
      capsizeDeg: 21,
      scoreMultiplier: 1.35
    }
  };

  function c(color, size, weight, lockedOffset) {
    return { color, size, weight, lockedOffset: lockedOffset ?? null };
  }

  const LEVELS = [
    {
      id: 1,
      name: 'Calm Harbor Loading',
      subtitle: 'Basic Cargo Loading',
      objectiveText: 'Load all 5 containers onto the deck and keep the ship balanced.',
      wave: 'calm',
      deckSpan: 1.0,
      timeLimit: null,
      maxLost: 2,
      minStability: 40,
      requireSymmetry: false,
      tutorialHint: 'Drag a container from the Cargo Dock onto the ship deck. Keep left and right sides even!',
      preloaded: [],
      manifest: [
        c('blue', 'medium', 'light'),
        c('red', 'medium', 'light'),
        c('green', 'small', 'light'),
        c('yellow', 'medium', 'medium'),
        c('orange', 'small', 'light')
      ]
    },
    {
      id: 2,
      name: 'Skyward Stacking',
      subtitle: 'Container Stacking',
      objectiveText: 'Load and stack 7 containers cleanly without losing cargo.',
      wave: 'calm',
      deckSpan: 0.86,
      timeLimit: null,
      maxLost: 1,
      minStability: 42,
      requireSymmetry: false,
      tutorialHint: 'Stack smaller containers neatly on top of larger ones to save deck space.',
      preloaded: [],
      manifest: [
        c('blue', 'large', 'medium'),
        c('orange', 'large', 'medium'),
        c('green', 'medium', 'light'),
        c('yellow', 'medium', 'light'),
        c('red', 'small', 'light'),
        c('purple', 'small', 'light'),
        c('blue', 'medium', 'medium')
      ]
    },
    {
      id: 3,
      name: 'Heavy Metal Balance',
      subtitle: 'Weight Balancing',
      objectiveText: 'Balance 8 containers of light, medium, and heavy weights.',
      wave: 'calm',
      deckSpan: 1.0,
      timeLimit: 120,
      maxLost: 1,
      minStability: 45,
      requireSymmetry: false,
      tutorialHint: 'Watch the weight badge (10t / 25t / 45t)! Heavy containers tilt the ship strongly near the edges.',
      preloaded: [],
      manifest: [
        c('red', 'large', 'heavy'),
        c('blue', 'large', 'heavy'),
        c('yellow', 'medium', 'medium'),
        c('green', 'medium', 'medium'),
        c('orange', 'small', 'light'),
        c('purple', 'small', 'light'),
        c('red', 'medium', 'medium'),
        c('green', 'small', 'light')
      ]
    },
    {
      id: 4,
      name: 'Narrow Berth Quay',
      subtitle: 'Limited Deck Space',
      objectiveText: 'Load 7 containers inside the narrow deck zone without dropping any!',
      wave: 'calm',
      deckSpan: 0.64,
      timeLimit: 115,
      maxLost: 0,
      minStability: 45,
      requireSymmetry: false,
      tutorialHint: 'Deck space is tight! Stack carefully in 2–3 tiers and drop zero containers.',
      preloaded: [],
      manifest: [
        c('purple', 'large', 'medium'),
        c('blue', 'large', 'medium'),
        c('orange', 'medium', 'medium'),
        c('green', 'medium', 'light'),
        c('yellow', 'small', 'light'),
        c('red', 'small', 'light'),
        c('purple', 'small', 'heavy')
      ]
    },
    {
      id: 5,
      name: 'Express Departure',
      subtitle: 'Time-Based Loading',
      objectiveText: 'Load 8 containers symmetrically before the departure clock runs out!',
      wave: 'moderate',
      deckSpan: 0.92,
      timeLimit: 85,
      maxLost: 1,
      minStability: 50,
      requireSymmetry: true,
      tutorialHint: 'Beat the timer and keep left & right cargo weights symmetrical (within 25t)!',
      preloaded: [],
      manifest: [
        c('red', 'medium', 'medium'),
        c('blue', 'medium', 'medium'),
        c('yellow', 'large', 'heavy'),
        c('green', 'large', 'heavy'),
        c('orange', 'small', 'light'),
        c('purple', 'small', 'light'),
        c('red', 'small', 'medium'),
        c('blue', 'small', 'medium')
      ]
    },
    {
      id: 6,
      name: 'Titan Freight',
      subtitle: 'Heavy Containers',
      objectiveText: 'Load 6 heavy-class cargo units without ever dropping below 48% stability.',
      wave: 'moderate',
      deckSpan: 0.9,
      timeLimit: 110,
      maxLost: 0,
      minStability: 48,
      requireSymmetry: false,
      tutorialHint: 'Alternate placing heavy 45t containers left and right near the center so stability stays high!',
      preloaded: [],
      manifest: [
        c('red', 'large', 'heavy'),
        c('orange', 'large', 'heavy'),
        c('blue', 'medium', 'heavy'),
        c('purple', 'medium', 'heavy'),
        c('green', 'medium', 'medium'),
        c('yellow', 'medium', 'medium')
      ]
    },
    {
      id: 7,
      name: 'Rolling Swells',
      subtitle: 'Moderate Ocean Waves',
      objectiveText: 'Load 8 containers while riding medium ocean waves.',
      wave: 'moderate',
      deckSpan: 0.94,
      timeLimit: 115,
      maxLost: 1,
      minStability: 40,
      requireSymmetry: false,
      tutorialHint: 'The ship rocks with the swells! Keep your stack low and balanced near the center.',
      preloaded: [],
      manifest: [
        c('blue', 'large', 'medium'),
        c('green', 'large', 'heavy'),
        c('yellow', 'medium', 'medium'),
        c('orange', 'medium', 'heavy'),
        c('red', 'small', 'light'),
        c('purple', 'small', 'medium'),
        c('blue', 'small', 'light'),
        c('green', 'medium', 'medium')
      ]
    },
    {
      id: 8,
      name: 'Shifted Cargo Crisis',
      subtitle: 'Unbalanced Cargo Challenge',
      objectiveText: 'Counterbalance the locked cargo on deck and load 6 more containers symmetrically!',
      wave: 'moderate',
      deckSpan: 1.0,
      timeLimit: 110,
      maxLost: 0,
      minStability: 42,
      requireSymmetry: true,
      tutorialHint: 'Locked cargo is tilting the ship right! Place heavy cargo on the left first to level the deck.',
      preloaded: [
        c('red', 'large', 'heavy', 105),
        c('orange', 'medium', 'medium', 125)
      ],
      manifest: [
        c('blue', 'large', 'heavy'),
        c('green', 'medium', 'heavy'),
        c('yellow', 'medium', 'medium'),
        c('purple', 'medium', 'light'),
        c('blue', 'small', 'medium'),
        c('green', 'small', 'light')
      ]
    },
    {
      id: 9,
      name: 'Tempest Crossing',
      subtitle: 'Storm Conditions',
      objectiveText: 'Load 8 containers in stormy seas without losing a single container!',
      wave: 'storm',
      deckSpan: 0.88,
      timeLimit: 115,
      maxLost: 0,
      minStability: 35,
      requireSymmetry: false,
      tutorialHint: 'Storm waves push hard! Place heavy bases first and brace the ship evenly.',
      preloaded: [],
      manifest: [
        c('purple', 'large', 'heavy'),
        c('red', 'large', 'heavy'),
        c('blue', 'medium', 'medium'),
        c('green', 'medium', 'medium'),
        c('orange', 'medium', 'heavy'),
        c('yellow', 'small', 'light'),
        c('purple', 'small', 'medium'),
        c('blue', 'small', 'light')
      ]
    },
    {
      id: 10,
      name: 'Master of the Ocean',
      subtitle: 'Ultimate Balancing Challenge',
      objectiveText: 'Load all 10 mixed containers symmetrically in a fierce storm with tight deck space!',
      wave: 'storm',
      deckSpan: 0.78,
      timeLimit: 130,
      maxLost: 0,
      minStability: 42,
      requireSymmetry: true,
      tutorialHint: 'Final test! Balance locked cargo, tight deck space, storm swells, and symmetry.',
      preloaded: [
        c('yellow', 'medium', 'heavy', -90)
      ],
      manifest: [
        c('red', 'large', 'heavy'),
        c('blue', 'large', 'heavy'),
        c('green', 'medium', 'heavy'),
        c('orange', 'medium', 'medium'),
        c('purple', 'medium', 'medium'),
        c('yellow', 'small', 'medium'),
        c('red', 'small', 'light'),
        c('blue', 'small', 'light'),
        c('green', 'medium', 'medium'),
        c('orange', 'small', 'light')
      ]
    }
  ];

  global.CargoShipGame = global.CargoShipGame || {};
  global.CargoShipGame.LevelData = {
    CONTAINER_COLORS,
    CONTAINER_SIZES,
    WEIGHT_CLASSES,
    DIFFICULTIES,
    LEVELS
  };
})(window);
