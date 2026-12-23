import "~/index.css";
import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../test/render";
import { CreationFolder } from "./CreationFolder";

vi.mock("~/state/filesystem", () => ({
  useFilesystemReadAccess: () => ({ canReadFiles: true }),
  filesystemEnvironment: {
    browse: ({ input }: { input: { partialPath: string } }) => input.partialPath,
  },
}));
vi.mock("~/state/query", async (original) => ({
  ...(await original<typeof import("~/state/query")>()),
  useEnvironmentQuery: (path: string) => {
    const parentPath = path === "~/" ? "/work" : path.slice(0, -1);
    const names = parentPath === "/work" ? [".cache", "Reports", "Data", "project"] : ["results"];
    return {
      data: {
        parentPath,
        entries: names.map((name) => ({ name, fullPath: parentPath + "/" + name })),
      },
      error: path.includes("missing") ? "No such folder" : null,
      isPending: false,
      refresh: vi.fn(),
    };
  },
}));

const button = (name: string) => page.getByRole("button", { name, exact: true });
const pathField = () => page.getByRole("textbox", { name: "Folder path" });
const picker = (onPick: (path: string) => void) => (
  <CreationFolder
    machine="SSH · compute"
    environmentId={EnvironmentId.make("compute")}
    onPick={onPick}
  />
);

it("resolves a typed subfolder on the selected computer and can recover after a failed jump", async () => {
  const pick = vi.fn();
  await using _screen = await render(picker(pick));
  await button("Browse").click();
  await pathField().fill("Data");
  await userEvent.keyboard("{Enter}");
  await expect.element(pathField()).toHaveValue("/work/Data");
  await pathField().fill("missing");
  await button("Go").click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("No such folder");
  await expect.element(button("Use this folder")).toBeDisabled();
  await button("Back").click();
  await button("Use this folder").click();
  expect(pick).toHaveBeenCalledExactlyOnceWith("/work/Data");
});

it("keeps the path unconfirmed while the IME consumes Enter", async () => {
  await using _screen = await render(picker(vi.fn()));
  await button("Browse").click();
  await pathField().fill("/work/분석");
  const event = new KeyboardEvent("keydown", {
    key: "Enter",
    keyCode: 229,
    bubbles: true,
    cancelable: true,
  });
  await act(() => pathField().element().dispatchEvent(event));
  expect(event.defaultPrevented).toBe(false);
  await expect.element(button("Use this folder")).toBeDisabled();
});

it("only opens a unique search result with Enter and never picks the parent while filtering", async () => {
  const pick = vi.fn();
  await using _screen = await render(picker(pick));
  await button("Browse").click();
  const filter = page.getByRole("searchbox", { name: "Filter folders" });
  await filter.fill("e");
  await expect.element(button("Use this folder")).toBeDisabled();
  await userEvent.keyboard("{Enter}");
  await expect.element(pathField()).toHaveValue("~/");
  await filter.fill("rep");
  await userEvent.keyboard("{Enter}");
  await expect.element(pathField()).toHaveValue("/work/Reports");
  await expect.element(filter).toHaveValue("");
  expect(pick).not.toHaveBeenCalled();
  await button("Use this folder").click();
  expect(pick).toHaveBeenCalledExactlyOnceWith("/work/Reports");
});

it("flags a generated folder name already in use and clears the warning in another parent", async () => {
  const pick = vi.fn();
  await using _screen = await render(
    <CreationFolder
      machine="Local"
      environmentId={EnvironmentId.make("local")}
      projectName="분석"
      onPick={pick}
    />,
  );
  await button("Browse").click();
  await expect.element(page.getByText("/work/project", { exact: true })).toBeVisible();
  const warning = page.getByText(/A folder with this name already exists/);
  await expect.element(warning).toBeVisible();
  await button("Data").click();
  await expect.element(warning).not.toBeInTheDocument();
  await expect.element(page.getByText("/work/Data/project", { exact: true })).toBeVisible();
  await button("Use this folder").click();
  expect(pick).toHaveBeenCalledExactlyOnceWith("/work/Data");
});

it("filters visible folders in place, reveals hidden matches on request and clears the filter on navigation", async () => {
  const pick = vi.fn();
  await using _screen = await render(picker(pick));
  await button("Browse").click();
  const filter = page.getByRole("searchbox", { name: "Filter folders" });
  await filter.fill("CACHE");
  expect(button(".cache").query()).toBeNull();
  expect(button("Reports").query()).toBeNull();
  await page.getByRole("checkbox", { name: "Show hidden folders" }).click();
  await button(".cache").click();
  await expect.element(filter).toHaveValue("");
  await expect.element(button("results")).toBeVisible();
  await button("Use this folder").click();
  expect(pick).toHaveBeenCalledExactlyOnceWith("/work/.cache");
});
