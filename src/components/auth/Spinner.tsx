import s from "./Auth.module.css";

/** An M3-style indeterminate spinner, 20px, in currentColor. */
export function Spinner() {
  return (
    <svg className={s.spin} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}
