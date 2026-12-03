import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JsonTreeViewer, {
  DEFAULT_MAX_NODES,
  DEFAULT_PAGE_SIZE,
  JsonTreeNode,
} from '../components/webhooks/JsonTreeViewer';

/**
 * Focused behaviour coverage for `JsonTreeViewer` / `JsonTreeNodeProps`
 * (issue #632). The shared webhook-payload suite covers the basic render,
 * click/keyboard toggle and one clipboard path; this file pins the remaining
 * contract: the `defaultExpandedDepth` boundary, the Space key, container copy
 * payloads and the 2s copy-feedback reset.
 */
describe('JsonTreeViewer behaviour', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('announces the configurable title through the polite live region', () => {
    render(<JsonTreeViewer data={{ ok: true }} title="Webhook body" />);

    expect(screen.getByText('Webhook body loaded')).toBeInTheDocument();
    expect(screen.getByText('Webhook body loaded')).toHaveAttribute('aria-live', 'polite');
  });

  it('defaults the live-region title when none is supplied', () => {
    render(<JsonTreeViewer data={{ ok: true }} />);

    expect(screen.getByText('Payload JSON loaded')).toBeInTheDocument();
  });

  it('collapses nodes at or below defaultExpandedDepth', () => {
    const { container } = render(
      <JsonTreeNode data={{ outer: { inner: { deep: 1 } } }} depth={0} defaultExpandedDepth={1} />,
    );

    // depth 0 is expanded
    expect(screen.getByText('"outer":')).toBeInTheDocument();
    // depth 1 is collapsed -> its child key is not rendered until expanded
    expect(screen.queryByText('"inner":')).not.toBeInTheDocument();

    const outerToggle = within(container).getByRole('button', { name: /expand node "outer"/i });
    fireEvent.click(outerToggle);

    expect(screen.getByText('"inner":')).toBeInTheDocument();
  });

  it('expands an already-expanded container when defaultExpandedDepth is larger', () => {
    render(<JsonTreeNode data={{ a: { b: 1 } }} depth={0} defaultExpandedDepth={3} />);

    expect(screen.getByText('"a":')).toBeInTheDocument();
    expect(screen.getByText('"b":')).toBeInTheDocument();
  });

  it('toggles expandable nodes with the Space key', () => {
    render(<JsonTreeNode data={{ payload: { ok: true } }} depth={0} defaultExpandedDepth={1} />);
    const toggle = screen.getByRole('button', { name: /expand node "payload"/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.keyDown(toggle, { key: ' ' });

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders arrays with item counts and object nodes with key counts', () => {
    const { unmount } = render(
      <JsonTreeNode data={['alpha', 'beta']} depth={0} defaultExpandedDepth={0} />,
    );
    expect(
      screen.getByRole('button', { name: /expand json object \(2 items\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 items \]/i)).toBeInTheDocument();
    unmount();

    render(<JsonTreeNode label="meta" data={{ a: 1, b: 2, c: 3 }} depth={0} defaultExpandedDepth={0} />);
    expect(
      screen.getByRole('button', { name: /expand node "meta" \(3 keys\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 keys \}/i)).toBeInTheDocument();
  });

  it('renders empty containers with a zero count instead of throwing', () => {
    render(<JsonTreeNode label="empty" data={{}} depth={0} defaultExpandedDepth={0} />);

    expect(
      screen.getByRole('button', { name: /expand node "empty" \(0 keys\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/0 keys \}/i)).toBeInTheDocument();
  });

  it('formats leaves by JSON type', () => {
    const { unmount } = render(<JsonTreeNode data="alpha" depth={0} />);
    expect(screen.getByText('"alpha"')).toBeInTheDocument();
    unmount();

    render(
      <div>
        <JsonTreeNode data={42} depth={0} />
        <JsonTreeNode data={true} depth={0} />
        <JsonTreeNode data={null} depth={0} />
      </div>,
    );
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('true')).toBeInTheDocument();
    expect(screen.getByText('null')).toBeInTheDocument();
  });

  it('never renders an expand control for a leaf node', () => {
    render(<JsonTreeNode label="count" data={42} />);

    expect(screen.queryByRole('button', { name: /expand|collapse/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy value for count/i })).toBeInTheDocument();
  });

  it('copies the pretty-printed payload for a container node', () => {
    const data = { a: 1, nested: { b: [2, 3] } };
    render(<JsonTreeNode label="config" data={data} depth={0} defaultExpandedDepth={0} />);

    fireEvent.click(screen.getByRole('button', { name: /copy value for config/i }));

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(JSON.stringify(data, null, 2));
  });

  it('falls back to the node path in the copy label when no label is given', () => {
    render(<JsonTreeNode data={7} path="$.amount" />);

    expect(screen.getByRole('button', { name: /copy json node at \$\.amount/i })).toBeInTheDocument();
  });

  it('resets the "Copied" feedback after two seconds', () => {
    vi.useFakeTimers();
    try {
      render(<JsonTreeNode label="count" data={42} />);

      fireEvent.click(screen.getByRole('button', { name: /copy value for count/i }));
      expect(screen.getByText(/✓ Copied/i)).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1999);
      });
      expect(screen.getByText(/✓ Copied/i)).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.queryByText(/✓ Copied/i)).not.toBeInTheDocument();
      expect(screen.getByText('Copy')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders null, arrays, and falsy/empty primitives accurately', () => {
    render(
      <JsonTreeViewer
        data={{
          nothing: null,
          flagFalse: false,
          zero: 0,
          emptyText: '',
          emptyList: [],
          mixedList: [null, false, 0, 'item'],
        }}
        defaultExpandedDepth={3}
      />,
    );

    expect(screen.getAllByText('null')).toHaveLength(2);
    expect(screen.getAllByText('false')).toHaveLength(2);
    expect(screen.getAllByText('0')).toHaveLength(2);
    expect(screen.getByText('""')).toBeInTheDocument();
    expect(screen.getByText('"item"')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /collapse node "emptyList" \(0 items\)/i })).toBeInTheDocument();
  });

  it('truncates a 10k-item array payload under the node budget and loads more on click', () => {
    const payload = Array.from({ length: 10_000 }, (_, i) => `entry_${i}`);
    const { container } = render(<JsonTreeViewer data={payload} />);

    const initialNodes = container.querySelectorAll('.json-tree-node');
    expect(initialNodes.length).toBeLessThanOrEqual(DEFAULT_MAX_NODES);
    expect(initialNodes.length).toBe(1 + DEFAULT_PAGE_SIZE);
    expect(screen.getByText('"entry_0"')).toBeInTheDocument();
    expect(screen.queryByText('"entry_9999"')).not.toBeInTheDocument();

    const showMoreBtn = screen.getByText(/show more/i);
    expect(showMoreBtn).toHaveTextContent(`Show more (${10_000 - DEFAULT_PAGE_SIZE} remaining)`);

    fireEvent.click(showMoreBtn);

    expect(screen.getByText(`"entry_${DEFAULT_PAGE_SIZE}"`)).toBeInTheDocument();
    expect(screen.getByText(/show more/i)).toHaveTextContent(
      `Show more (${10_000 - DEFAULT_PAGE_SIZE * 2} remaining)`,
    );
  });

  it('truncates a 10k-key object payload under the node budget', () => {
    const payload: Record<string, number> = {};
    for (let i = 0; i < 10_000; i++) {
      payload[`key_${i}`] = i;
    }

    const { container } = render(<JsonTreeViewer data={payload} />);

    const initialNodes = container.querySelectorAll('.json-tree-node');
    expect(initialNodes.length).toBeLessThanOrEqual(DEFAULT_MAX_NODES);
    expect(screen.getByText('"key_0":')).toBeInTheDocument();
    expect(screen.queryByText('"key_9999":')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText(/show more/i));
    expect(screen.getByText(`"key_${DEFAULT_PAGE_SIZE}":`)).toBeInTheDocument();
  });

  it('keeps a 10k-node nested payload strictly under the node budget even when expanded deeply', () => {
    const nested10k: Record<string, number[]> = {};
    for (let g = 0; g < 100; g++) {
      nested10k[`group_${g}`] = Array.from({ length: 100 }, (_, i) => i);
    }

    const { container } = render(
      <JsonTreeViewer data={nested10k} defaultExpandedDepth={10} />,
    );

    const renderedNodes = container.querySelectorAll('.json-tree-node');
    expect(renderedNodes.length).toBeLessThanOrEqual(DEFAULT_MAX_NODES);

    const showMoreButtons = screen.getAllByText(/show more/i);
    expect(showMoreButtons.length).toBeGreaterThan(0);

    // Click the root container's "Show more" button (the last one in DOM order)
    const rootShowMore = showMoreButtons[showMoreButtons.length - 1];
    fireEvent.click(rootShowMore);

    // Newly revealed sibling groups render collapsed rather than exploding the DOM
    const revealedToggle = screen.getByLabelText(/expand node "group_10"/i);
    expect(revealedToggle).toHaveAttribute('aria-expanded', 'false');

    // Expanding a revealed group lazily opens its children
    fireEvent.click(revealedToggle);
    expect(revealedToggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('removes the "Show more" button once all items are revealed', () => {
    const payload = Array.from({ length: 7 }, (_, i) => `val_${i}`);
    render(<JsonTreeViewer data={payload} pageSize={3} maxNodes={20} />);

    expect(screen.getByText('"val_2"')).toBeInTheDocument();
    expect(screen.queryByText('"val_3"')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /show more/i }));
    expect(screen.getByText('"val_5"')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /show more/i })).toHaveTextContent(
      'Show more (1 remaining)',
    );

    fireEvent.click(screen.getByRole('button', { name: /show more/i }));
    expect(screen.getByText('"val_6"')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /show more/i })).not.toBeInTheDocument();
  });

  it('caps auto-expansion at maxDepth for deeply nested payloads', () => {
    let deep: Record<string, unknown> = { leaf: 'bottom' };
    for (let i = 30; i >= 1; i--) {
      deep = { [`level_${i}`]: deep };
    }

    const { container } = render(
      <JsonTreeViewer data={deep} defaultExpandedDepth={50} maxDepth={3} />,
    );

    expect(container.querySelectorAll('.json-tree-node').length).toBeLessThanOrEqual(10);
    expect(screen.getByText('"level_1":')).toBeInTheDocument();
    expect(screen.getByText('"level_2":')).toBeInTheDocument();
    const cappedToggle = screen.getByRole('button', { name: /expand node "level_3"/i });
    expect(cappedToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('"level_4":')).not.toBeInTheDocument();

    // User can still manually expand one level deeper
    fireEvent.click(cappedToggle);
    expect(screen.getByText('"level_4":')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /expand node "level_4"/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('supports keyboard navigation across tree nodes with Arrow keys and Enter', () => {
    render(
      <JsonTreeViewer
        data={{
          alpha: { nested: { leaf: 1 } },
          beta: [1, 2],
        }}
        defaultExpandedDepth={1}
      />,
    );

    const rootToggle = screen.getByRole('button', { name: /collapse json object \(2 keys\)/i });
    const alphaToggle = screen.getByRole('button', { name: /expand node "alpha"/i });
    const betaToggle = screen.getByRole('button', { name: /expand node "beta"/i });

    rootToggle.focus();
    expect(document.activeElement).toBe(rootToggle);

    // ArrowDown moves through visible toggles
    fireEvent.keyDown(rootToggle, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(alphaToggle);

    fireEvent.keyDown(alphaToggle, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(betaToggle);

    // ArrowUp moves back up
    fireEvent.keyDown(betaToggle, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(alphaToggle);

    // ArrowRight expands collapsed node, then moves focus into first child container
    fireEvent.keyDown(alphaToggle, { key: 'ArrowRight' });
    expect(alphaToggle).toHaveAttribute('aria-expanded', 'true');
    const nestedToggle = screen.getByRole('button', { name: /expand node "nested"/i });

    fireEvent.keyDown(alphaToggle, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(nestedToggle);

    // ArrowLeft on collapsed child moves focus back to parent
    fireEvent.keyDown(nestedToggle, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(alphaToggle);

    // ArrowLeft on expanded parent collapses it
    fireEvent.keyDown(alphaToggle, { key: 'ArrowLeft' });
    expect(alphaToggle).toHaveAttribute('aria-expanded', 'false');

    // Enter toggles expansion
    fireEvent.keyDown(alphaToggle, { key: 'Enter' });
    expect(alphaToggle).toHaveAttribute('aria-expanded', 'true');
  });
});
