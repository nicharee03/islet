import { useId } from 'react'
import type { Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'

import { fieldName as name } from './readValues'

type Money = { amount: string; currency: string }

/** An input suited to the Field's type, filled with its current value. */
export function FieldInput({
  field,
  value,
  errors,
}: {
  field: Schemas['Field']
  value: unknown
  errors?: string[]
}) {
  const id = useId()
  const described = {
    'aria-invalid': errors ? true : undefined,
    'aria-describedby': errors ? `${id}-errors` : undefined,
  }
  const errorList = errors && (
    <ul id={`${id}-errors`} className={styles.errors}>
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  )

  if (field.type === 'money' || field.type === 'multiple_choice') {
    const money = (value ?? {}) as Partial<Money>
    const chosen = Array.isArray(value) ? value : []
    return (
      <fieldset className={styles.field} {...described}>
        <legend>{field.name}</legend>
        {field.type === 'money' ? (
          <div className={styles.inline}>
            <label>
              Amount
              <input
                name={name(field, '-amount')}
                inputMode="decimal"
                defaultValue={money.amount ?? ''}
              />
            </label>
            <label>
              Currency
              <input
                name={name(field, '-currency')}
                maxLength={3}
                size={4}
                placeholder="GBP"
                defaultValue={money.currency ?? ''}
              />
            </label>
          </div>
        ) : (
          field.choices.map((choice) => (
            <label key={choice}>
              <input
                type="checkbox"
                name={name(field)}
                value={choice}
                defaultChecked={chosen.includes(choice)}
              />{' '}
              {choice}
            </label>
          ))
        )}
        {errorList}
      </fieldset>
    )
  }

  const props = {
    id,
    name: name(field),
    defaultValue: value == null ? '' : String(value),
    ...described,
  }
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{field.name}</label>
      {field.type === 'long_text' ? (
        <textarea rows={4} {...props} />
      ) : field.type === 'single_choice' ? (
        <select {...props}>
          <option value="">—</option>
          {field.choices.map((choice) => (
            <option key={choice}>{choice}</option>
          ))}
        </select>
      ) : (
        <input
          type={
            { number: 'number', date: 'date', link: 'url' }[
              field.type as string
            ] ?? 'text'
          }
          step={field.type === 'number' ? 'any' : undefined}
          {...props}
        />
      )}
      {errorList}
    </div>
  )
}
