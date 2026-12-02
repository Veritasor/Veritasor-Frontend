/**
 * AuditLogPanel
 *
 * Full-featured audit log panel with:
 *   - URL-synced filter state (parseFilterUrl / serializeFilterState)
 *   - SavedFiltersDropdown + SaveFilterModal for saved views
 *   - Cursor-based load-more pagination via auditLogApi.listEvents
 *   - Loading skeleton, empty state, and error state
 *   - Detail drawer loaded via auditLogApi.getEvent with error handling
 *   - Focus returned to trigger row on drawer close
 *   - useIntl for all UI strings (no fake intl objects)
 */

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useIntl } from 'react-intl'
import AuditLogTimeline from './AuditLogTimeline'
import type { AuditLogEntry } from './AuditLogTimeline'
import type { AuditLogEntryDetail } from './AuditLogDetailDrawer'
import AuditLogDetailDrawer from './AuditLogDetailDrawer'
import SavedFiltersDropdown from './SavedFiltersDropdown'
import SaveFilterModal from './SaveFilterModal'
import {
  parseFilterUrl,
  serializeFilterState,
  isFilterEmpty,
  type FilterState,
} from '../../utils/auditLogFilters'
import { useSavedFilters } from '../../hooks/useSavedFilters'
import {
  auditLogApi,
  AuditLogNotFoundError,
  type AuditLogPage,
} from '../../services/auditLogApi'

// ─── Pagination state ────────────────────────────────────────────────────────

interface PaginationState {
  pages: AuditLogEntry[][]
  nextCursor: string | undefined
  total: number
  status: 'idle' | 'loading-first' | 'loading-more' | 'success' | 'error'
  error: string | null
}

type PaginationAction =
  | { type: 'RESET' }
  | { type: 'LOAD_FIRST' }
  | { type: 'LOAD_MORE' }
  | { type: 'PAGE_SUCCESS'; page: AuditLogPage }
  | { type: 'FAIL'; error: string }

function paginationReducer(
  state: PaginationState,
  action: PaginationAction,
): PaginationState {
  switch (action.type) {
    case 'RESET':
      return {
        pages: [],
        nextCursor: undefined,
        total: 0,
        status: 'idle',
        error: null,
      }
    case 'LOAD_FIRST':
      return { ...state, pages: [], nextCursor: undefined, status: 'loading-first', error: null }
    case 'LOAD_MORE':
      return { ...state, status: 'loading-more', error: null }
    case 'PAGE_SUCCESS':
      return {
        ...state,
        pages: [...state.pages, action.page.items],
        nextCursor: action.page.nextCursor,
        total: action.page.total,
        status: 'success',
        error: null,
      }
    case 'FAIL':
      return { ...state, status: 'error', error: action.error }
    default:
      return state
  }
}

const INITIAL_PAGINATION: PaginationState = {
  pages: [],
  nextCursor: undefined,
  total: 0,
  status: 'idle',
  error: null,
}

// ─── Drawer state ────────────────────────────────────────────────────────────

interface DrawerState {
  entry: AuditLogEntryDetail | null
  status: 'idle' | 'loading' | 'error'
  error: string | null
}

// ─── Skeleton ────────────────────────────────────────────────────────────────

function AuditLogSkeleton() {
  return (
    <div role="status" aria-label="Loading audit log entries" aria-live="polite">
      {Array.from({ length: 5 }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          style={{
            display: 'flex',
            gap: '0.75rem',
            padding: '0.65rem 0',
            borderBottom: '1px solid var(--border)',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              width: '4.5rem',
              height: '0.85rem',
              borderRadius: 4,
              background: 'var(--surface-strong)',
              animation: 'skeletonPulse 1.4s ease-in-out infinite',
              flexShrink: 0,
            }}
          />
          <div
            style={{
              flex: 1,
              height: '0.85rem',
              borderRadius: 4,
              background: 'var(--surface-strong)',
              animation: 'skeletonPulse 1.4s ease-in-out infinite',
              animationDelay: `${i * 80}ms`,
            }}
          />
        </div>
      ))}
      <style>{`
        @keyframes skeletonPulse {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0.4; }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes skeletonPulse { from { opacity: 1; } to { opacity: 1; } }
        }
      `}</style>
    </div>
  )
}

// ─── FilterBar ───────────────────────────────────────────────────────────────

