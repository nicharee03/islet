import { useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import { fieldErrors } from '../../shared/api/errors'
import styles from '../../shared/forms/Form.module.css'
import { FormErrors } from '../../shared/forms/FormParts'
import editor from './StagesEditor.module.css'

type Stage = Schemas['Stage']
const MAX_STAGES = 8

/** Rename, add, reorder and delete a Tracker's Stages. */
export function StagesEditor({
  tracker,
  stages,
  itemCounts,
  onChange,
}: {
  tracker: number
  stages: Stage[]
  /** How many Items each Stage holds, by Stage ID. */
  itemCounts: Record<number, number>
  onChange: (stages: Stage[]) => void
}) {
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [deleting, setDeleting] = useState<number | null>(null)
  const [moveTo, setMoveTo] = useState<number | null>(null)
  const [newName, setNewName] = useState('')

  async function run(
    request: Promise<{ data?: unknown; error?: unknown; response: Response }>,
  ) {
    setErrors({})
    try {
      const result = await request
      if (!result.response.ok) setErrors(fieldErrors(result.error))
      return result.response.ok ? (result.data ?? true) : undefined
    } catch {
      setErrors(fieldErrors(null))
    }
  }

  async function rename(stage: Stage, name: string) {
    if (name === stage.name) return
    const data = (await run(
      api.PATCH('/api/stages/{id}/', {
        params: { path: { id: stage.id } },
        body: { name },
      }),
    )) as Stage | undefined
    if (data) onChange(stages.map((s) => (s.id === stage.id ? data : s)))
  }

  async function add() {
    const data = (await run(
      api.POST('/api/trackers/{id}/stages/', {
        params: { path: { id: tracker } },
        body: { name: newName },
      }),
    )) as Stage | undefined
    if (data) {
      onChange([...stages, data])
      setNewName('')
    }
  }

  async function swap(index: number, by: -1 | 1) {
    const order = stages.map((s) => s.id)
    ;[order[index], order[index + by]] = [order[index + by], order[index]]
    const data = (await run(
      api.POST('/api/trackers/{id}/stages/reorder/', {
        params: { path: { id: tracker } },
        body: { stages: order },
      }),
    )) as Stage[] | undefined
    if (data) onChange(data)
  }

  async function remove(stage: Stage) {
    const ok = await run(
      api.DELETE('/api/stages/{id}/', {
        params: {
          path: { id: stage.id },
          query: moveTo ? { move_to: moveTo } : {},
        },
      }),
    )
    if (ok) {
      setDeleting(null)
      onChange(
        stages
          .filter((s) => s.id !== stage.id)
          .map((s, position) => ({ ...s, position })),
      )
    }
  }

  return (
    <section aria-labelledby="stages-heading">
      <h3 id="stages-heading">Stages</h3>
      <FormErrors
        errors={errors.form ?? errors.name ?? errors.stage ?? errors.stages}
      />
      <ol className={editor.list} aria-label="Stages">
        {stages.map((stage, index) => {
          const count = itemCounts[stage.id] ?? 0
          return (
            <li key={stage.id} className={editor.stage}>
              <input
                aria-label={`Name of ${stage.name}`}
                defaultValue={stage.name}
                maxLength={50}
                onBlur={(e) => rename(stage, e.target.value.trim())}
              />
              <span className={styles.muted}>
                {count} {count === 1 ? 'Item' : 'Items'}
              </span>
              <button
                type="button"
                aria-label={`Move ${stage.name} up`}
                disabled={index === 0}
                onClick={() => swap(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${stage.name} down`}
                disabled={index === stages.length - 1}
                onClick={() => swap(index, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                disabled={stages.length === 1}
                onClick={() => {
                  setDeleting(stage.id)
                  setMoveTo(null)
                }}
              >
                Delete {stage.name}
              </button>
              {deleting === stage.id && (
                <div
                  className={editor.confirm}
                  role="group"
                  aria-label={`Delete ${stage.name}`}
                >
                  {count > 0 ? (
                    <label>
                      Move its {count} {count === 1 ? 'Item' : 'Items'} to{' '}
                      <select
                        value={moveTo ?? ''}
                        onChange={(e) =>
                          setMoveTo(Number(e.target.value) || null)
                        }
                      >
                        <option value="">Choose a Stage</option>
                        {stages
                          .filter((s) => s.id !== stage.id)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  ) : (
                    <p>It has no Items.</p>
                  )}
                  <button
                    type="button"
                    className={styles.button}
                    disabled={count > 0 && moveTo === null}
                    onClick={() => remove(stage)}
                  >
                    Confirm delete
                  </button>
                  <button type="button" onClick={() => setDeleting(null)}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <div className={editor.add}>
        <input
          aria-label="New Stage name"
          value={newName}
          maxLength={50}
          disabled={stages.length >= MAX_STAGES}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button
          type="button"
          disabled={stages.length >= MAX_STAGES || !newName.trim()}
          onClick={add}
        >
          Add Stage
        </button>
        {stages.length >= MAX_STAGES && (
          <span className={styles.muted}>
            A Tracker can have at most {MAX_STAGES} Stages.
          </span>
        )}
      </div>
    </section>
  )
}
