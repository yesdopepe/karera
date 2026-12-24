import { startTransition, type FormEvent } from "react";

/**
 * React clears a form after its action runs, also when the action reports an
 * error. That unticks consent boxes and shows the first option of a select.
 * Keep `action` on the form too: it covers a submit before the page is ready.
 */
export function submitKeepingFields(run: (form: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => run(form));
  };
}
