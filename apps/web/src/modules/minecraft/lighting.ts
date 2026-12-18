import { AmbientLight, DirectionalLight, type Scene } from 'three';

export function addMinecraftPreviewLighting(scene: Scene) {
  // Lambert divides irradiance by π. Keep the unlit side readable while reserving contrast for the key light.
  const fill = new AmbientLight(0xffffff, 1.9);
  const key = new DirectionalLight(0xffffff, 1.25);
  key.position.set(5, 8, 6);
  scene.add(fill, key);
}
