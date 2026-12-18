function firstReachableParentTick(card, delay) {
  const start = Math.max(0, Math.trunc(Number(card.emission.startTick) || 0));
  const end = Math.trunc(Number(card.emission.endTick ?? -1));
  const tick = Math.ceil(start / delay) * delay;
  return end >= 0 && tick > end ? null : tick;
}

export function createEmitterLifecyclePlan(project, enabledEmitters) {
  if (project.rootLifecycle.mode === 'once') {
    return { delay: 1, maxTick: 1, singleEmissionTicks: enabledEmitters.map(() => null) };
  }
  const delay = Math.max(1, Math.trunc(Number(project.rootLifecycle.intervalTick) || 1));
  const singleEmissionTicks = enabledEmitters.map(card =>
    card.emission?.mode === 'once' ? firstReachableParentTick(card, delay) : null);
  if (project.sharedGpuSpace?.enabled || project.doTick?.actions?.length || project.rootLifecycle.mode !== 'interval'
    || !enabledEmitters.length || enabledEmitters.some(card => card.emission?.mode !== 'once')) {
    return { delay, maxTick: null, singleEmissionTicks };
  }
  const reachable = singleEmissionTicks.filter(Number.isInteger);
  const maxTick = reachable.length ? Math.max(...reachable) + 1 : 1;
  return { delay, maxTick, singleEmissionTicks: singleEmissionTicks.map(t =>
    t === null ? false : maxTick === 1 && t === 0 ? null : t) };
}
