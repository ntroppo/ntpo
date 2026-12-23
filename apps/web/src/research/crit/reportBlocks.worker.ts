import { reportBlocks } from "@ntpo/shared/researchReportBlocks";

interface BlocksRequest {
  readonly id: number;
  readonly markdown: string;
}

self.addEventListener("message", (event: MessageEvent<BlocksRequest>) => {
  const { id, markdown } = event.data;
  try {
    self.postMessage({ id, ok: true, blocks: reportBlocks(markdown) }, { transfer: [] });
  } catch (error) {
    self.postMessage(
      { id, ok: false, message: error instanceof Error ? error.message : String(error) },
      { transfer: [] },
    );
  }
});
