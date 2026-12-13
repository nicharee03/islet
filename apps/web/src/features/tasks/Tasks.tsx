import { useEffect, useId, useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { useAuth } from '../auth/authContext'
import { formatDue, toLocalInput } from '../../shared/due'
import tasks from './Tasks.module.css'

type Task = Schemas['Task']
type Kind = 'none' | 'date' | 'time'

const kindOf = (task?: Task): Kind =>
  task?.due_date ? 'date' : task?.due_at ? 'time' : 'none'

/** The fields of a Task form, turned into an API body. Unused due fields are cleared. */
function readTask(form: FormData) {
  const kind = text(form, 'kind')
  return {
    title: text(form, 'title'),
    due_date: kind === 'date' ? text(form, 'due_date') || null : null,
    due_at: kind === 'time' ? text(form, 'due_at') || null : null,
  }
}

function TaskFields({
  task,
  errors,
}: {
  task?: Task
  errors: Record<string, string[]>
}) {
  const id = useId()
  const [kind, setKind] = useState<Kind>(kindOf(task))
  return (
    <>
      <Field
        label="Task"
        name="title"
        maxLength={200}
        defaultValue={task?.title}
        errors={errors.title}
      />
      <div className={styles.field}>
        <label htmlFor={`${id}-kind`}>Due</label>
        <select
          id={`${id}-kind`}
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
        >
          <option value="none">No due date</option>
          <option value="date">On a date</option>
          <option value="time">At a time</option>
        </select>
      </div>
      {kind === 'date' && (
        <Field
          label="Due date"
          name="due_date"
          type="date"
          defaultValue={task?.due_date ?? ''}
          errors={errors.due_date}
        />
      )}
      {kind === 'time' && (
        <Field
          label="Due at"
          name="due_at"
          type="datetime-local"
          defaultValue={task?.due_at ? toLocalInput(task.due_at) : ''}
          errors={errors.due_at}
        />
      )}
    </>
  )
}

/** An Item's Tasks: add, edit, complete and delete. Times are in the user's time zone. */
export function Tasks({ item }: { item: number }) {
  const timeZone = useAuth().user?.time_zone ?? 'UTC'
  const [list, setList] = useState<Task[] | 'error' | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [added, setAdded] = useState(0) // remounts the new-Task form to clear it
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/tasks/', { params: { query: { item } } })
      .then(({ data }) => data ?? 'error')
      .catch(() => 'error' as const)
      .then((result) => {
        if (!cancelled) setList(result)
      })
    return () => {
      cancelled = true
    }
  }, [item])

  const replace = (task: Task) =>
    Array.isArray(list) &&
    setList(list.map((t) => (t.id === task.id ? task : t)))

  const add = useSubmit(async (form) => {
    const result = await api.POST('/api/tasks/', {
      body: { item, ...readTask(form) },
    })
    if (result.data && Array.isArray(list)) {
      setList([...list, result.data])
      setAdded(added + 1)
    }
    return result
  })

  const edit = useSubmit(async (form) => {
    const result = await api.PATCH('/api/tasks/{id}/', {
      params: { path: { id: Number(form.get('id')) } },
      body: readTask(form),
    })
    if (result.data) {
      replace(result.data)
      setEditing(null)
    }
    return result
  })

  async function complete(task: Task, completed: boolean) {
    const { data } = await api.PATCH('/api/tasks/{id}/', {
      params: { path: { id: task.id } },
      body: { completed },
    })
    setFailed(!data)
    if (data) replace(data)
  }

  async function remove(id: number) {
    const { response } = await api.DELETE('/api/tasks/{id}/', {
      params: { path: { id } },
    })
    setFailed(!response.ok)
    if (response.ok && Array.isArray(list))
      setList(list.filter((t) => t.id !== id))
  }

  if (list === null) return <p role="status">Loading Tasks…</p>
  if (list === 'error')
    return <p role="alert">Tasks couldn&apos;t be loaded.</p>

  return (
    <section aria-labelledby="tasks-heading">
      <h3 id="tasks-heading">Tasks</h3>
      {failed && (
        <p role="alert" className={styles.errors}>
          Something went wrong. Please try again.
        </p>
      )}
      {list.length === 0 && <p className={styles.muted}>No Tasks yet.</p>}
      <ul className={tasks.list} aria-label="Tasks">
        {list.map((task) =>
          editing === task.id ? (
            <li key={task.id}>
              <form className={styles.form} onSubmit={edit.onSubmit} noValidate>
                <FormErrors
                  errors={edit.errors.form ?? edit.errors.non_field_errors}
                />
                <input type="hidden" name="id" value={task.id} />
                <TaskFields task={task} errors={edit.errors} />
                <div className={styles.links}>
                  <button className={styles.button} disabled={edit.pending}>
                    Save Task
                  </button>
                  <button type="button" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            </li>
          ) : (
            <li key={task.id} className={tasks.task}>
              <label className={task.completed_at ? tasks.done : undefined}>
                <input
                  type="checkbox"
                  checked={task.completed_at !== null}
                  onChange={(e) => complete(task, e.target.checked)}
                />{' '}
                {task.title}
              </label>
              {formatDue(task, timeZone) && (
                <span className={styles.muted}>
                  {' '}
                  · {formatDue(task, timeZone)}
                </span>
              )}
              <div className={styles.links}>
                <button type="button" onClick={() => setEditing(task.id)}>
                  Edit {task.title}
                </button>
                <button type="button" onClick={() => remove(task.id)}>
                  Delete {task.title}
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
      <form
        key={added}
        className={styles.form}
        onSubmit={add.onSubmit}
        noValidate
        aria-label="New Task"
      >
        <FormErrors errors={add.errors.form ?? add.errors.non_field_errors} />
        <TaskFields errors={add.errors} />
        <button className={styles.button} disabled={add.pending}>
          Add Task
        </button>
      </form>
    </section>
  )
}
