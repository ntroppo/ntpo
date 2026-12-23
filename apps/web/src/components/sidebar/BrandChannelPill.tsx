import { BRAND_CHANNEL_LABEL, type BrandChannel } from "@ntpo/shared/brandChannels";

export function BrandChannelPill({ channel }: { channel: BrandChannel }) {
  const label = BRAND_CHANNEL_LABEL[channel];
  if (!label) return null;
  return (
    <span
      data-environment-identification="pill"
      className="inline-flex h-5 items-center rounded-full bg-channel-dev/10 px-1.5 text-2xs font-medium text-channel-dev"
    >
      {label}
    </span>
  );
}
