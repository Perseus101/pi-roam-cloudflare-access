// The plugin's lines in the server's log, as Pi Roam writes its own (`reportError`, `reportWarning`): the time first.
// Pi Roam has none for plain information. No emails or tokens.

/** Starts each of the plugin's lines, after the time. */
export const LOG_TAG = "[Cloudflare Access]";

/** Logs `what` happened. A failure goes to `reportError`. */
export function log(what: string): void {
	console.log(`${new Date().toISOString()} ${LOG_TAG} ${what}`);
}
