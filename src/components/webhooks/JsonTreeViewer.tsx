import { useState, useCallback, useMemo } from 'react'

export const DEFAULT_MAX_NODES = 200
export const DEFAULT_PAGE_SIZE = 50
export const DEFAULT_MAX_DEPTH = 20

export interface JsonTreeNodeProps {
  label?: string
  data: unknown
  path?: string
  depth?: number
  defaultExpandedDepth?: number
  maxNodes?: number
  pageSize?: number
  maxDepth?: number
}

function getType(val: unknown): 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' {
  if (val === null) return 'null'
  if (Array.isArray(val)) return 'array'
  if (typeof val === 'object') return 'object'
  if (typeof val === 'string') return 'string'
  if (typeof val === 'number') return 'number'
  if (typeof val === 'boolean') return 'boolean'
  return 'string'
}

/**
 * Estimates how many tree nodes `val` will render on initial mount,
 * bounded by `limit` so traversal stays O(limit) even for massive payloads.
 */
function estimateInitialNodes(
  val: unknown,
  depth: number,
  effectiveExpandedDepth: number,
  pageSize: number,
  limit: number,
): number {
  if (limit <= 1) return 1
  if (val === null || typeof val !== 'object') return 1
  if (depth >= effectiveExpandedDepth) return 1

  let count = 1
  if (Array.isArray(val)) {
    const cap = Math.min(val.length, pageSize)
    for (let i = 0; i < cap && count < limit; i++) {
      count += estimateInitialNodes(
        val[i],
        depth + 1,
        effectiveExpandedDepth,
        pageSize,
        limit - count,
      )
    }
    return Math.min(count, limit)
  }

  const record = val as Record<string, unknown>
  let seen = 0
  for (const key in record) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue
    if (seen >= pageSize || count >= limit) break
    seen++
    count += estimateInitialNodes(
      record[key],
      depth + 1,
      effectiveExpandedDepth,
      pageSize,
      limit - count,
    )
  }
  return Math.min(count, limit)
}

