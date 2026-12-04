// Teacher mode is hidden unless VITE_SHOW_TEACHER is exactly "true".
// Set at build time (Vite inlines it), so switching it on is an env change
// and a rebuild, not a code change. The bot still supports teacher mode.
export const SHOW_TEACHER = import.meta.env.VITE_SHOW_TEACHER === "true";
