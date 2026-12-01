// 只有路径参数变化且位置接管状态不变时，可以直接重排现有粒子；其余编辑从起点重新生成。
export function canRefreshPathPreview(before, after) {
  if (!before || !after) return false;
  const strip = (text) => {
    const document = JSON.parse(text);
    document.emitters = document.emitters.map(({ path, ...card }) => ({
      ...card, pathState: { enabled: path?.enabled, selector: path?.selector || { type: 'All', signRef: '', commandMaskRefs: [] }, mutedCommandIds: path?.mutedCommandIds || [] }
    }));
    return JSON.stringify(document);
  };
  return strip(before) === strip(after);
}

export function isPreviewScaleEdit(before, after) {
  const strip = (text) => {
    const document = JSON.parse(text);
    for (const card of document.emitters) {
      const { scalePivot, baseScale, scaleMode, ...render } = card.render;
      card.render = render;
    }
    return JSON.stringify(document);
  };
  return before !== after && strip(before) === strip(after);
}
