// `npm run render`: writes `sign-in-page.generated.ts`.

import { writeFile } from "node:fs/promises";
import { render } from "./render.ts";

const { markup, css } = await render();
await writeFile(
	new URL("../sign-in-page.generated.ts", import.meta.url),
	`// Rendered from sign-in-page.tsx by \`npm run render\`: not edited by hand.

export const MARKUP =
	${JSON.stringify(markup)};

export const ELANOR_CSS =
	${JSON.stringify(css)};
`,
);
