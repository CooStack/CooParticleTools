let currentRandom = null;
let randomUsage = null;

export function previewRandom() {
  if (randomUsage) randomUsage.used = true;
  return currentRandom ? currentRandom() : Math.random();
}

export function trackPreviewRandom(action) {
  const previous = randomUsage;
  const usage = { used: false };
  randomUsage = usage;
  try {
    const value = action();
    return { value, usedRandom: usage.used };
  } finally {
    randomUsage = previous;
    if (previous && usage.used) previous.used = true;
  }
}

export const previewMath = Object.create(Math);
previewMath.random = previewRandom;

// 仅覆盖同步预览求值作用域，不修改全局 Math 或其他编辑器的随机状态。
export function withPreviewRandom(seed, action) {
  const previous = currentRandom;
  currentRandom = mulberry32(seed);
  try { return action(); } finally { currentRandom = previous; }
}

// 复用 PointsBuilder 原有的种子发生器。
export function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6D2B79F5) | 0;
    let result = Math.imul(value ^ value >>> 15, 1 | value);
    result = result + Math.imul(result ^ result >>> 7, 61 | result) ^ result;
    return ((result ^ result >>> 14) >>> 0) / 4294967296;
  };
}
