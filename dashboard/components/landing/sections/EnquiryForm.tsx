'use client';

import { contactEmail } from '../content';
import pages from '../pages.module.css';

export function EnquiryForm({
  fields,
  options,
  submitLabel,
}: {
  fields: readonly string[];
  options?: { label: string; values: readonly string[] };
  submitLabel: string;
}) {
  return (
    <form
      className={pages.form}
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      {fields.map((field) => {
        const id = field.toLowerCase().replace(/[^a-z]+/g, '-');
        if (options && field === options.label) {
          return (
            <label key={field} htmlFor={id}>
              {field}
              <select id={id} name={id} defaultValue={options.values[0]}>
                {options.values.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          );
        }
        if (field === 'Message') {
          return (
            <label key={field} htmlFor={id}>
              {field}
              <textarea id={id} name={id} />
            </label>
          );
        }
        return (
          <label key={field} htmlFor={id}>
            {field}
            <input id={id} name={id} type="text" autoComplete="off" />
          </label>
        );
      })}
      <button type="submit" disabled={contactEmail == null}>
        {submitLabel}
      </button>
      {contactEmail == null ? (
        <p className={pages.note}>The enquiry address is not published yet.</p>
      ) : null}
    </form>
  );
}
