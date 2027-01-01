import type { SkillSourceEntry } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { FolderIcon } from "~/components/solar";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { isInstallable, type useSkillInstall } from "./useSkillInstall";

type Flow = ReturnType<typeof useSkillInstall>;

function useFailureText() {
  const gt = useGT();
  return (reason: string) => {
    switch (reason) {
      case "invalid-source":
        return gt("Enter a GitHub address or a folder path.");
      case "not-found":
        return gt("Nothing was found there. Check the address, and that the repository is public.");
      case "offline":
        return gt("Could not reach GitHub. Check the internet connection and try again.");
      case "git-missing":
        return gt("Git is not installed on that computer. Install it and try again.");
      case "no-skills":
        return gt("There is no skill there. A skill is a folder with a SKILL.md file.");
      case "too-large":
        return gt("The skill is too large to install.");
      case "changed":
        return gt("The skills changed in the meantime. Close this and start again.");
      default:
        return gt("The skill could not be read or installed. Try again.");
    }
  };
}

export function SkillInstallDialog({
  flow,
  computer,
  pickFolder,
}: {
  readonly flow: Flow;
  readonly computer: string;
  /** Present when the folder picker shows the computer that runs the skills. */
  readonly pickFolder: (() => Promise<string | null>) | null;
}) {
  const gt = useGT();
  const failureText = useFailureText();
  const { state } = flow;
  if (!state) return null;
  const { contents, updating } = state;
  const reading = updating !== null && !contents;
  const failure = state.failure ? (
    <p role="alert" className="text-sm text-destructive-foreground">
      {failureText(state.failure)}
    </p>
  ) : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) flow.close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{updating ? gt("Update skill") : gt("Add skill")}</DialogTitle>
          {updating && contents ? (
            <DialogDescription>
              {gt("Changes you made to this skill's files yourself are replaced.")}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {contents ? (
          <SkillChoice
            key={contents.revision ?? contents.source}
            flow={flow}
            skills={contents.skills}
            truncated={contents.truncated}
            failure={failure}
          />
        ) : reading ? (
          <DialogPanel>
            {failure ?? (
              <p role="status" className="text-sm text-muted-foreground">
                {gt("Reading the new version…")}
              </p>
            )}
          </DialogPanel>
        ) : (
          <SourceForm flow={flow} computer={computer} pickFolder={pickFolder} failure={failure} />
        )}
      </DialogPopup>
    </Dialog>
  );
}

function SourceForm({
  flow,
  computer,
  pickFolder,
  failure,
}: {
  readonly flow: Flow;
  readonly computer: string;
  readonly pickFolder: (() => Promise<string | null>) | null;
  readonly failure: React.ReactNode;
}) {
  const gt = useGT();
  const [address, setAddress] = useState("");
  const pending = flow.state?.pending === true;
  return (
    <DialogPanel>
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (address.trim() && !pending) void flow.inspect(address);
        }}
      >
        <label htmlFor="skill-address" className="text-sm font-medium">
          {pickFolder
            ? gt("GitHub address")
            : gt("GitHub address, or a folder path on {computer}", { computer })}
        </label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <Input
              id="skill-address"
              autoFocus
              placeholder="github.com/anthropics/skills"
              value={address}
              disabled={pending}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={pending || address.trim() === ""}>
            {pending ? gt("Loading…") : gt("Load", { $context: "Read the skills at an address" })}
          </Button>
        </div>
        {failure}
      </form>
      {pickFolder ? (
        <div className="grid">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() =>
              void pickFolder().then((folder) => {
                if (folder) void flow.inspect(folder);
              })
            }
          >
            <FolderIcon aria-hidden />
            {gt("Add from a folder on this computer")}
          </Button>
        </div>
      ) : null}
    </DialogPanel>
  );
}

