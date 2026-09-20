import { commandMuted, forceMatchesEmitter, gpuSign } from './path.js';

export function hasPathScope(project) {
  return project.emitters.some((c) => c.enabled !== false && (c.path?.enabled || c.path?.mutedCommandIds?.length));
}

export function pathCommandArgs(path, index, vectorType = 'Vec3', expressions = {}) {
  const number = (key) => expressions.number?.(`path.${key}`, path[key]) ?? double(path[key]);
  const args = [`path = particlePath${index}()`, `playMode = CParticlePathPlayMode.${path.playMode}`,
    `progressMode = CParticlePathProgressMode.${path.progressMode}`, `endMode = CParticlePathEndMode.${path.endMode}`,
    `playPeriodTicks = ${number('playPeriodTicks')}`, `offsetRadius = ${number('offsetRadius')}`,
    `phaseRadians = ${number('phaseRadians')}`, `angularVelocityRadiansPerTick = ${number('angularVelocityRadiansPerTick')}`,
    `offsetMode = CParticlePathOffsetMode.${path.offsetMode}`, `faceMotion = ${path.faceMotion}`,
    `forwardAxis = CParticlePathForwardAxis.${path.forwardAxis}`];
  if (path.forwardAxis === 'CUSTOM') {
    const v = path.customForwardAxis;
    args.push(`customForwardAxis = ${vectorType}(${double(v.x)}, ${double(v.y)}, ${double(v.z)})`);
  }
  if (path.binding) {
    const r = path.binding.rotation, s = path.binding.scale;
    args.push(`binding = Matrix4f().rotationXYZ(${[r.x, r.y, r.z].map((n) => `${double(n * Math.PI / 180)}F`).join(', ')}).scale(${[s.x, s.y, s.z].map((n) => `${double(n)}F`).join(', ')})`);
  }
  return args.join(', ');
}

function double(n) {
  return Number.isInteger(n) ? `${n}.0` : String(n);
}

export function emitPathDeclarations(project, vectorType, expressionsFor = () => ({})) {
  if (!hasPathScope(project)) return '';
  const lines = ['private val particleOwners = WeakHashMap<ControlableParticleData, Int>()'];
  const cards = project.emitters.filter((c) => c.enabled !== false);
  const parameterNames = new Set([...(project.parameters?.variables || []), ...(project.parameters?.constants || [])].map(item => item.name));
  cards.forEach((card, index) => {
    if (!card.path.enabled) return;
    const n = index + 1;
    const local = (base) => {
      let name = base;
      for (let i = 2; parameterNames.has(name); i++) name = `${base}${n}_${i}`;
      return name;
    };
    const currentName = local('current'), pointsName = local('points');
    const vector = (p) => `${vectorType}(${double(p.x)}, ${double(p.y)}, ${double(p.z)})`;
    const expressions = expressionsFor(card);
    const usesProgress = Object.entries(card.bindings || {}).some(([key, value]) => key.startsWith('path.points.') && /\bprogress\b/.test(value));
    const dynamicPoints = Object.keys(card.bindings || {}).some((key) => key.startsWith('path.points.'));
    const pointsExpression = card.path.points.map((p, i) => `        CParticlePathPoint(${['position', 'inHandle', 'outHandle']
      .map((part) => expressions.vector?.(`path.points.${i}.${part}`, p[part], `particlePathGeometry${n}.points[${i}].${part}`) ?? vector(p[part])).join(', ')})`).join(',\n');
    const updatePoints = dynamicPoints ? `
    val ${pointsName} = listOf(
${pointsExpression}
    )
    if (${currentName} != null && !${currentName}.released && particlePathBuilt${n} === particlePathGeometry${n}) {
        if (${currentName}.definition.points != ${pointsName}) ${currentName}.definition.setPoints(${pointsName})
        return ${currentName}
    }` : `
    if (${currentName} != null && !${currentName}.released && particlePathBuilt${n} === particlePathGeometry${n}) return ${currentName}`;
    lines.push(`
@CodecField
var particlePathGeometry${n} = CParticlePathGeometry(
    points = listOf(
${card.path.points.map((p) => `        CParticlePathPoint(${vector(p.position)}, ${vector(p.inHandle)}, ${vector(p.outHandle)})`).join(',\n')}
    ),
    segmentType = CParticlePathSegmentType.${card.path.segmentType},
    closed = ${card.path.closed === true}
)
private var particlePathSlot${n}: CParticlePathSlot? = null
private var particlePathBuilt${n}: CParticlePathGeometry? = null

private fun particlePath${n}(): CParticlePathSlot {
${usesProgress ? `    val progress = (tick.toDouble() / ${double(Math.max(1, Number(project.rootLifecycle?.maxTick) || 1))}).coerceIn(0.0, 1.0)\n` : ''}    val ${currentName} = particlePathSlot${n}${updatePoints}
    if (${currentName} != null && !${currentName}.released) CParticlePathLibrary.release(${currentName})
    return CParticlePathLibrary.create(particlePathGeometry${n}).also {
        particlePathSlot${n} = it
        particlePathBuilt${n} = particlePathGeometry${n}
${dynamicPoints ? `        it.definition.setPoints(${pointsName})\n` : ''}    }
}`);
  });
  lines.push('override fun stop() {', '    super.stop()', '    particleOwners.clear()');
  cards.forEach((card, index) => {
    if (!card.path.enabled) return;
    const n = index + 1;
    lines.push(`    particlePathSlot${n}?.let { if (!it.released) CParticlePathLibrary.release(it) }`,
      `    particlePathSlot${n} = null`, `    particlePathBuilt${n} = null`);
  });
  lines.push('}');
  return lines.join('\n');
}

export function cpuCommandScope(project, command) {
  const excluded = project.emitters.filter((c) => c.enabled !== false)
    .flatMap((card, i) => !card.useGPU && commandMuted(card, command.id) ? [i + 1] : []);
  return excluded.map((i) => `particleOwners[data] != ${i}`).join(' && ');
}

export function scopedGpuForceLines(project, command, force) {
  const scoped = project.emitters.some((c) => c.enabled !== false && c.useGPU && (c.path?.enabled || c.path?.mutedCommandIds?.length));
  if (!scoped) return null;
  return project.emitters.filter((c) => c.enabled !== false && c.useGPU
    && !commandMuted(c, command.id) && forceMatchesEmitter(project, command, c))
    .map((c) => `    sink.submit(${force}, CParticleSelector.SignEquals(${gpuSign(project, c)}))`);
}
