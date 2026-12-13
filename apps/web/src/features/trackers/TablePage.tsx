import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import form from '../../shared/forms/Form.module.css'
import { formatValue } from '../../shared/formatValue'
import {
  filterItems,
  sortItems,
  type Column,
  type Filters,
  type Sort,
} from './table'
import styles from './TablePage.module.css'

type Loaded = { tracker: Schemas['TrackerDetail']; items: Schemas['Item'][] }

/** A Tracker's Items as a table: a column per Field plus Stage, sortable and filterable. */
export function TablePage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<Loaded | 'missing' | null>(null)
  const [sort, setSort] = useState<Sort>({ column: 'title', descending: false })
  const [filters, setFilters] = useState<Filters>({
    stage: null,
    status: null,
    choices: {},
  })

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.GET('/api/trackers/{id}/', { params: { path: { id } } }),
      api.GET('/api/items/', { params: { query: { tracker: id } } }),
    ])
      .then(([tracker, items]) =>
        tracker.data && items.data
          ? { tracker: tracker.data, items: items.data }
          : 'missing',
      )
      .catch(() => 'missing' as const)
      .then((result) => {
        if (!cancelled) setLoaded(result)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const rows = useMemo(
    () =>
      typeof loaded === 'object' && loaded !== null
        ? sortItems(
            filterItems(loaded.items, filters),
            sort,
            loaded.tracker.fields,
            loaded.tracker.stages,
          )
        : [],
    [loaded, filters, sort],
  )

  if (loaded === null) return <p role="status">Loading Table…</p>
  if (loaded === 'missing' || loaded.tracker.archived_at)
    return <p role="alert">This Tracker doesn&apos;t exist.</p>

  const { tracker } = loaded
  const choiceFields = tracker.fields.filter(
    (f) => f.type === 'single_choice' || f.type === 'multiple_choice',
  )
  const stageName = (stageId?: number) =>
    tracker.stages.find((s) => s.id === stageId)?.name
  const outcome = (outcomeId?: number | null) =>
    tracker.outcomes.find((o) => o.id === outcomeId)?.label

  function header(column: Column, label: string) {
    const active = sort.column === column
    return (
      <th
        key={String(column)}
        scope="col"
        aria-sort={
          active ? (sort.descending ? 'descending' : 'ascending') : undefined
        }
      >
        <button
          type="button"
          className={styles.sort}
          onClick={() =>
            setSort({ column, descending: active && !sort.descending })
          }
        >
          {label}
          {active && (sort.descending ? ' ▼' : ' ▲')}
        </button>
      </th>
    )
  }

  return (
    <section>
      <div className={form.links}>
        <h2>{tracker.name}</h2>
        <Link to={`/trackers/${tracker.id}`}>Board</Link>
      </div>

      <div className={styles.filters} role="group" aria-label="Filters">
        <label>
          Stage{' '}
          <select
            value={filters.stage ?? ''}
            onChange={(e) =>
              setFilters({
                ...filters,
                stage: e.target.value ? Number(e.target.value) : null,
              })
            }
          >
            <option value="">Any</option>
            {tracker.stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status{' '}
          <select
            value={filters.status ?? ''}
            onChange={(e) =>
              setFilters({
                ...filters,
                status: (e.target.value || null) as Filters['status'],
              })
            }
          >
            <option value="">Any</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        {choiceFields.map((field) => (
          <label key={field.id}>
            {field.name}{' '}
            <select
              value={filters.choices[field.id] ?? ''}
              onChange={(e) =>
                setFilters({
                  ...filters,
                  choices: {
                    ...filters.choices,
                    [field.id]: e.target.value || null,
                  },
                })
              }
            >
              <option value="">Any</option>
              {field.choices.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <p className={form.muted} role="status">
        {rows.length} of {loaded.items.length} Items
      </p>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              {header('title', 'Title')}
              {header('stage', 'Stage')}
              <th scope="col">Outcome</th>
              {tracker.fields.map((f) => header(f.id, f.name))}
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr
                key={item.id}
                className={styles.row}
                onClick={() => navigate(`/items/${item.id}`)}
              >
                <th scope="row">
                  <Link to={`/items/${item.id}`}>{item.title}</Link>
                </th>
                <td>{stageName(item.stage)}</td>
                <td>{outcome(item.outcome)}</td>
                {tracker.fields.map((f) => (
                  <td key={f.id}>{formatValue(f, item.values?.[f.id])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
