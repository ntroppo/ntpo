import { ProjectId, ResearchError, type ResearchStudySetupInput } from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { toTargetSpec, type TargetRow } from "./researchStudyFlowModel.ts";

export const validateTargets = Effect.fn("ResearchStudyFlow.validateTargets")(function* (
  input: typeof ResearchStudySetupInput.Type,
) {
  if (
    !input.targets.some((t) => t.allowed) ||
    (input.coordinatorMode === "ssh" && !input.targets.some((t) => t.mode === "ssh" && t.allowed))
  )
    return yield* new ResearchError({
      reason: "invalid",
      message: "Select an allowed target for this coordinator.",
    });
  const localWorkspace =
    input.workspaceMode === "worktree" || input.workspaceMode === "project_cwd";
  if (
    input.targets.some(
      (t) =>
        t.allowed &&
        ((localWorkspace && t.mode === "ssh") ||
          (input.workspaceMode === "ssh_remote" && t.mode === "local")),
    )
  ) {
    return yield* new ResearchError({
      reason: "invalid",
      message:
        "The workspace does not match the selected targets. Choose an empty sandbox for mixed targets.",
    });
  }
});

export const ensureTargets = Effect.fn("ResearchStudyFlow.ensureTargets")(function* (
  projectId: ProjectId,
  targetsInput: ReadonlyArray<(typeof ResearchStudySetupInput.Type.targets)[number]>,
  now: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const enrolled: string[] = [];
  for (const source of targetsInput) {
    let item = source;
    let [existing] = yield* sql<TargetRow>`
      SELECT * FROM research_study_targets WHERE project_id=${projectId} AND target_id=${item.targetId}
    `;
    const cfg = canonicalJson({
      allowed: item.allowed,
      runtimes: ["node-26", "sh"],
      data: ["local-workspace"],
      slots: item.slots ?? (item.mode === "ssh" ? 4 : 2),
      cpuMilli: item.cpuMilli ?? (item.mode === "ssh" ? 4000 : 2000),
      ramBytes: item.ramBytes ?? 1073741824,
      wallMs: item.wallMs ?? 30000,
      tier: item.tier ?? (item.mode === "local" ? 1 : 2),
      estimateMs: item.estimateMs ?? null,
      sshHost: item.sshHost ?? (item.mode === "ssh" ? "127.0.0.1" : null),
      sshPort: item.sshPort ?? null,
      sshConfigFile: item.sshConfigFile ?? null,
    });
    const matches = (target: TargetRow) =>
      target.config_json === cfg && target.label === item.label && target.mode === item.mode;
    if (existing && !matches(existing)) {
      const targetId =
        "target-" + sha256Hex(canonicalJson([source.targetId, source.mode, source.label, cfg]));
      item = { ...source, targetId };
      [existing] =
        yield* sql<TargetRow>`SELECT * FROM research_study_targets WHERE project_id=${projectId} AND target_id=${targetId}`;
      if (existing && !matches(existing))
        return yield* new ResearchError({
          reason: "state_conflict",
          message: "Target identity conflict.",
        });
    }
    if (item.allowed) enrolled.push(item.targetId);
    if (!existing) {
      const enrollmentDigest = sha256Hex(
        canonicalJson({
          projectId,
          targetId: item.targetId,
          generation: 1,
          mode: item.mode,
          label: item.label,
        }),
      );
      yield* sql`
        INSERT INTO research_study_targets(
          target_id, project_id, label, mode, enrollment_generation, enrollment_digest,
          public_key_pem, private_key_pem, config_json, created_at
        ) VALUES (
          ${item.targetId}, ${projectId}, ${item.label}, ${item.mode}, 1, ${enrollmentDigest},
          '', '', ${cfg}, ${now}
        )
      `;
    }
  }
  if (!enrolled.length) return [];
  const rows = yield* sql<TargetRow>`
    SELECT * FROM research_study_targets WHERE project_id=${projectId} AND target_id IN ${sql.in(enrolled)} ORDER BY created_at ASC, target_id ASC
  `;
  return yield* Effect.forEach(rows, toTargetSpec);
});
