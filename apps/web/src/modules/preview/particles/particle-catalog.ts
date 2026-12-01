export interface ParticleDefinition {
  name: string;
  displayName?: string;
  textures?: string[];
}

const pending = new Map<string, Promise<ParticleDefinition[]>>();

export function loadParticleCatalog(base: string): Promise<ParticleDefinition[]> {
  const existing = pending.get(base);
  if (existing) return existing;
  const root = `${base}assets/particles/data/`;
  const request = (async () => {
    const index = await fetch(`${root}index.json`);
    if (!index.ok) throw new Error(`Particle catalog: ${index.status}`);
    const files: string[] = await index.json();
    if (!Array.isArray(files)) return [];
    const results = await Promise.allSettled(files.map(async (file) => {
      const response = await fetch(root + file);
      if (!response.ok) return null;
      const definition: ParticleDefinition = await response.json();
      return definition?.name ? definition : null;
    }));
    return results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  })().catch(error => {
    pending.delete(base);
    throw error;
  });
  pending.set(base, request);
  return request;
}
