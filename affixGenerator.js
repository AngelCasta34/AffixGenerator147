// 1) Tier-flooring (prevents low-tier affixes at high rarity)
// 2) Base-tag weighting (type-aware suffix selection)
// 3) Rarity feedback loop (pity meter) - UPDATED so Tier 0 is not inflated

function weightedPick(entries) {
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of entries) {
    r -= e.w;
    if (r <= 0) return e.value;
  }
  return entries[entries.length - 1].value;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function mergeStats(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v;
  return out;
}

function formatStats(stats) {
  const keys = Object.keys(stats);
  if (!keys.length) return "";
  const parts = keys
    .sort()
    .map(k => `${k}:${stats[k] >= 0 ? "+" : ""}${stats[k]}`);
  return ` [${parts.join(", ")}]`;
}
const bases = [
  { value: "Potion", w: 8, tags: ["drink"] },
  { value: "Bomb", w: 6, tags: ["aoe"] },
  { value: "Blade Oil", w: 7, tags: ["weapon", "vs"] },
  { value: "Decoction", w: 4, tags: ["drink", "strong"] },
  { value: "Salve", w: 6, tags: ["heal"] },
  { value: "Tonic", w: 6, tags: ["drink"] },
];

const cores = [
  { value: "Swallow", w: 5 },
  { value: "Cat", w: 5 },
  { value: "Thunder", w: 4 },
  { value: "White Frost", w: 3 },
  { value: "Wolfsbane", w: 4 },
  { value: "Griffin’s Breath", w: 3 },
  { value: "Drowner’s Mercy", w: 3 },
  { value: "Nightshade", w: 4 },
  { value: "Ashen Bloom", w: 3 },
  { value: "Crowsong", w: 2 },
];

const prefixes = {
  low: [
    { value: "Cloudy", w: 10, stats: { potency: -1, toxicity: +1 } },
    { value: "Cut", w: 9, stats: { potency: -1 } },
    { value: "Rushed", w: 9, stats: { stability: -1 } },
    { value: "Sour", w: 8, stats: { duration: -1 } },
  ],
  mid: [
    { value: "Distilled", w: 8, stats: { potency: +1 } },
    { value: "Steeped", w: 8, stats: { duration: +1 } },
    { value: "Purified", w: 7, stats: { toxicity: -1, stability: +1 } },
    { value: "Runed", w: 6, stats: { potency: +1, stability: +1 } },
  ],
  high: [
    { value: "Master-Distilled", w: 5, stats: { potency: +2, stability: +1 } },
    { value: "Moon-Blessed", w: 4, stats: { duration: +2, toxicity: -1 } },
    { value: "Void-Touched", w: 3, stats: { potency: +3, toxicity: +1 } },
    { value: "Elder", w: 2, stats: { potency: +2, duration: +1, stability: +1 } },
  ],
};

const suffixes = {
  low: [
    { value: "of Bitter Aftertaste", w: 10, tags: ["drink"], stats: { toxicity: +1 } },
    { value: "of Shivering Hands", w: 9, tags: ["drink"], stats: { accuracy: -1 } },
    { value: "of Weak Seal", w: 9, tags: ["aoe", "weapon"], stats: { stability: -1 } },
    { value: "of Leaking Fumes", w: 8, tags: ["aoe"], stats: { stealth: -1, toxicity: +1 } },
  ],
  mid: [
    { value: "of Wraith-Bane", w: 8, tags: ["vs", "weapon"], stats: { vsSpecter: +2 } },
    { value: "of Beast-Sense", w: 8, tags: ["drink"], stats: { tracking: +2 } },
    { value: "of Witchlight", w: 7, tags: ["drink"], stats: { stealth: +1, tracking: +1 } },
    { value: "of Ironblood", w: 6, tags: ["heal", "drink"], stats: { resist: +2 } },
  ],
  high: [
    { value: "of Dragonfire", w: 4, tags: ["aoe"], stats: { aoe: +3, potency: +1 } },
    { value: "of Silvered Edge", w: 4, tags: ["weapon", "vs"], stats: { vsCursed: +3 } },
    { value: "of Nightveil", w: 4, tags: ["drink"], stats: { stealth: +3, duration: +1 } },
    { value: "of Kingslayer", w: 2, tags: ["weapon"], stats: { crit: +3, potency: +1 } },
  ],
};

const forbiddenPairs = new Set([
  "Moon-Blessed|of Leaking Fumes",
  "Purified|of Bitter Aftertaste",
  "Elder|of Weak Seal",
  "Void-Touched|of Ironblood",
]);

const encouragedPairs = new Set([
  "Moon-Blessed|of Nightveil",
  "Master-Distilled|of Silvered Edge",
  "Runed|of Wraith-Bane",
  "Steeped|of Beast-Sense",
]);

function blendCombo(prefix, suffix) {
  const p = prefix.value;
  const s = suffix.value;

  if (p === "Moon-Blessed" && s === "of Nightveil") {
    return { name: "Lunar Veil", stats: { stealth: +2, duration: +1 }, replaces: "both" };
  }

  if (p === "Master-Distilled" && s === "of Silvered Edge") {
    return { name: "Argent Distillate", stats: { vsCursed: +2, potency: +1 }, replaces: "both" };
  }

  if (p === "Runed" && s === "of Wraith-Bane") {
    return { name: "Sigil-Bound", stats: { vsSpecter: +2, stability: +1 }, replaces: "both" };
  }

  return null;
}

let pity = 0; // 0..25-ish

