import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { createRenderer, h, nextTick, ref } from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';

const componentUrl = new URL('../src/components/NumericInput.vue', import.meta.url);
const { descriptor } = parse(readFileSync(componentUrl, 'utf8'), { filename: componentUrl.pathname });
const { content } = compileScript(descriptor, { id: 'numeric-input-test', inlineTemplate: true });
const moduleSource = stripTypeScriptTypes(content).replace(/ from (['"])([^'"]+)\1/g, (_, quote, specifier) => {
  const url = specifier.startsWith('.') ? new URL(specifier, componentUrl).href : import.meta.resolve(specifier);
  return ` from ${quote}${url}${quote}`;
});
const { default: NumericInput } = await import(`data:text/javascript,${encodeURIComponent(moduleSource)}`);

function fixture(t, initial = 10, props = {}) {
  const view = new EventTarget();
  class ElementStub extends EventTarget {
    ownerDocument = { defaultView: view };
    children = [];
    value = '';
    captured = null;
    setPointerCapture(id) { this.captured = id; }
    hasPointerCapture(id) { return this.captured === id; }
    releasePointerCapture() { this.captured = null; }
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: ElementStub });
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'HTMLElement', descriptor) : delete globalThis.HTMLElement);

  const model = ref(initial);
  const previews = [], commits = [];
  const app = createRenderer({
    createElement: () => new ElementStub(),
    insert(node, parent) { node.parent = parent; parent.children.push(node); },
    insertStaticContent(_html, parent) {
      const node = new ElementStub();
      parent.children.push(node);
      return [node, node];
    },
    remove() {}, setElementText() {},
    parentNode: node => node.parent,
    nextSibling: () => null,
    patchProp(node, key, previous, value) {
      if (key === 'value') node.value = value;
      if (!key.startsWith('on')) return;
      const type = key.slice(2).toLowerCase();
      if (previous) node.removeEventListener(type, previous);
      if (value) node.addEventListener(type, value);
    }
  }).createApp(() => h(NumericInput, {
    step: 1,
    ...props,
    modelValue: model.value,
    'onUpdate:modelValue': value => { previews.push(value); model.value = value; },
    onCommit: value => commits.push(value)
  }));
  const root = new ElementStub();
  app.mount(root);
  let mounted = true;
  const unmount = () => {
    if (mounted) app.unmount();
    mounted = false;
  };
  t.after(unmount);
  const [field, rail] = root.children[0].children;
  const send = (target, type, fields = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { button: 0, pointerId: 1, clientY: 100, ...fields });
    target.dispatchEvent(event);
  };
  return { model, previews, commits, rail, view, field, send, unmount };
}

for (const reason of ['pointercancel', 'lostpointercapture', 'Escape', 'blur', 'unmount']) {
  test(`NumericInput ${reason} restores preview and releases capture without committing`, async t => {
    const { model, previews, commits, rail, view, field, send, unmount } = fixture(t, '10.0');
    send(rail, 'pointerdown');
    send(view, 'pointermove', { clientY: 94 });
    await nextTick();
    assert.equal(field.value, '16');
    assert.equal(model.value, 16);
    assert.deepEqual(commits, []);

    if (reason === 'Escape') send(view, 'keydown', { key: reason });
    else if (reason === 'lostpointercapture') send(rail, reason);
    else if (reason === 'unmount') unmount();
    else send(view, reason);
    await nextTick();

    assert.equal(model.value, '10.0');
    if (reason !== 'unmount') {
      assert.equal(field.value, '10.0');
      send(field, 'blur');
    }
    assert.equal(rail.captured, null);
    send(view, 'pointermove', { clientY: 90 });
    send(view, 'pointerup');
    assert.deepEqual(previews, [16, '10.0']);
    assert.deepEqual(commits, []);
  });
}

test('NumericInput commits a changed drag once after v-model reflects the preview', async t => {
  const { model, previews, commits, rail, view, field, send } = fixture(t);
  send(rail, 'pointerdown');
  send(view, 'pointermove', { clientY: 94 });
  await nextTick();
  assert.equal(field.value, '16');
  assert.deepEqual(commits, []);

  send(view, 'pointercancel', { pointerId: 2 });
  send(view, 'pointerup', { pointerId: 2 });
  send(rail, 'pointerup');
  send(view, 'pointerup');
  send(rail, 'lostpointercapture');
  send(field, 'blur');
  assert.equal(model.value, 16);
  assert.deepEqual(previews, [16, 16]);
  assert.deepEqual(commits, [16]);
});

test('NumericInput leaves clicks and drags returned to the starting value uncommitted', async t => {
  const { previews, commits, rail, view, field, send } = fixture(t, '10.0');
  send(rail, 'pointerdown');
  send(view, 'pointermove', { clientY: 99 });
  send(view, 'pointerup');
  assert.deepEqual(previews, []);

  send(rail, 'pointerdown');
  send(view, 'pointermove', { clientY: 94 });
  await nextTick();
  send(view, 'pointermove');
  send(view, 'pointerup');
  await nextTick();
  assert.equal(field.value, '10.0');
  send(field, 'blur');
  assert.deepEqual(previews, [16, '10.0']);
  assert.deepEqual(commits, []);
});
