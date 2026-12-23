import { describe, expect, it } from "vite-plus/test";
import { buildWorkbenchChartSvg } from "./WorkbenchSvgChart";

describe("buildWorkbenchChartSvg", () => {
  it("builds an XSS-safe standalone SVG with unit, values, and zero line for mixed signs", () => {
    const svg = buildWorkbenchChartSvg({
      title: 'Speedup <script>alert("x")</script>',
      unit: "ms",
      chart: {
        file: "bench.csv",
        label: "latency",
        column: 2,
        points: [
          { label: "baseline", value: 120, record: 2, accent: false },
          { label: "delta", value: -35.5, record: 3, accent: true },
        ],
      },
    });
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(svg).toContain("120 ms");
    expect(svg).toContain("-35.5 ms");
    expect(svg).toContain("ntpo · bench.csv");
    expect(svg).toContain('stroke="#94a3b8"');
  });
});
