// Renders the sign-in page (`../sign-in-page.tsx`) with the installed Elanor: its markup, and the rules of Elanor's
// stylesheet that its classes use. `npm run render` runs `write-page.ts`, which writes them down.

import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Node loads TypeScript, but no JSX.
registerHooks({
	load(url, context, next) {
		if (!url.endsWith(".tsx")) return next(url, context);
		const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", jsx: "automatic" });
		return { format: "module", source: code, shortCircuit: true };
	},
});

export async function render(): Promise<{ readonly markup: string; readonly css: string }> {
	const { SignInPage } = await import("../sign-in-page.tsx");
	const markup = renderToStaticMarkup(createElement(SignInPage));
	const classes = new Set([...markup.matchAll(/class="([^"]*)"/g)].flatMap(([, names = ""]) => names.split(" ")));
	const sheet = await readFile(
		fileURLToPath(import.meta.resolve("@earendil-works/elanor-react/elanor.min.css")),
		"utf8",
	);
	return { markup, css: rulesOf(sheet, [...classes]) };
}

/** The rules of the minified `css` whose selector names one of `classes`, within their `@layer`s and `@media`s. */
function rulesOf(css: string, classes: readonly string[]): string {
	let kept = "";
	for (let at = 0; at < css.length; ) {
		const open = css.indexOf("{", at);
		if (open === -1) break;
		let end = open + 1;
		for (let depth = 1; depth > 0; end++) {
			if (end >= css.length) throw new Error("render: unbalanced braces in Elanor's stylesheet");
			if (css[end] === "{") depth++;
			else if (css[end] === "}") depth--;
		}
		// Past any statement (`@layer a,b;`) before the rule.
		const head = css.slice(at, open).split(";").at(-1) ?? "";
		const body = css.slice(open + 1, end - 1);
		if (/^@(layer|media|supports)/.test(head)) {
			const inner = rulesOf(body, classes);
			if (inner !== "") kept += `${head}{${inner}}`;
		} else if (classes.some((name) => head.includes(`.${name}`))) kept += `${head}{${body}}`;
		at = end;
	}
	return kept;
}
