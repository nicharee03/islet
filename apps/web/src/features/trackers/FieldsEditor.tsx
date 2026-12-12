import { useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import { fieldErrors } from '../../shared/api/errors'
import styles from '../../shared/forms/Form.module.css'
import { FormErrors } from '../../shared/forms/FormParts'
import editor from './StagesEditor.module.css'

type FieldDef = Schemas['Field']
type FieldType = FieldDef['type']

const TYPES: Record<FieldType, string> = {
  text: 'Text',
  long_text: 'Long text',
  number: 'Number',
  money: 'Money',
  date: 'Date',
  link: 'Link',
  single_choice: 'Single choice',
  multiple_choice: 'Multiple choice',
}
const isChoice = (type: FieldType) =>
  type === 'single_choice' || type === 'multiple_choice'

/** Add, rename and delete a Tracker's Fields. A Field's type never changes. */
export function FieldsEditor({
  tracker,
  fields,
  onChange,
}: {
  tracker: number
  fields: FieldDef[]
  onChange: (fields: FieldDef[]) => void
}) {
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [name, setName] = useState('')
  const [type, setType] = useState<FieldType>('text')
  const [choices, setChoices] = useState('')

  async function run<T>(
    request: Promise<{ data?: T; error?: unknown; response: Response }>,
  ): Promise<T | true | undefined> {
    setErrors({})
    try {
      const result = await request
      if (!result.response.ok) setErrors(fieldErrors(result.error))
      return result.response.ok ? (result.data ?? true) : undefined
    } catch {
      setErrors(fieldErrors(null))
    }
  }

  async function rename(field: FieldDef, newName: string) {
    if (newName === field.name) return
    const data = await run(
      api.PATCH('/api/fields/{id}/', {
        params: { path: { id: field.id } },
        body: { name: newName },
      }),
    )
    if (data && data !== true)
      onChange(fields.map((f) => (f.id === field.id ? data : f)))
  }

  async function add() {
    const data = await run(
      api.POST('/api/trackers/{id}/fields/', {
        params: { path: { id: tracker } },
        body: {
          name: name.trim(),
          type,
          choices: isChoice(type)
            ? choices
                .split('\n')
                .map((c) => c.trim())
                .filter(Boolean)
            : [],
        },
      }),
    )
    if (data && data !== true) {
      onChange([...fields, data])
      setName('')
      setChoices('')
    }
  }

  async function remove(field: FieldDef) {
    if (
      !window.confirm(
        `Delete the ${field.name} Field? Its values are removed from every Item.`,
      )
    )
      return
    const ok = await run(
      api.DELETE('/api/fields/{id}/', { params: { path: { id: field.id } } }),
    )
    if (ok) onChange(fields.filter((f) => f.id !== field.id))
  }

  return (
    <section aria-labelledby="fields-heading">
      <h3 id="fields-heading">Fields</h3>
      <FormErrors
        errors={errors.form ?? errors.name ?? errors.type ?? errors.choices}
      />
      <ul className={editor.list} aria-label="Fields">
        {fields.map((field) => (
          <li key={field.id} className={editor.stage}>
            <input
              aria-label={`Name of ${field.name}`}
              defaultValue={field.name}
              maxLength={50}
              onBlur={(e) => rename(field, e.target.value.trim())}
            />
            <span className={styles.muted}>
              {TYPES[field.type]}
              {isChoice(field.type) && `: ${field.choices.join(', ')}`}
            </span>
            <button type="button" onClick={() => remove(field)}>
              Delete {field.name}
            </button>
          </li>
        ))}
      </ul>
      <div className={editor.add} role="group" aria-label="New Field">
        <label>
          Name{' '}
          <input
            value={name}
            maxLength={50}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Type{' '}
          <select
            value={type}
            onChange={(e) => setType(e.target.value as FieldType)}
          >
            {Object.entries(TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {isChoice(type) && (
          <label>
            Choices, one per line{' '}
            <textarea
              rows={3}
              value={choices}
              onChange={(e) => setChoices(e.target.value)}
            />
          </label>
        )}
        <button type="button" disabled={!name.trim()} onClick={add}>
          Add Field
        </button>
      </div>
    </section>
  )
}
