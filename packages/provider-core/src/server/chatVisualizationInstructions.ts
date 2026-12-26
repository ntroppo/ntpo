import type { ChatVisualizationMode } from "@ntpo/contracts/settings";

const BLOCK_CATALOG = `Supported inline blocks:
- \`\`\`ntpo-metrics : \`{"metrics":[{"label":"Accuracy","value":"92.3%","delta":"+8.8%p"}]}\` (1-6 KPI summary items)
- \`\`\`ntpo-chart (bar): \`{"type":"bar","title":"Latency","unit":"ms","items":[{"label":"Baseline","value":142},{"label":"New","value":61,"baseline":142}]}\`
- \`\`\`ntpo-chart (line): \`{"type":"line","title":"Validation","unit":"%","labels":["Ep1","Ep2"],"series":[{"name":"Val","values":[88,92]}]}\`
- \`\`\`ntpo-chart (compare): \`{"type":"compare","title":"Before / After","beforeLabel":"Before","afterLabel":"After","items":[{"label":"p95","before":"142ms","after":"61ms","delta":"-57%","tone":"positive"}],"summary":"Brief takeaway."}\`
- \`\`\`ntpo-monitor : \`{"title":"ResNet-50","status":"running","progressPct":42,"stepLabel":"Epoch 21/50","eta":"1h 20m","metrics":[{"label":"LR","value":"3e-4"}],"loss":[2.31,1.4,0.92]}\` (training or long job status; \`status\` is running, completed or warning; use only values you actually read)
- Any \`ntpo-metrics\`, \`ntpo-chart\` or \`ntpo-monitor\` block may add up to 4 follow-ups when a next step is useful: \`"actions":[{"label":"파라미터 조정","prompt":"..."}]\`. Clicking one puts its prompt in the user's composer without sending it, so write the prompt as the user's message, in their language.
- \`\`\`mermaid : flowcharts, pipelines, decision trees, or sequence diagrams.
- \`\`\`ntpo-svg : lightweight custom vector diagrams (architecture, data flow, memory layout) when Mermaid is too rigid. Include \`viewBox\`, use solid strokes or \`currentColor\` (avoid \`objectBoundingBox\` gradients on flat lines) so dark and light themes stay crisp, and omit \`<script>\`, \`<style>\`, \`<foreignObject>\`, event handlers, and external URLs. Avoid gradients, neon purples/cyans, or rainbow fills; draw boxes and arrows with \`currentColor\` + opacity (0.06 fill, 0.3 stroke, 0.8 text) and highlight at most 1 key element in steel blue \`#6b9ac4\`.

After saving plots or results (.png, .svg, .csv, .tsv, .log, .jsonl), mention their workspace-relative paths so ntpo shows an inline preview and 1-click download.`;

const SMART_INSTRUCTIONS = `## NTPO inline visualizations

Use inline visuals selectively when they make quantitative comparisons, trends, experiments, Before/After changes, or system flows clearer. Keep plain text for simple Q&A or small code edits. Keep visuals concise (usually 1-2 blocks) and follow with a short takeaway.

${BLOCK_CATALOG}`;

const REPORT_INSTRUCTIONS = `## NTPO inline visualizations (report mode)

For experiments, benchmarks, log analyses, or architectural explanations, present a structured visual report: start with a KPI strip (\`ntpo-metrics\`), add a chart or Before/After comparison (\`ntpo-chart\`), include a \`mermaid\` or \`ntpo-svg\` diagram when describing a pipeline or layout, and close with a concise takeaway. Stay concise on trivial Q&A.

${BLOCK_CATALOG}`;

export function buildChatVisualizationInstructions(mode: ChatVisualizationMode): string | null {
  if (mode === "off") return null;
  return mode === "report" ? REPORT_INSTRUCTIONS : SMART_INSTRUCTIONS;
}
