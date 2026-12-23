// @effect-diagnostics cryptoRandomUUID:off - Client-generated review project IDs match the local importer.
import type { ResearchReportDocument } from "@ntpo/contracts";
import type { Home, Preview } from "../../../../../packages/research-workbench-core/src/model";
import { invoke } from "../workbench/client";
import { publishReviews } from "../workbench/directory";

function reportFiles(doc: ResearchReportDocument) {
  const { version: v, study } = doc;
  const comparison = study?.material.comparison;
  const rows = comparison
    ? [comparison.baseline, comparison.condition].flatMap((m, i) =>
        m ? [{ ...m, role: i === 0 ? "baseline" : "condition" }] : [],
      )
    : [];
  const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
  const csv = rows.length
    ? [
        "role,value,condition,metric,unit,evaluator,inputVersion,codeVersion,source",
        ...rows.map((m) =>
          [
            m.role,
            m.value ?? "",
            ...[
              m.condition,
              m.metric,
              m.unit,
              m.evaluator,
              m.inputVersion,
              m.codeVersion,
              m.source,
            ].map(quote),
          ].join(","),
        ),
      ].join("\n")
    : undefined;
  const manifest = JSON.stringify({
    schemaVersion: 1,
    requestId: v.reportId,
    revision: v.version,
    executionAuthorized: false,
    report: { file: "report.md", sha256: v.sha256 },
    artifacts: csv ? ["measurements.csv"] : [],
    metrics: rows.flatMap((m, i) =>
      m.value === null
        ? []
        : [{ source: { file: "measurements.csv", record: i + 2, column: 2 }, value: m.value }],
    ),
    ...(study
      ? {
          studyDigest: study.digest,
          synthetic: study.material.synthetic,
          conditions: comparison,
          comparable: study.comparable,
          assessment: study.assessment,
        }
      : {}),
  });
  return { text: doc.markdown, manifest, ...(csv ? { csv } : {}) };
}
export async function transferReport(
  doc: ResearchReportDocument,
  environmentId: string,
  studyId?: string,
) {
  const rows = await invoke<Home[]>("home", 0, "projects.home");
  if (!rows.ok) throw Error(rows.code);
  const { projectId: linkedProjectId, title } = doc.version;
  const linkedReportId = studyId ? undefined : doc.version.reportId;
  const matches = rows.data.filter(
    ({ project: p }) =>
      p.linkedProjectId === linkedProjectId &&
      p.linkedEnvironmentId === environmentId &&
      p.linkedStudyId === studyId &&
      p.linkedReportId === linkedReportId,
  );
  if (matches.length > 1) throw Error("CROSS_PROJECT_REF");
  const project = matches[0]?.project;
  if (project?.archived) throw Error("ARCHIVED");
  const id = project?.id ?? "prj-" + crypto.randomUUID();
  const revision = project?.revision ?? 0;
  const preview = await invoke<Preview>(id, revision, "imports.preview", reportFiles(doc));
  if (!preview.ok) throw Error(preview.code);
  let version = preview.data.duplicate;
  if (!version) {
    const link = {
      linkedProjectId,
      linkedEnvironmentId: environmentId,
      ...(studyId ? { linkedStudyId: studyId } : { linkedReportId }),
    };
    const commit = await invoke<string>(id, revision, "imports.commit", {
      handle: preview.data.id,
      name: title.slice(0, 80),
      ...link,
    });
    if (!commit.ok) throw Error(commit.code);
    version = commit.data;
  } else await invoke(id, revision, "imports.cancel", { handle: preview.data.id });
  const updated = await invoke<Home[]>("home", 0, "projects.home");
  if (updated.ok) publishReviews(updated.data);
  return { id, version };
}
