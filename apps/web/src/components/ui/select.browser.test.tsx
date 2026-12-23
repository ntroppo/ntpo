import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { Select, SelectPopup, SelectTrigger, SelectValue } from "./select";

it("says an empty list is empty, below its trigger", async () => {
  await using screen = await render(
    <Select>
      <SelectTrigger aria-label="Device">
        <SelectValue placeholder="Choose" />
      </SelectTrigger>
      <SelectPopup>{[]}</SelectPopup>
    </Select>,
  );
  const trigger = screen.getByRole("combobox", { name: "Device" });
  await trigger.click();
  const text = page.getByText("Nothing to choose from");
  await expect.element(text).toBeVisible();
  expect(text.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    trigger.element().getBoundingClientRect().bottom,
  );
});
