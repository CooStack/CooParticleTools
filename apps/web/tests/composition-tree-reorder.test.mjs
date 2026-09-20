import test from 'node:test';
import assert from 'node:assert/strict';
import { reorderTreeSiblings } from '../public/legacy/assets/composition_builder/js/tree-reorder.js';
import { renderVectorInput } from '../public/legacy/assets/shared/js/vector-input.js';

function fixture() {
  const cards = [
    { id: 'a', viewPath: [0, 0], shapeChildren: [
      { id: 'n1', children: [{ id: 'leaf' }] }, { id: 'n2', children: [] }
    ] },
    { id: 'b', shapeChildren: [] }
  ];
  return {
    state: { cards }, treeCollapsed: new Set(), histories: 0, updates: 0,
    getCardById(id) { return cards.find(card => card.id === id); },
    getShapeNodeByPath(card, path) {
      let node = { children: card.shapeChildren };
      for (const index of path) node = node.children[index];
      return node;
    },
    pushHistory() { this.histories++; },
    afterStructureMutate() { this.updates++; }
  };
}
test('root and nested sibling reorder preserves selected descendant identity', () => {
  const app = fixture();
  assert.equal(reorderTreeSiblings(app, { cardId: 'a', path: [0] }, { cardId: 'a', path: [1] }, true), true);
  assert.deepEqual(app.state.cards[0].shapeChildren.map(node => node.id), ['n2', 'n1']);
  assert.deepEqual(app.state.cards[0].viewPath, [1, 0]);
  assert.equal(reorderTreeSiblings(app, { cardId: 'a', path: [] }, { cardId: 'b', path: [] }, true), true);
  assert.deepEqual(app.state.cards.map(card => card.id), ['b', 'a']);
  assert.equal(app.histories, 2);
});
test('no-op, cross-parent and invalid drops do not record history', () => {
  const app = fixture();
  for (const [source, target] of [
    [{ cardId: 'a', path: [0] }, { cardId: 'a', path: [0] }],
    [{ cardId: 'a', path: [0] }, { cardId: 'b', path: [0] }],
    [{ cardId: 'a', path: [0, 0] }, { cardId: 'a', path: [1, 0] }],
    [{ cardId: 'a', path: [99] }, { cardId: 'a', path: [0] }]
  ]) assert.equal(reorderTreeSiblings(app, source, target), false);
  assert.equal(app.histories, 0);
});
test('shared vector renderer preserves event attributes without faking numeric initialization', () => {
  const html = renderVectorInput({ value: { x: 1, y: 2, z: 3 }, label: 'Position',
    attributes: { 'data-card-id': '"<card>' },
    axisAttributes: axis => ({ 'data-field': axis })
  });
  assert.equal((html.match(/type="number"/g) || []).length, 3);
  assert.ok(html.includes('data-card-id="&quot;&lt;card&gt;"'));
  assert.ok(html.includes('data-field="x"'));
  assert.ok(!html.includes('data-cp-number="on"'));
});
