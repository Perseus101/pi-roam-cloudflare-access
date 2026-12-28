// The sign-in page's checked-in rendering.

import assert from "node:assert/strict";
import { it } from "node:test";
import { render } from "../scripts/render.ts";
import { ELANOR_CSS, MARKUP } from "../sign-in-page.generated.ts";

it("the generated sign-in page is what its component renders (else: npm run render)", async () => {
	assert.deepEqual({ markup: MARKUP, css: ELANOR_CSS }, await render());
});
