import { NtpoWordmark } from "../NtpoWordmark";

export function WelcomeIdentity() {
  return (
    <div className="flex items-center gap-2" role="img" aria-label="ntpo">
      <NtpoWordmark className="size-6 shrink-0" aria-hidden />
      <span className="text-2xl font-medium tracking-tight">ntpo</span>
    </div>
  );
}
