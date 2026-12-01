import { MAX_TAG_LENGTH, describeTagLimit } from "@/lib/card-tag";

export interface TagFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  suggestions?: string[];
  disabled?: boolean;
}

/**
 * Label-plus-input primitive for the optional lesson tag. A plain text input is
 * the baseline; the datalist of the user's existing tags is a progressive
 * enhancement (native autocomplete). `Field` stays textarea-only by contract.
 *
 * `maxLength` makes the browser drop keystrokes silently, so the hint under the
 * input says how close the cap is and, once it is reached, why typing stopped.
 * Only that sentence sits in the live region: announcing the counter on every
 * keystroke would drown a screen reader.
 */
export function TagField({ id, value, onChange, suggestions = [], disabled }: TagFieldProps) {
  const listId = `${id}-suggestions`;
  const hintId = `${id}-hint`;
  const limit = describeTagLimit(value);
  return (
    <div>
      <label htmlFor={id} className="text-meta text-foreground mb-1 block">
        Lesson tag (optional)
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        maxLength={MAX_TAG_LENGTH}
        aria-describedby={hintId}
        list={listId}
        disabled={disabled}
        className="border-input bg-background text-foreground placeholder:text-muted-foreground focus:border-ring w-full rounded-lg border px-3 py-2 text-sm focus:outline-none disabled:opacity-50"
      />
      <p id={hintId} className={`text-meta mt-1 ${limit.atLimit ? "text-foreground" : "text-muted-foreground"}`}>
        {limit.counter}
        <span aria-live="polite">{limit.message ? ` — ${limit.message}` : ""}</span>
      </p>
      <datalist id={listId}>
        {suggestions.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
    </div>
  );
}
