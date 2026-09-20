const escapeAttribute = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

// Inputs retain the caller's delegated event attributes; shared numeric enhancement
// owns editing and rail scrubbing. Do not emit its "already enhanced" marker.
export function renderVectorInput({ value = {}, label = 'Vec3', step = 0.01, attributes = {}, axisAttributes = () => ({}) } = {}) {
    const attrs = values => Object.entries(values).map(([key, entry]) => {
        if (!/^(?:data-[a-z0-9-]+|aria-[a-z0-9-]+|id|name)$/.test(key)) throw new Error(`Unsupported vector attribute: ${key}`);
        return `${key}="${escapeAttribute(entry)}"`;
    }).join(' ');
    return `<div class="cp-vector-input" role="group" aria-label="${escapeAttribute(label)}">
        <div class="cp-vector-input__axes">${['x', 'y', 'z'].map(axis => `
            <label class="cp-vector-input__axis">
                <span>${axis.toUpperCase()}</span>
                <input class="input" type="number" step="${escapeAttribute(step)}"
                    aria-label="${escapeAttribute(`${label} ${axis.toUpperCase()}`)}"
                    ${attrs({ ...attributes, ...axisAttributes(axis) })}
                    value="${escapeAttribute(value[axis] ?? 0)}"/>
            </label>`).join('')}
        </div>
    </div>`;
}
