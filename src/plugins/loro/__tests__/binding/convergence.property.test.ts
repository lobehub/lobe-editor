import * as fc from 'fast-check';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  $parseSerializedNode,
  type ElementNode,
  type TextNode,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import { stable } from '../../binding/stable';
import { createPeer, type Peer, rootJSON, sync } from '../helpers';

type Op =
  | { kind: 'type'; block: number; at: number; char: string }
  | { kind: 'erase'; block: number; at: number }
  | { kind: 'paragraph'; at: number; text: string }
  | { kind: 'remove'; block: number }
  | { kind: 'move'; block: number; to: number }
  | { kind: 'bold'; block: number; at: number }
  | { kind: 'indent'; block: number; indent: number }
  | { kind: 'heading'; block: number };

const charArb = fc.constantFrom('a', 'b', ' ', 'é', '中', '😀');
const textArb = fc.array(charArb, { minLength: 1, maxLength: 6 }).map((chars) => chars.join(''));

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('type' as const), block: fc.nat(), at: fc.nat(), char: charArb }),
  fc.record({ kind: fc.constant('erase' as const), block: fc.nat(), at: fc.nat() }),
  fc.record({ kind: fc.constant('paragraph' as const), at: fc.nat(), text: textArb }),
  fc.record({ kind: fc.constant('remove' as const), block: fc.nat() }),
  fc.record({ kind: fc.constant('move' as const), block: fc.nat(), to: fc.nat() }),
  fc.record({ kind: fc.constant('bold' as const), block: fc.nat(), at: fc.nat() }),
  fc.record({ kind: fc.constant('indent' as const), block: fc.nat(), indent: fc.nat(3) }),
  fc.record({ kind: fc.constant('heading' as const), block: fc.nat() }),
);

const stepArb = fc.record({
  peer: fc.nat(2),
  op: opArb,
  syncPair: fc.option(fc.tuple(fc.nat(2), fc.nat(2)), { freq: 3 }),
});

function $firstText(block: ElementNode): TextNode | null {
  return block.getChildren().find($isTextNode) ?? null;
}

function apply(peer: Peer, op: Op): void {
  peer.editor.update(
    () => {
      const root = $getRoot();
      const blocks = root.getChildren().filter($isElementNode);
      const size = blocks.length;
      const block = size > 0 && 'block' in op ? blocks[op.block % size]! : null;
      switch (op.kind) {
        case 'type': {
          const text = block && $firstText(block);
          if (text) {
            const chars = Array.from(text.getTextContent());
            const offset = chars.slice(0, op.at % (chars.length + 1)).join('').length;
            text.spliceText(offset, 0, op.char);
          } else block?.append($createTextNode(op.char));
          break;
        }
        case 'erase': {
          const text = block && $firstText(block);
          const length = text?.getTextContentSize() ?? 0;
          if (text && length > 0) {
            const chars = Array.from(text.getTextContent());
            chars.splice(op.at % chars.length, 1);
            text.setTextContent(chars.join(''));
          }
          break;
        }
        case 'paragraph': {
          const paragraph = $createParagraphNode().append($createTextNode(op.text));
          const anchor = root.getChildAtIndex(op.at % (root.getChildrenSize() + 1));
          if (anchor) anchor.insertBefore(paragraph);
          else root.append(paragraph);
          break;
        }
        case 'remove': {
          if (block && size > 1) block.remove();
          break;
        }
        case 'move': {
          const target = blocks[op.to % Math.max(1, size)];
          if (block && target && !block.is(target)) target.insertAfter(block);
          break;
        }
        case 'bold': {
          const text = block && $firstText(block);
          const chars = text ? Array.from(text.getTextContent()) : [];
          if (text && chars.length > 1) {
            const cut = chars.slice(0, 1 + (op.at % (chars.length - 1))).join('').length;
            const parts = text.splitText(cut);
            parts.at(-1)!.toggleFormat('bold');
          }
          break;
        }
        case 'indent': {
          block?.setIndent(op.indent);
          break;
        }
        case 'heading': {
          if (!block) break;
          const next =
            block.getType() === 'heading'
              ? $createParagraphNode()
              : ($parseSerializedNode({
                  children: [],
                  direction: null,
                  format: '',
                  indent: 0,
                  tag: 'h2',
                  type: 'heading',
                  version: 1,
                } as never) as ElementNode);
          next.append(...block.getChildren());
          block.replace(next);
          break;
        }
      }
    },
    { discrete: true },
  );
}

