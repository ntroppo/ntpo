import "~/index.css";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AlertDialog, AlertDialogHeader, AlertDialogTitle } from "./alert-dialog";
import { Dialog, DialogHeader, DialogTitle } from "./dialog";

it("aligns Dialog and AlertDialog headers consistently left on narrow viewports", async () => {
  await page.viewport(480, 640);
  await using _screen = await render(
    <div>
      <Dialog open>
        <DialogHeader>
          <DialogTitle>Edit bot profile</DialogTitle>
        </DialogHeader>
      </Dialog>
      <AlertDialog open>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete bot</AlertDialogTitle>
        </AlertDialogHeader>
      </AlertDialog>
    </div>,
  );
  const dialogHeader = document.querySelector('[data-slot="dialog-header"]')!;
  const alertHeader = document.querySelector('[data-slot="alert-dialog-header"]')!;
  expect(getComputedStyle(dialogHeader).textAlign).toBe("left");
  expect(getComputedStyle(alertHeader).textAlign).toBe("left");
});
