export function iconUrl(name: string): string {
  const asset = name.startsWith('coo-') ? `coo/${name.slice(4)}` : `lucide/${name}`;
  return `${import.meta.env?.BASE_URL ?? '/'}editors/assets/shared/icons/${asset}.svg`;
}

// HTML templates in the standalone editors use the same mask assets as SharedIcon.
export function iconMarkup(name: string): string {
  const url = iconUrl(name).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '%27');
  return `<span class="coo-action-icon" aria-hidden="true" style="mask-image:url('${url}')"></span>`;
}
