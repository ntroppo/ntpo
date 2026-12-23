import { useAtomValue } from "@effect/atom-react";
import {
  repositoryGroupingKeyOf,
  type EnvironmentId,
  type MemoryScope,
  type MemorySpaceId,
} from "@ntpo/contracts";
import { memoryProjectScope } from "@ntpo/client-runtime/memory-browsing";
import { useGT } from "gt-react";
import { useRef, useState } from "react";
import { useProjects } from "../../state/entities";
import { memoryEnvironment } from "../../state/memory";
import { useAtomCommand } from "../../state/use-atom-command";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { scopeId, useScopeTitle } from "./MemoryOverview";

/** Picks where a memory is kept. The scope is null while a project's shared key is looked up. */
export function MemoryPlacePicker({
  environmentId,
  memorySpaceId,
  scope,
  disabled = false,
  onChange,
}: {
  environmentId: EnvironmentId;
  memorySpaceId: MemorySpaceId;
  scope: MemoryScope | null;
  disabled?: boolean;
  onChange: (scope: MemoryScope | null) => void;
}) {
  const gt = useGT();
  const scopeTitle = useScopeTitle();
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const canLookUp = useAtomValue(memoryEnvironment.projectBindingGet.permissionAtom(environmentId));
  const lookUp = useAtomCommand(memoryEnvironment.projectBindingGet, { reportFailure: false });
  const [initial] = useState(scope);
  const [value, setValue] = useState(scope?.kind === "project" ? scopeId(scope) : "user");
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const saved = initial?.kind === "project" ? initial : null;
  async function choose(next: string) {
    const attempt = ++request.current;
    setValue(next);
    setError(null);
    if (next === "user") return onChange({ kind: "user" });
    if (saved && next === scopeId(saved)) return onChange(saved);
    const project = projects.find((item) => item.id === next);
    if (!project) return;
    onChange(null);
    const result = await lookUp({
      environmentId,
      input: { memorySpaceId, project: { environmentId, projectId: project.id } },
    });
    if (request.current !== attempt) return;
    const found =
      result._tag === "Success"
        ? memoryProjectScope(result.value, project.repositoryIdentity)
        : null;
    if (found) onChange(found);
    else
      setError(
        result._tag === "Success"
          ? gt("This project needs a repository or an explicit shared memory key.")
          : gt("Could not load project memory scope. Choose the project again to retry."),
      );
  }
  const savedTitle = saved ? scopeTitle(saved) : null;
  const savedKey = saved?.projectKey.kind === "repository" ? saved.projectKey.groupingKey : null;
  const others = projects.filter(
    ({ repositoryIdentity }) =>
      !savedKey || !repositoryIdentity || repositoryGroupingKeyOf(repositoryIdentity) !== savedKey,
  );
  const title =
    value === "user"
      ? gt("Shared by all projects")
      : saved && value === scopeId(saved)
        ? savedTitle
        : projects.find((project) => project.id === value)?.title;
  return (
    <div className="min-w-0 space-y-1">
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          if (next) void choose(next);
        }}
      >
        <SelectTrigger size="sm" aria-label={gt("Where to keep it")}>
          <SelectValue>{gt("Keep in: {place}", { place: title ?? "" })}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value="user">{gt("Shared by all projects")}</SelectItem>
          {saved ? <SelectItem value={scopeId(saved)}>{savedTitle}</SelectItem> : null}
          {others.map((project) => (
            <SelectItem key={project.id} value={project.id} disabled={!canLookUp}>
              {project.title}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {error ? (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      ) : null}
    </div>
  );
}
