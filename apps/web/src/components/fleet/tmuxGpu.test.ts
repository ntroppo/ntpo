import { expect, it } from "vite-plus/test";
import { lastGpuTable } from "./tmuxGpu";
const sample =
  "Mon Dec 14 22:02:36 2026\n+-------------------------------------------------+\n| NVIDIA-SMI 535.104.05     Driver Version: 535 |\n";
const gpu =
  "|   0  NVIDIA A100-SXM4-80GB          On  | 00000000:0B:00.0 Off | 0 |\n| N/A   39C   P0  65W / 400W |      4MiB / 81920MiB |      0%      Default |\n";
it("uses just the most recent complete GPU rows with their original timestamp", () => {
  const info = lastGpuTable(sample + gpu + sample + gpu + gpu.replace(" 0 ", " 1 "));
  expect(info?.date).toBe("Mon Dec 14 22:02:36 2026");
  expect(info?.cards).toHaveLength(2);
  expect(info?.cards[1]).toMatchObject({
    index: "1",
    model: "NVIDIA A100-SXM4-80GB",
    used: "4",
    total: "81920",
    load: "0",
  });
  expect(lastGpuTable(sample + gpu + sample)).toBeNull();
  expect(lastGpuTable("Singularity> nvidia-smi")).toBeNull();
});