export function JsonTreeNode({
  label,
  data,
  path = '$',
  depth = 0,
  defaultExpandedDepth = 2,
  maxNodes = DEFAULT_MAX_NODES,
  pageSize = DEFAULT_PAGE_SIZE,
  maxDepth = DEFAULT_MAX_DEPTH,
}: JsonTreeNodeProps) {
  const nodeType = getType(data)
  const isExpandable = nodeType === 'object' || nodeType === 'array'
  const safeMaxNodes = Math.max(1, maxNodes)
  const safePageSize = Math.max(1, pageSize)
  const safeMaxDepth = Math.max(0, maxDepth)
  const effectiveExpandedDepth = Math.min(defaultExpandedDepth, safeMaxDepth)

  const objectKeys = useMemo(() => {
    if (nodeType !== 'object') return null
    return Object.keys(data as Record<string, unknown>)
  }, [data, nodeType])

  const itemCount = nodeType === 'array' ? (data as unknown[]).length : (objectKeys?.length ?? 0)

  const [isExpanded, setIsExpanded] = useState<boolean>(
    () => isExpandable && depth < effectiveExpandedDepth && (itemCount === 0 || safeMaxNodes > 1),
  )
  const [wasManuallyExpanded, setWasManuallyExpanded] = useState<boolean>(false)
  const [manualVisibleCount, setManualVisibleCount] = useState<number | null>(null)
  const [copied, setCopied] = useState<boolean>(false)

  const effectiveBudget = wasManuallyExpanded
    ? Math.max(safeMaxNodes, safePageSize + 1)
    : safeMaxNodes

  const visibleChildren = useMemo(() => {
    if (!isExpandable || !isExpanded || itemCount === 0) return []

    const childrenBudget = Math.max(0, effectiveBudget - 1)
    const targetLimit =
      manualVisibleCount !== null
        ? Math.min(itemCount, manualVisibleCount)
        : Math.min(itemCount, safePageSize)

    const result: Array<{ key: string; val: unknown; budget: number }> = []
    let budgetLeft = childrenBudget

    for (let i = 0; i < targetLimit; i++) {
      if (manualVisibleCount === null && budgetLeft <= 0) {
        break
      }

      const key = nodeType === 'array' ? String(i) : objectKeys![i]
      const val =
        nodeType === 'array'
          ? (data as unknown[])[i]
          : (data as Record<string, unknown>)[key]

      let childBudget: number
      if (budgetLeft <= 0) {
        childBudget = 1
      } else {
        const needed = estimateInitialNodes(
          val,
          depth + 1,
          effectiveExpandedDepth,
          safePageSize,
          budgetLeft,
        )
        childBudget = Math.min(needed, budgetLeft)
        budgetLeft -= childBudget
      }

      result.push({ key, val, budget: childBudget })
    }

    return result
  }, [
    data,
    depth,
    effectiveBudget,
    effectiveExpandedDepth,
    isExpandable,
    isExpanded,
    itemCount,
    manualVisibleCount,
    nodeType,
    objectKeys,
    safePageSize,
  ])

  const handleCopyNode = useCallback(
    (e: React.MouseEvent | React.KeyboardEvent) => {
      e.stopPropagation()
      const textToCopy = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
      navigator.clipboard.writeText(textToCopy)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    },
    [data],
  )

  const expandNode = useCallback(() => {
    if (!isExpandable) return
    setIsExpanded(true)
    setWasManuallyExpanded(true)
  }, [isExpandable])

  const toggleExpand = useCallback(() => {
    if (!isExpandable) return
    if (isExpanded) {
      setIsExpanded(false)
    } else {
      setIsExpanded(true)
      setWasManuallyExpanded(true)
    }
  }, [isExpandable, isExpanded])

  const handleShowMore = useCallback(() => {
    setManualVisibleCount((prev) => {
      const current = prev ?? visibleChildren.length
      return Math.min(itemCount, current + safePageSize)
    })
  }, [itemCount, safePageSize, visibleChildren.length])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!isExpandable) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        toggleExpand()
      } else if (e.key === 'ArrowRight') {
        if (!isExpanded) {
          e.preventDefault()
          expandNode()
        } else {
          const container = e.currentTarget.closest('.json-tree-container')
          const toggles = Array.from(
            container?.querySelectorAll<HTMLButtonElement>('[data-json-tree-toggle="true"]') ?? [],
          )
          const firstChildToggle = toggles[1]
          if (firstChildToggle) {
            e.preventDefault()
            firstChildToggle.focus()
          }
        }
      } else if (e.key === 'ArrowLeft') {
        if (isExpanded) {
          e.preventDefault()
          setIsExpanded(false)
        } else {
          const parentContainer = e.currentTarget
            .closest('.json-tree-container')
            ?.parentElement?.closest('.json-tree-container')
          const parentToggle = parentContainer?.querySelector<HTMLButtonElement>(
            '[data-json-tree-toggle="true"]',
          )
          if (parentToggle) {
            e.preventDefault()
            parentToggle.focus()
          }
        }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const root = e.currentTarget.closest('.json-tree-viewer, [data-json-tree-root="true"]')
        const toggles = Array.from(
          root?.querySelectorAll<HTMLButtonElement>('[data-json-tree-toggle="true"]') ?? [],
        )
        const currentIndex = toggles.indexOf(e.currentTarget)
        if (currentIndex < 0) return
        const targetIndex = e.key === 'ArrowDown' ? currentIndex + 1 : currentIndex - 1
        const targetToggle = toggles[targetIndex]
        if (targetToggle) {
          e.preventDefault()
          targetToggle.focus()
        }
      }
    },
    [expandNode, isExpandable, isExpanded, toggleExpand],
  )

  const copyLabel = label ? `Copy value for ${label}` : `Copy JSON node at ${path}`

  if (!isExpandable) {
    let valueColor = 'var(--text)'
    let displayValue = String(data)

    if (nodeType === 'string') {
      valueColor = '#34d399' // emerald / success string color
      displayValue = `"${data}"`
    } else if (nodeType === 'number') {
      valueColor = '#60a5fa' // blue number color
    } else if (nodeType === 'boolean') {
      valueColor = '#f59e0b' // amber boolean color
    } else if (nodeType === 'null') {
      valueColor = '#9ca3af' // muted null color
    }

    return (
      <div
        className="json-tree-node json-tree-leaf"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.15rem 0.4rem',
          borderRadius: 4,
          fontSize: 'var(--text-sm, 0.875rem)',
          fontFamily: 'monospace',
          lineHeight: 1.5,
          position: 'relative',
        }}
      >
        {label && (
          <span style={{ color: 'var(--accent, #38bdf8)', fontWeight: 600 }}>
            "{label}":
          </span>
        )}
        <span style={{ color: valueColor, wordBreak: 'break-all' }}>{displayValue}</span>

        <button
          type="button"
          onClick={handleCopyNode}
          aria-label={copyLabel}
          title={copyLabel}
          style={{
            marginLeft: 'auto',
            padding: '0.1rem 0.4rem',
            fontSize: '0.75rem',
            borderRadius: 4,
            border: '1px solid var(--border)',
            background: 'var(--surface-soft, rgba(255,255,255,0.05))',
            color: copied ? 'var(--success, #34d399)' : 'var(--muted)',
            cursor: 'pointer',
            minHeight: 24,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.2rem',
          }}
        >
          {copied ? '✓ Copied' : 'Copy'}
        </button>
      </div>
    )
  }

  const openBracket = nodeType === 'array' ? '[' : '{'
  const closeBracket = nodeType === 'array' ? ']' : '}'
  const remainingCount = Math.max(0, itemCount - visibleChildren.length)
  const nextBatchSize = Math.min(safePageSize, remainingCount)
  const unitLabel = nodeType === 'array' ? 'items' : 'keys'

  return (
    <div
      className="json-tree-node json-tree-container"
      data-json-tree-root={depth === 0 ? 'true' : undefined}
      style={{
        fontFamily: 'monospace',
        fontSize: 'var(--text-sm, 0.875rem)',
        lineHeight: 1.5,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.15rem 0.4rem',
          borderRadius: 4,
        }}
      >
        <button
          type="button"
          data-json-tree-toggle="true"
          onClick={toggleExpand}
          onKeyDown={handleKeyDown}
          aria-expanded={isExpanded}
          aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${label ? `node "${label}"` : 'JSON object'} (${itemCount} ${unitLabel})`}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--muted)',
            cursor: 'pointer',
            padding: '0 0.2rem',
            fontSize: '0.8rem',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 20,
            height: 20,
          }}
        >
          {isExpanded ? '▼' : '▶'}
        </button>

        {label && (
          <span style={{ color: 'var(--accent, #38bdf8)', fontWeight: 600 }}>
            "{label}":
          </span>
        )}

        <span style={{ color: 'var(--text)', fontWeight: 600 }}>{openBracket}</span>

        {!isExpanded && (
          <span style={{ color: 'var(--muted)', fontSize: '0.8rem', fontStyle: 'italic' }}>
            {itemCount} {unitLabel} {closeBracket}
          </span>
        )}

        <button
          type="button"
          onClick={handleCopyNode}
          aria-label={copyLabel}
          title={copyLabel}
          style={{
            marginLeft: 'auto',
            padding: '0.1rem 0.4rem',
            fontSize: '0.75rem',
            borderRadius: 4,
            border: '1px solid var(--border)',
            background: 'var(--surface-soft, rgba(255,255,255,0.05))',
            color: copied ? 'var(--success, #34d399)' : 'var(--muted)',
            cursor: 'pointer',
            minHeight: 24,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.2rem',
          }}
        >
          {copied ? '✓ Copied' : 'Copy'}
        </button>
      </div>

      {isExpanded && (
        <div
          role="group"
          aria-label={label ? `Contents of ${label}` : 'JSON contents'}
          style={{
            paddingLeft: '1.25rem',
            borderLeft: '1px dashed var(--border)',
            marginLeft: '0.55rem',
          }}
        >
          {visibleChildren.map(({ key, val, budget }) => (
            <JsonTreeNode
              key={key}
              label={nodeType === 'array' ? undefined : key}
              data={val}
              path={`${path}.${key}`}
              depth={depth + 1}
              defaultExpandedDepth={defaultExpandedDepth}
              maxNodes={budget}
              pageSize={safePageSize}
              maxDepth={safeMaxDepth}
            />
          ))}
          {remainingCount > 0 && (
            <div
              className="json-tree-truncation"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.25rem 0.4rem',
              }}
            >
              <button
                type="button"
                onClick={handleShowMore}
                aria-label={`Show more (${nextBatchSize} of ${remainingCount} remaining ${unitLabel})`}
                style={{
                  padding: '0.15rem 0.55rem',
                  fontSize: '0.75rem',
                  borderRadius: 4,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-soft, rgba(255,255,255,0.08))',
                  color: 'var(--accent, #38bdf8)',
                  cursor: 'pointer',
                  minHeight: 24,
                  fontFamily: 'inherit',
                  fontWeight: 600,
                }}
              >
                Show more ({remainingCount} remaining)
              </button>
            </div>
          )}
          <div style={{ color: 'var(--text)', fontWeight: 600, paddingLeft: '0.4rem' }}>
            {closeBracket}
          </div>
        </div>
      )}
    </div>
  )
}

export interface JsonTreeViewerProps {
  data: unknown
  title?: string
  defaultExpandedDepth?: number
  maxNodes?: number
  pageSize?: number
  maxDepth?: number
}

export default function JsonTreeViewer({
  data,
  title = 'Payload JSON',
  defaultExpandedDepth = 2,
  maxNodes = DEFAULT_MAX_NODES,
  pageSize = DEFAULT_PAGE_SIZE,
  maxDepth = DEFAULT_MAX_DEPTH,
}: JsonTreeViewerProps) {
  return (
    <div
      className="json-tree-viewer"
      style={{
        background: 'var(--surface-strong, #091322)',
        border: '1px solid var(--border)',
        borderRadius: 8,
        padding: '0.75rem 1rem',
        overflowX: 'auto',
      }}
    >
      <div className="sr-only" aria-live="polite">
        {title} loaded
      </div>
      <JsonTreeNode
        data={data}
        depth={0}
        defaultExpandedDepth={defaultExpandedDepth}
        maxNodes={maxNodes}
        pageSize={pageSize}
        maxDepth={maxDepth}
      />
    </div>
  )
}