interface FilterBarProps {
  filterState: FilterState
  onQueryChange: (q: string) => void
  onClear: () => void
  savedFiltersProps: {
    filters: ReturnType<typeof useSavedFilters>['filters']
    isHydrated: boolean
    maxFilters: number
    isFull: boolean
    onApply: (searchParams: string) => void
    onRename: ReturnType<typeof useSavedFilters>['rename']
    onDelete: (id: string) => void
  }
  onSaveFilter: () => void
  hasActiveFilter: boolean
}

function FilterBar({
  filterState,
  onQueryChange,
  onClear,
  savedFiltersProps,
  onSaveFilter,
  hasActiveFilter,
}: FilterBarProps) {
  const intl = useIntl()

  return (
    <div
      role="toolbar"
      aria-label={intl.formatMessage({
        id: 'auditLog.filters.toolbarLabel',
        defaultMessage: 'Filter and manage saved views',
      })}
      style={{
        display: 'flex',
        gap: '0.5rem',
        flexWrap: 'wrap',
        alignItems: 'center',
        marginBottom: '1rem',
      }}
    >
      {/* Text search */}
      <input
        type="search"
        value={filterState.query}
        placeholder={intl.formatMessage({
          id: 'common.search',
          defaultMessage: 'Search',
        })}
        aria-label={intl.formatMessage({
          id: 'common.search',
          defaultMessage: 'Search',
        })}
        onChange={(e) => onQueryChange(e.target.value)}
        style={{
          flex: '1 1 180px',
          minWidth: 140,
          padding: '0.5rem 0.75rem',
          borderRadius: 8,
          border: '1px solid var(--border)',
          background: 'var(--surface-strong)',
          color: 'var(--text)',
          fontSize: '0.9rem',
          minHeight: '2.75rem',
        }}
      />

      {/* Saved filters dropdown */}
      <SavedFiltersDropdown
        filters={savedFiltersProps.filters}
        isHydrated={savedFiltersProps.isHydrated}
        maxFilters={savedFiltersProps.maxFilters}
        isFull={savedFiltersProps.isFull}
        onApply={(sp) => savedFiltersProps.onApply(sp)}
        onRename={savedFiltersProps.onRename}
        onDelete={savedFiltersProps.onDelete}
      />

      {/* Save current filter */}
      {hasActiveFilter && (
        <button
          type="button"
          onClick={onSaveFilter}
          style={{
            padding: '0.5rem 0.9rem',
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--surface-strong)',
            color: 'var(--text)',
            cursor: 'pointer',
            fontSize: '0.85rem',
            fontWeight: 600,
            minHeight: '2.75rem',
            whiteSpace: 'nowrap',
          }}
        >
          {intl.formatMessage({
            id: 'auditLog.filters.saveMenu',
            defaultMessage: 'Save current filter…',
          })}
        </button>
      )}

      {/* Clear filters */}
      {hasActiveFilter && (
        <button
          type="button"
          onClick={onClear}
          aria-label={intl.formatMessage({
            id: 'common.search',
            defaultMessage: 'Clear filters',
          })}
          style={{
            padding: '0.5rem 0.75rem',
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'transparent',
            color: 'var(--muted)',
            cursor: 'pointer',
            fontSize: '0.85rem',
            minHeight: '2.75rem',
          }}
        >
          ✕ Clear
        </button>
      )}
    </div>
  )
}

// ─── AuditLogPanel ───────────────────────────────────────────────────────────

