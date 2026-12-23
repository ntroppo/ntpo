import { assert, it } from "@effect/vitest";
import { isSameOriginRendererNavigation } from "./rendererNavigation.ts";

it("rejects renderer navigations whose origin only serializes as null", () => {
  for (const applicationUrl of ["ntpo://app/", "ntpo-dev://app/"]) {
    assert.isTrue(
      isSameOriginRendererNavigation({
        applicationUrl,
        navigationUrl: `${applicationUrl}threads?id=1#latest`,
      }),
      applicationUrl,
    );
  }
  for (const navigationUrl of [
    "ntpo://other/",
    "ntpo://app.example/",
    "ntpo://app:8080/",
    "ntpo://user@other/",
    "ntpo:app",
    "ntpo-dev://app/",
    "file:///etc/passwd",
    "data:text/html,<p>hi</p>",
    "javascript:alert(1)",
    "about:blank",
    "blob:ntpo://app/0b5e2c4a",
  ]) {
    assert.isFalse(
      isSameOriginRendererNavigation({
        applicationUrl: "ntpo://app/",
        navigationUrl,
      }),
      navigationUrl,
    );
  }
  assert.isFalse(
    isSameOriginRendererNavigation({
      applicationUrl: "data:text/html,app",
      navigationUrl: "data:text/html,other",
    }),
  );
});
