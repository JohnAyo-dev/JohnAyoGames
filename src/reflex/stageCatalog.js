export const REFLEX_STAGES = Object.freeze([
  { stage: 1, name: "Quick Trigger", difficulty: "Easy", path: "/reflex" },
  { stage: 2, name: "Colour Rush", difficulty: "Easy", path: "/reflex/stage/2" },
  { stage: 3, name: "Rapid Fire", difficulty: "Medium", path: "/reflex/stage/3" },
  { stage: 4, name: "Target Hunt", difficulty: "Medium", path: "/reflex/stage/4" },
  { stage: 5, name: "Flash Memory", difficulty: "Hard", path: "/reflex/stage/5" },
  { stage: 6, name: "Dodge", difficulty: "Expert", path: "/reflex/stage/6" }
]);

export const STAGE_CONFIG = Object.freeze({
  2: { rounds: 24, name: "Colour Rush", choices: n => n <= 8 ? 3 : n <= 16 ? 4 : 6 },
  3: { rounds: 30, name: "Rapid Fire", targets: 15, decoys: 15, groups: 3 },
  4: { rounds: 18, name: "Target Hunt", grid: n => n <= 6 ? 3 : n <= 12 ? 4 : 5 },
  5: { rounds: 10, name: "Flash Memory", lengths: [3, 4, 4, 5, 5, 6, 6, 7, 7, 8], symbols: ["circle", "triangle", "square", "star"], symbolMs: 800, blankMs: 300 },
  6: { rounds: 18, name: "Dodge", beats: n => n <= 6 ? 2 : n <= 12 ? 3 : 4, lanes: 4 }
});

export const stageLabel = stage => REFLEX_STAGES.find(item => item.stage === Number(stage))?.name || "REFLEX";