function pityForTier(rarityTier) {
  if (rarityTier <= 0) return 0;                 // no pity for Tier 0
  if (rarityTier === 1) return Math.floor(pity * 0.5); // reduced pity for Tier 1
  return pity;                                   // full pity for Tier 2 and Tier 3
}

function baseBandWeights(rarityTier) {
  const t = clamp(rarityTier, 0, 3);
  const bands = [
    { low: 80, mid: 18, high: 2 },   // 0
    { low: 55, mid: 35, high: 10 },  // 1
    { low: 25, mid: 50, high: 25 },  // 2
    { low: 8,  mid: 32, high: 60 },  // 3
  ];
  return { ...bands[t] };
}

function pickAffix(groups, rarityTier) {
  const bw = baseBandWeights(rarityTier);

  // Apply pity
  const p = pityForTier(rarityTier);
  bw.high += p;
  bw.low = Math.max(0, bw.low - p);

  // Tier-flooring
  let choices = [
    { value: "low", w: bw.low },
    { value: "mid", w: bw.mid },
    { value: "high", w: bw.high },
  ];

  if (rarityTier >= 3) {
    choices = choices.filter(c => c.value !== "low");
  } else if (rarityTier >= 2) {
    choices = choices.map(c => (c.value === "low" ? { ...c, w: Math.round(c.w * 0.25) } : c));
  }

  choices = choices.filter(c => c.w > 0);

  const band = weightedPick(choices);
  return weightedPick(groups[band].map(x => ({ value: x, w: x.w })));
}

function pickSuffixWithBaseBias(rarityTier, baseTags) {
  const bw = baseBandWeights(rarityTier);

  const p = pityForTier(rarityTier);
  bw.high += p;
  bw.low = Math.max(0, bw.low - p);

  let choices = [
    { value: "low", w: bw.low },
    { value: "mid", w: bw.mid },
    { value: "high", w: bw.high },
  ];

  if (rarityTier >= 3) {
    choices = choices.filter(c => c.value !== "low");
  } else if (rarityTier >= 2) {
    choices = choices.map(c => (c.value === "low" ? { ...c, w: Math.round(c.w * 0.25) } : c));
  }

  choices = choices.filter(c => c.w > 0);
  const band = weightedPick(choices);

  const entries = suffixes[band].map(suf => {
    const overlap = suf.tags?.some(t => baseTags.includes(t));
    const boost = overlap ? 1.7 : 1.0;
    return { value: suf, w: suf.w * boost };
  });

  return weightedPick(entries);
}

function isHighAffix(affix, groupObj) {
  return groupObj.high.some(x => x.value === affix.value);
}

function generateFormula({ rarityTier = 1, maxRetries = 25 } = {}) {
  const baseObj = weightedPick(bases.map(b => ({ value: b, w: b.w })));
  const base = baseObj.value;
  const baseTags = baseObj.tags ?? [];

  const core = weightedPick(cores);

  let prefix, suffix;

  for (let i = 0; i < maxRetries; i++) {
    prefix = pickAffix(prefixes, rarityTier);
    suffix = pickSuffixWithBaseBias(rarityTier, baseTags);

    const key = `${prefix.value}|${suffix.value}`;
    if (forbiddenPairs.has(key)) continue;
    if (encouragedPairs.has(key)) break;
    break;
  }

  const blend = blendCombo(prefix, suffix);

  let name;
  let stats = {};

  if (blend && blend.replaces === "both") {
    name = `${blend.name} ${core} ${base}`;
    stats = mergeStats(stats, blend.stats);
  } else {
    name = `${prefix.value} ${core} ${base} ${suffix.value}`;
    stats = mergeStats(prefix.stats, suffix.stats);
  }

  if (rarityTier >= 2) stats = mergeStats(stats, { mastery: +rarityTier });
  const rolledHigh = isHighAffix(prefix, prefixes) || isHighAffix(suffix, suffixes);

  if (rarityTier <= 0) {
    pity = 0; // Tier 0 should not accumulate pity
  } else {
    if (rolledHigh) pity = 0;
    else pity = Math.min(pity + 3, 25);
  }

  return { name, stats };
}

function demo() {

  // Print samples for ALL tiers
  for (const tier of [0, 1, 2, 3]) {
    console.log(`\n=== Tier ${tier} samples ===`);
    pity = 0; // reset pity before each tier for clean comparison

    for (let i = 0; i < 10; i++) {
      const f = generateFormula({ rarityTier: tier });
      console.log("-", f.name + formatStats(f.stats));
    }
  }

  // Evidence section
  console.log("\n=== Evidence: high-affix rate by tier (200 rolls each) ===");

  for (const tier of [0, 1, 2, 3]) {
    pity = 0;
    let highHits = 0;

    for (let i = 0; i < 200; i++) {
      const f = generateFormula({ rarityTier: tier });

      const hasHighPrefix =
        f.name.includes("Master-Distilled") ||
        f.name.includes("Moon-Blessed") ||
        f.name.includes("Void-Touched") ||
        f.name.includes("Elder");

      const hasHighSuffix =
        f.name.includes("of Dragonfire") ||
        f.name.includes("of Silvered Edge") ||
        f.name.includes("of Nightveil") ||
        f.name.includes("of Kingslayer");

      const hasBlend =
        f.name.includes("Lunar Veil") ||
        f.name.includes("Argent Distillate") ||
        f.name.includes("Sigil-Bound");

      if (hasHighPrefix || hasHighSuffix || hasBlend) highHits++;
    }

    console.log(
      `Tier ${tier}: ${highHits}/200 (${Math.round((highHits / 200) * 100)}%) had a high-tier affix or blend`
    );
  }
}


demo();
