import { squashAtomCommandFailure } from "@ntpo/client-runtime/state/runtime";
import {
  GlobalSkillsRpcError,
  type EnvironmentId,
  type SkillSourceContents,
  type SkillSourceEntry,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { useRef, useState } from "react";

import { globalSkillsEnvironment } from "../../state/globalSkills";
import { useAtomCommand } from "../../state/use-atom-command";

export interface SkillInstallState {
  /** Set while updating: the one skill the dialog is about. */
  readonly updating: string | null;
  readonly contents: SkillSourceContents | null;
  readonly pending: boolean;
  /** The server's reason, or null. */
  readonly failure: string | null;
}

const START: SkillInstallState = {
  updating: null,
  contents: null,
  pending: false,
  failure: null,
};

export const isInstallable = ({ status }: SkillSourceEntry) =>
  status === "new" || status === "update";

const isSkillError = Schema.is(GlobalSkillsRpcError);

const failureReason = (error: unknown): string =>
  (isSkillError(error) ? error.reason : undefined) ?? "failed";

/** The add and update flow: read a source, show what is in it, install what was shown. */
export function useSkillInstall(environmentId: EnvironmentId, onInstalled: () => void) {
  const inspect = useAtomCommand(globalSkillsEnvironment.inspect, { reportFailure: false });
  const install = useAtomCommand(globalSkillsEnvironment.install, { reportFailure: false });
  const [state, setState] = useState<SkillInstallState | null>(null);
  // Closing the dialog abandons the read, whose late answer must not open it again.
  const attempt = useRef(0);

  const read = async (source: string, updating: string | null) => {
    const current = ++attempt.current;
    setState({ ...START, updating, pending: true });
    const result = await inspect({ environmentId, input: { source } });
    if (current !== attempt.current) return;
    if (result._tag === "Failure") {
      const failure = failureReason(squashAtomCommandFailure(result));
      setState({ ...START, updating, failure });
      return;
    }
    const skills = updating
      ? result.value.skills.filter((skill) => skill.name === updating && isInstallable(skill))
      : result.value.skills;
    setState(
      skills.length === 0
        ? { ...START, updating, failure: "no-skills" }
        : { ...START, updating, contents: { ...result.value, skills } },
    );
  };

  return {
    state,
    open: () => setState(START),
    close: () => {
      attempt.current += 1;
      setState(null);
    },
    inspect: (source: string) => read(source, null),
    update: (name: string, source: string) => read(source, name),
    install: async (paths: ReadonlyArray<string>) => {
      const contents = state?.contents;
      if (!contents || state.pending) return;
      const current = ++attempt.current;
      setState({ ...state, pending: true, failure: null });
      const { source, revision } = contents;
      const result = await install({
        environmentId,
        input: { source, paths, ...(revision === undefined ? {} : { revision }) },
      });
      if (result._tag === "Success") onInstalled();
      if (current !== attempt.current) return;
      setState(
        result._tag === "Success"
          ? null
          : { ...state, failure: failureReason(squashAtomCommandFailure(result)) },
      );
    },
  };
}
