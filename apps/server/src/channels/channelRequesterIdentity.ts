import type { ChannelRequester } from "@ntpo/contracts";

export const sameRequester = (left: ChannelRequester, right: ChannelRequester) =>
  left.ownerId === right.ownerId && left.principalId === right.principalId;
