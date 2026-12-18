import { test } from "node:test";
import assert from "node:assert/strict";
import { tidyPath } from "../lib/paths.mjs";

test("typed and pasted addresses are tidied to the real page", () => {
  assert.equal(tidyPath("/Contact"), "/contact");
  assert.equal(tidyPath("/contact."), "/contact");
  assert.equal(tidyPath("/About)"), "/about");
  assert.equal(tidyPath("/contact, "), "/contact");
  assert.equal(tidyPath("/ivf-blog/"), "/ivf-blog");
  assert.equal(tidyPath("/"), "/");
  for (const path of ["/Contact.", "/article/IVF-cost)"]) assert.equal(tidyPath(tidyPath(path)), tidyPath(path));
});