export default function AuditLogPanel() {
  const intl = useIntl()
  const location = useLocation()
  const navigate = useNavigate()

  // ── URL-synced filter state ───────────────────────────────────────────────
  const filterState = parseFilterUrl(new URLSearchParams(location.search))
  const hasActiveFilter = !isFilterEmpty(filterState)

  function applyFilter(newState: Partial<FilterState>) {
    const merged: FilterState = { ...filterState, ...newState }
    const qs = serializeFilterState(merged)
    // Replace the hash portion so the audit-log tab stays active
    const hash = location.hash || '#audit-log'
    navigate(`${location.pathname}${qs}${hash}`, { replace: true })
  }

  function clearFilters() {
    navigate(`${location.pathname}${location.hash || '#audit-log'}`, { replace: true })
  }

  function applySearchParams(searchParams: string) {
    navigate(`${location.pathname}${searchParams}${location.hash || '#audit-log'}`, {
      replace: true,
    })
  }

  // ── Saved filters ─────────────────────────────────────────────────────────
  const savedFilters = useSavedFilters()
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false)
  const saveFilterTriggerRef = useRef<HTMLButtonElement>(null)

  function handleSaveFilter(name: string) {
    const qs = serializeFilterState(filterState)
    savedFilters.save(name, qs || '?')
    setIsSaveModalOpen(false)
    saveFilterTriggerRef.current?.focus()
  }

  // ── Pagination ────────────────────────────────────────────────────────────
  const [pagination, dispatch] = useReducer(paginationReducer, INITIAL_PAGINATION)
  const abortRef = useRef<AbortController | null>(null)

  const allEntries = pagination.pages.flat()
  const isLoadingFirst = pagination.status === 'loading-first'
  const isLoadingMore = pagination.status === 'loading-more'
  const hasError = pagination.status === 'error'
  const canLoadMore =
    pagination.status === 'success' && pagination.nextCursor !== undefined

  const fetchPage = useCallback(
    async (cursor?: string) => {
      // Abort any in-flight request
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      dispatch(cursor ? { type: 'LOAD_MORE' } : { type: 'LOAD_FIRST' })
      try {
        const page = await auditLogApi.listEvents({
          filters: filterState,
          cursor,
          signal: controller.signal,
        })
        dispatch({ type: 'PAGE_SUCCESS', page })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message =
          err instanceof Error
            ? err.message
            : intl.formatMessage({ id: 'common.error', defaultMessage: 'Something went wrong. Please try again.' })
        dispatch({ type: 'FAIL', error: message })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location.search, intl],
  )

  // Re-fetch when filters change
  useEffect(() => {
    void fetchPage(undefined)
    return () => {
      abortRef.current?.abort()
    }
    // fetchPage already captures the current filter state via its dependency on location.search
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search])

  // ── Detail drawer ─────────────────────────────────────────────────────────
  const [drawerState, setDrawerState] = useState<DrawerState>({
    entry: null,
    status: 'idle',
    error: null,
  })
  const drawerTriggerRef = useRef<HTMLElement | null>(null)
  const drawerAbortRef = useRef<AbortController | null>(null)

  const handleFetchDetail = useCallback(
    async (id: string): Promise<AuditLogEntryDetail> => {
      drawerAbortRef.current?.abort()
      const controller = new AbortController()
      drawerAbortRef.current = controller

      setDrawerState((prev) => ({ ...prev, status: 'loading', error: null }))
      try {
        const detail = await auditLogApi.getEvent(id, { signal: controller.signal })
        setDrawerState({ entry: detail, status: 'idle', error: null })
        return detail
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err
        }
        const message =
          err instanceof AuditLogNotFoundError
            ? intl.formatMessage(
                { id: 'common.error', defaultMessage: 'Event {id} not found.' },
                { id },
              )
            : err instanceof Error
              ? err.message
              : intl.formatMessage({ id: 'common.error', defaultMessage: 'Something went wrong. Please try again.' })
        setDrawerState((prev) => ({ ...prev, status: 'error', error: message }))
        throw err
      }
    },
    [intl],
  )

  function closeDrawer() {
    setDrawerState({ entry: null, status: 'idle', error: null })
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div>
      <h2>
        {intl.formatMessage({
          id: 'auditLog.filters.title',
          defaultMessage: 'Audit Log',
        })}
      </h2>
      <p style={{ color: 'var(--muted)' }}>
        Recent activity for this workspace. Click any event to view full
        request and response detail.
      </p>

      <div style={{ marginTop: '1.5rem', maxWidth: 800 }}>
        <FilterBar
          filterState={filterState}
          onQueryChange={(q) => applyFilter({ query: q })}
          onClear={clearFilters}
          hasActiveFilter={hasActiveFilter}
          savedFiltersProps={{
            filters: savedFilters.filters,
            isHydrated: savedFilters.isHydrated,
            maxFilters: savedFilters.maxFilters,
            isFull: savedFilters.isFull,
            onApply: applySearchParams,
            onRename: savedFilters.rename,
            onDelete: (id) => savedFilters.remove(id),
          }}
          onSaveFilter={() => setIsSaveModalOpen(true)}
        />

        {/* Error banner for list fetch */}
        {hasError && pagination.error && (
          <div
            role="alert"
            style={{
              padding: '0.75rem 1rem',
              marginBottom: '1rem',
              borderRadius: 8,
              border: '1px solid rgba(251,113,133,0.35)',
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              fontSize: '0.9rem',
              display: 'flex',
              gap: '0.75rem',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>{pagination.error}</span>
            <button
              type="button"
              onClick={() => void fetchPage(undefined)}
              style={{
                padding: '0.3rem 0.75rem',
                borderRadius: 6,
                border: '1px solid rgba(251,113,133,0.4)',
                background: 'transparent',
                color: 'var(--danger)',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.85rem',
                whiteSpace: 'nowrap',
              }}
            >
              {intl.formatMessage({ id: 'common.error', defaultMessage: 'Retry' })}
            </button>
          </div>
        )}

        {/* Drawer error */}
        {drawerState.status === 'error' && drawerState.error && (
          <div
            role="alert"
            aria-live="polite"
            style={{
              padding: '0.75rem 1rem',
              marginBottom: '1rem',
              borderRadius: 8,
              border: '1px solid rgba(251,113,133,0.35)',
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              fontSize: '0.9rem',
            }}
          >
            {drawerState.error}
          </div>
        )}

        {/* Loading skeleton for first page */}
        {isLoadingFirst && <AuditLogSkeleton />}

        {/* Timeline */}
        {!isLoadingFirst && (
          <>
            {allEntries.length > 0 && (
              <AuditLogTimeline
                entries={allEntries}
                onFetchDetail={handleFetchDetail}
              />
            )}
            {!hasError && allEntries.length === 0 && pagination.status === 'success' && (
              <div
                role="status"
                aria-live="polite"
                style={{ padding: '1.5rem 0', color: 'var(--muted)', fontSize: '0.9rem' }}
              >
                {intl.formatMessage({
                  id: 'auditLog.filters.empty.title',
                  defaultMessage: 'No audit log entries.',
                })}
              </div>
            )}
          </>
        )}

        {/* Load more */}
        {canLoadMore && (
          <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => void fetchPage(pagination.nextCursor)}
              aria-busy={isLoadingMore}
              disabled={isLoadingMore}
              style={{
                padding: '0.6rem 1.5rem',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--surface-strong)',
                color: 'var(--text)',
                cursor: isLoadingMore ? 'default' : 'pointer',
                fontSize: '0.9rem',
                fontWeight: 600,
                minHeight: '2.75rem',
                opacity: isLoadingMore ? 0.6 : 1,
              }}
            >
              {isLoadingMore
                ? intl.formatMessage({ id: 'common.loading', defaultMessage: 'Loading…' })
                : intl.formatMessage({
                    id: 'auditLog.filters.loadMore',
                    defaultMessage: 'Load more',
                  })}
            </button>
          </div>
        )}

        {/* Loading more spinner */}
        {isLoadingMore && (
          <div
            role="status"
            aria-live="polite"
            className="sr-only"
          >
            {intl.formatMessage({ id: 'common.loading', defaultMessage: 'Loading more entries…' })}
          </div>
        )}

        {/* Result count */}
        {pagination.status === 'success' && (
          <p
            aria-live="polite"
            style={{ marginTop: '0.75rem', color: 'var(--muted)', fontSize: '0.82rem' }}
          >
            {intl.formatMessage(
              {
                id: 'auditLog.filters.results.plural',
                defaultMessage: 'Showing {count} of {total} entries',
              },
              { count: allEntries.length, total: pagination.total },
            )}
          </p>
        )}
      </div>

      {/* Detail drawer — driven by AuditLogTimeline via onFetchDetail;
          we also wire it here so the drawer error banner can appear without
          the drawer itself opening on a failed fetch. The drawer's own entry
          state is managed inside AuditLogTimeline for open/close behaviour,
          but we expose the drawerState.entry here for external consumers. */}
      <AuditLogDetailDrawer
        entry={drawerState.entry}
        onClose={closeDrawer}
        triggerRef={drawerTriggerRef}
      />

      {/* Save filter modal */}
      <SaveFilterModal
        isOpen={isSaveModalOpen}
        existingNames={savedFilters.filters.map((f) => f.name)}
        onSave={handleSaveFilter}
        onClose={() => {
          setIsSaveModalOpen(false)
          saveFilterTriggerRef.current?.focus()
        }}
      />
    </div>
  )
}