function SkillChoice({
  flow,
  skills,
  truncated,
  failure,
}: {
  readonly flow: Flow;
  readonly skills: ReadonlyArray<SkillSourceEntry>;
  readonly truncated: boolean;
  readonly failure: React.ReactNode;
}) {
  const gt = useGT();
  const only = skills.length === 1 ? skills[0] : undefined;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(only && isInstallable(only) ? [only.path] : []),
  );
  const pending = flow.state?.pending === true;
  const updating = flow.state?.updating != null;
  const choose = (path: string, checked: boolean) => {
    const next = new Set(chosen);
    if (checked) next.add(path);
    else next.delete(path);
    setChosen(next);
  };
  const action = updating
    ? pending
      ? gt("Updating…")
      : gt("Update")
    : pending
      ? gt("Installing…")
      : !only && chosen.size > 0
        ? gt("Install {count}", { count: chosen.size })
        : gt("Install");
  return (
    <>
      <DialogPanel>
        {only ? (
          <SingleSkill skill={only} />
        ) : (
          <ul className="divide-y divide-border/50">
            {skills.map((skill) => (
              <li key={skill.path} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <Checkbox
                  aria-label={skill.displayName}
                  checked={chosen.has(skill.path)}
                  disabled={pending || !isInstallable(skill)}
                  onCheckedChange={(checked) => choose(skill.path, checked === true)}
                />
                <div className="min-w-0 flex-1 space-y-1 text-xs">
                  <h3 className="text-sm font-medium break-words">{skill.displayName}</h3>
                  {skill.description ? (
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {skill.description}
                    </p>
                  ) : null}
                  <SkillStatus skill={skill} />
                  <SkillFiles skill={skill} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {truncated ? (
          <p className="pt-3 text-xs text-muted-foreground">
            {gt(
              "Only the first {count} skills are shown. Enter the address of one folder to see it.",
              {
                count: skills.length,
              },
            )}
          </p>
        ) : null}
        {failure ? <div className="pt-3">{failure}</div> : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={flow.close}>
          {gt("Cancel")}
        </Button>
        <Button
          disabled={pending || chosen.size === 0}
          onClick={() => void flow.install([...chosen])}
        >
          {action}
        </Button>
      </DialogFooter>
    </>
  );
}

function SingleSkill({ skill }: { readonly skill: SkillSourceEntry }) {
  const gt = useGT();
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm [&_dt]:text-muted-foreground">
      <dt>{gt("Name")}</dt>
      <dd className="break-words">{skill.displayName}</dd>
      {skill.description ? (
        <>
          <dt>{gt("What it does")}</dt>
          <dd className="line-clamp-4">{skill.description}</dd>
        </>
      ) : null}
      <dt>{gt("What is in it")}</dt>
      <dd className="space-y-1">
        <SkillFiles skill={skill} />
        <SkillStatus skill={skill} />
      </dd>
    </dl>
  );
}

function SkillStatus({ skill }: { readonly skill: SkillSourceEntry }) {
  const gt = useGT();
  const text = {
    new: null,
    update: null,
    installed: gt("Already installed."),
    taken: gt("You already have another skill with this name. Delete that one first."),
    blocked: gt("Cannot be installed: it contains linked files or too many files."),
  }[skill.status];
  return text ? <p className="text-xs text-foreground">{text}</p> : null;
}

function SkillFiles({ skill }: { readonly skill: SkillSourceEntry }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const { document, executable, other } = skill.counts;
  const total = document + executable + other;
  const parts = [
    document > 0
      ? gt("{count, plural, one {# document} other {# documents}}", { count: document })
      : null,
    executable > 0
      ? gt("{count, plural, one {# program} other {# programs}}", { count: executable })
      : null,
    other > 0
      ? gt("{count, plural, one {# other file} other {# other files}}", { count: other })
      : null,
  ].filter((part) => part !== null);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-x-2">
        <span>{parts.join(", ")}</span>
        <button
          type="button"
          aria-expanded={open}
          className="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={() => setOpen(!open)}
        >
          {open ? gt("Hide files") : gt("Show files")}
        </button>
      </p>
      {open ? (
        <div className="space-y-2 rounded-md bg-muted/50 p-3 text-xs">
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {skill.files.map((file) => (
              <li key={file.path} className="flex items-baseline gap-3">
                <code className="min-w-0 flex-1 break-all">{file.path}</code>
                {file.kind === "executable" ? (
                  <span className="shrink-0 text-muted-foreground">{gt("Program")}</span>
                ) : null}
              </li>
            ))}
          </ul>
          {total > skill.files.length ? (
            <p>{gt("and {count} more files", { count: total - skill.files.length })}</p>
          ) : null}
          {skill.url ? (
            <a
              href={skill.url}
              target="_blank"
              rel="noreferrer"
              className="inline-block underline underline-offset-4"
            >
              {gt("Read them on GitHub")}
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