function versions(peers: Peer[]): string {
  return JSON.stringify(peers.map((peer) => [...peer.doc.oplogVersion().toJSON()].sort()));
}

function settle(peers: Peer[]): void {
  for (let round = 0; round < 6; round++) {
    const before = versions(peers);
    for (let i = 0; i < peers.length; i++) {
      for (let j = i + 1; j < peers.length; j++) sync(peers[i]!, peers[j]!);
    }
    if (versions(peers) === before) return;
  }
}

function ownCounter(peer: Peer, peerId: number): number {
  return (
    peer.doc
      .oplogVersion()
      .toJSON()
      .get(String(peerId) as never) ?? 0
  );
}

function seeded(): Peer {
  const peer = createPeer(1);
  peer.editor.update(
    () => {
      $getRoot()
        .clear()
        .append(
          $createParagraphNode().append($createTextNode('alpha')),
          $createParagraphNode().append($createTextNode('beta')),
        );
    },
    { discrete: true },
  );
  return peer;
}

function blockTexts(peer: Peer): string[] {
  return peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );
}

describe('rich-collab-loro convergence properties', () => {
  it('peers converge after arbitrary concurrent edits and delivery orders', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 25 }), (steps) => {
        const a = seeded();
        const peers = [a, createPeer(2, a), createPeer(3, a)];
        for (const { peer, op, syncPair } of steps) {
          apply(peers[peer]!, op);
          if (syncPair && syncPair[0] !== syncPair[1]) {
            sync(peers[syncPair[0]]!, peers[syncPair[1]]!);
          }
        }
        settle(peers);
        expect(rootJSON(peers[1]!)).toEqual(rootJSON(peers[0]!));
        expect(rootJSON(peers[2]!)).toEqual(rootJSON(peers[0]!));
        expect(rootJSON(createPeer(9, peers[0]))).toEqual(rootJSON(peers[0]!));
      }),
      { numRuns: 40 },
    );
  }, 30_000);

  it('importing remote changes never mints ops for the receiving peer', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 20 }), (steps) => {
        const a = seeded();
        const peers = [a, createPeer(2, a), createPeer(3, a)];
        for (const { peer, op, syncPair } of steps) {
          apply(peers[peer]!, op);
          if (!syncPair || syncPair[0] === syncPair[1]) continue;
          const from = peers[syncPair[0]]!;
          const to = peers[syncPair[1]]!;
          const ownId = syncPair[1] + 1;
          const before = ownCounter(to, ownId);
          to.binding.import(from.doc.export({ mode: 'update', from: to.doc.oplogVersion() }));
          expect(ownCounter(to, ownId)).toBe(before);
        }
      }),
      { numRuns: 300 },
    );
  }, 30_000);

  it('two peers initialising empty documents concurrently keep both contents', () => {
    fc.assert(
      fc.property(
        fc.array(textArb, { minLength: 1, maxLength: 3 }),
        fc.array(textArb, { minLength: 1, maxLength: 3 }),
        (textsA, textsB) => {
          const a = createPeer(1);
          const b = createPeer(2);
          const fill = (peer: Peer, texts: string[], tag: string) =>
            peer.editor.update(
              () => {
                $getRoot()
                  .clear()
                  .append(
                    ...texts.map((text) =>
                      $createParagraphNode().append($createTextNode(`${tag}${text}`)),
                    ),
                  );
              },
              { discrete: true },
            );
          fill(a, textsA, 'A:');
          fill(b, textsB, 'B:');
          settle([a, b]);
          expect(rootJSON(b)).toEqual(rootJSON(a));
          const merged = blockTexts(a);
          for (const text of textsA) expect(merged).toContain(`A:${text}`);
          for (const text of textsB) expect(merged).toContain(`B:${text}`);
        },
      ),
      { numRuns: 30 },
    );
  }, 30_000);

  it('a remote block prop change updates the block in place', () => {
    fc.assert(
      fc.property(fc.nat(), fc.integer({ min: 1, max: 4 }), (pick, indent) => {
        const a = seeded();
        const b = createPeer(2, a);
        const keysBefore = b.editor.getEditorState().read(() =>
          $getRoot()
            .getChildren()
            .map((node) => node.getKey()),
        );
        apply(a, { kind: 'indent', block: pick, indent });
        sync(a, b);
        const keysAfter = b.editor.getEditorState().read(() =>
          $getRoot()
            .getChildren()
            .map((node) => node.getKey()),
        );
        expect(keysAfter).toEqual(keysBefore);
        expect(rootJSON(b)).toEqual(rootJSON(a));
      }),
      { numRuns: 20 },
    );
  }, 30_000);

  it('keeps concurrent typing inside a block another peer restructures', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<'heading' | 'quote'>('heading', 'quote'),
        fc.nat(),
        charArb,
        (shape, pick, char) => {
          const a = seeded();
          const b = createPeer(2, a);
          const index = pick % 2;
          a.editor.update(
            () => {
              const block = $getRoot().getChildAtIndex(index) as ElementNode;
              const wrapper = $parseSerializedNode({
                children: [],
                direction: null,
                format: '',
                indent: 0,
                ...(shape === 'heading' ? { tag: 'h2' } : {}),
                type: shape,
                version: 1,
              } as never) as ElementNode;
              wrapper.append(...block.getChildren());
              block.replace(wrapper);
            },
            { discrete: true },
          );
          b.editor.update(
            () => {
              const block = $getRoot().getChildAtIndex(index) as ElementNode;
              $firstText(block)!.spliceText(0, 0, `${char}!`);
            },
            { discrete: true },
          );
          settle([a, b]);
          expect(rootJSON(b)).toEqual(rootJSON(a));
          expect(blockTexts(a)[index]).toContain(`${char}!`);
          expect(JSON.stringify(rootJSON(a))).toContain(`"type":"${shape}"`);
        },
      ),
      { numRuns: 20 },
    );
  }, 30_000);

  it('keeps edits made while a concurrent-init merge is still in flight', () => {
    fc.assert(
      fc.property(textArb, textArb, textArb, textArb, (a1, b1, a2, b2) => {
        const a = createPeer(1);
        const b = createPeer(2);
        const append = (peer: Peer, text: string) =>
          peer.editor.update(
            () => {
              $getRoot().append($createParagraphNode().append($createTextNode(text)));
            },
            { discrete: true },
          );
        append(a, `A1${a1}`);
        append(b, `B1${b1}`);
        a.binding.import(b.doc.export({ mode: 'update', from: a.doc.oplogVersion() }));
        append(a, `A2${a2}`);
        append(b, `B2${b2}`);
        settle([a, b]);
        expect(rootJSON(b)).toEqual(rootJSON(a));
        const merged = blockTexts(a);
        for (const text of [`A1${a1}`, `B1${b1}`, `A2${a2}`, `B2${b2}`]) {
          expect(merged).toContain(text);
        }
      }),
      { numRuns: 20 },
    );
  }, 30_000);
});

describe('stable', () => {
  it('is invariant under key order', () => {
    const permute = (value: unknown, seed: number): unknown => {
      if (Array.isArray(value)) return value.map((item) => permute(item, seed));
      if (value && typeof value === 'object') {
        const entries = Object.entries(value);
        const rotated = entries.map((_, i) => entries[(i + seed) % entries.length]!);
        return Object.fromEntries(rotated.map(([key, inner]) => [key, permute(inner, seed)]));
      }
      return value;
    };
    fc.assert(
      fc.property(fc.jsonValue(), fc.nat(), (value, seed) => {
        expect(stable(permute(value, seed))).toBe(stable(value));
      }),
    );
  });
});
