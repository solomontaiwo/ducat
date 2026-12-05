// A request that never got an answer: no connection, a captive portal, a
// dropped mobile signal or a timeout. `navigator.onLine` stays true in most of
// these cases, so callers check the failure itself.

// What browsers say when fetch itself fails (Chrome, Safari, Firefox, React Native).
const FETCH_FAILURE = /failed to fetch|load failed|networkerror|network connection was lost|network request failed/i;

/**
 * For the error object supabase-js returns instead of throwing: it has no
 * code and its message is `<name>: <message>` of the fetch failure. Only fetch
 * rejections end up there, so a TypeError or abort is a transport failure.
 */
export const looksLikeNetworkFailure = (message) => {
  const text = String(message || "");
  return FETCH_FAILURE.test(text) || /^(TypeError|FetchError|AbortError|TimeoutError):/.test(text);
};

/** True when `error` means the server could not be reached (see toDataError). */
export const isNetworkFailure = (error) => Boolean(error) && (
  error.code === "unavailable"
  // A thrown error is any bug as well: only the browser's fetch messages count.
  || (error instanceof TypeError && FETCH_FAILURE.test(error.message || ""))
  || error.name === "TimeoutError"
);
