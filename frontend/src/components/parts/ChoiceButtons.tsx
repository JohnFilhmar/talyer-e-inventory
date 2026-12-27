import React from 'react';

interface ChoiceButtonsProps<Value extends string> {
  /** The question, read out with the choices. */
  label: string;
  /** Each value and the words on its button. */
  options: Readonly<Record<Value, string>>;
  value: Value | null;
  onChange: (value: Value) => void;
}

/** One answer out of a few, as buttons big enough to tap with a customer waiting. */
export function ChoiceButtons<Value extends string>({ label, options, value, onChange }: ChoiceButtonsProps<Value>) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.entries(options) as [Value, string][]).map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={`min-h-11 rounded-md border-2 px-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-yellow-400 ${
              value === key
                ? 'border-black bg-yellow-400 text-black'
                : 'border-gray-300 bg-white text-gray-900 hover:border-black dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100'
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default ChoiceButtons;
