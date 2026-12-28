// Stages the plugin the way Pi Roam installs it: its sources and runtime dependencies, without its dev dependencies.
//
// `npm install` puts Pi Roam in this repository's own `node_modules`. Pi Roam 1.12.0's plugin build refuses a built-in's
// contract (`/v1/server/sign-in`) found there ("outside the plugin's root"), since it lies under the plugin's folder.
// From a copy elsewhere, the same import resolves to the running Pi Roam, as in production.

import { cp, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";

export interface StagedPlugin {
	readonly dir: string;
	remove(): Promise<void>;
}

interface Lockfile {
	readonly packages: Readonly<Record<string, { readonly dev?: boolean; readonly peer?: boolean }>>;
}

/** Copies the plugin in `root` to a temporary folder, with only the runtime packages its lockfile names. */
export async function stagePlugin(root: string): Promise<StagedPlugin> {
	const parent = await realpath(await mkdtemp(join(tmpdir(), "cloudflare-access-test-")));
	const remove = () => rm(parent, { recursive: true, force: true });
	try {
		const dir = join(parent, basename(root));
		const skipped = new Set(["node_modules", ".git", "test"]);
		await cp(root, dir, { recursive: true, filter: (source) => !skipped.has(relative(root, source)) });
		const lock: Lockfile = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
		for (const [path, entry] of Object.entries(lock.packages)) {
			if (path === "" || entry.dev === true || entry.peer === true) continue;
			await cp(join(root, path), join(dir, path), { recursive: true });
		}
		return { dir, remove };
	} catch (error) {
		await remove();
		throw error;
	}
}
