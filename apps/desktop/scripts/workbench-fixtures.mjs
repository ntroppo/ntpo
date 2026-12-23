import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";

export function fixtures(root) {
  const create = (n, first, second) => {
    const name = "테스트 전용 · 측정 " + n;
    const dir = NodePath.join(root, "실험 결과 (" + n + ")");
    NodeFS.mkdirSync(dir);
    const report = NodePath.join(dir, "보고서.md");
    const csv = NodePath.join(dir, "측정 결과.csv");
    const body = [
      "# " + name,
      "합성 데이터입니다. 실제 연구 결과로 사용하지 마세요.",
      "| 조건 | 지연 시간 (ms) |\n| --- | ---: |\n| 배치 8 | " +
        first +
        " |\n| 배치 32 | " +
        second +
        " |",
      "테스트 식 $x^2$",
      '<script>document.title = "unsafe"</script>',
      "![접속 차단](https://offline.invalid/pixel.png)",
      "![로컬 차단](file:///outside.png)",
    ].join("\n\n");
    NodeFS.writeFileSync(report, body);
    NodeFS.writeFileSync(
      csv,
      "\uFEFF조건,지연 시간,단위\r\n배치 8," + first + ",ms\r\n배치 32," + second + ",ms\r\n",
    );
    return { name, dir, report, csv, first, second };
  };
  const a = create(1, "12.3400", "8.75");
  const b = create(2, "21.7600", "15.50");
  const corrupt = NodePath.join(root, "손상된 입력.MD");
  NodeFS.writeFileSync(corrupt, Buffer.from([0xc3, 0x28]));
  return { a, b, corrupt };
}

if (import.meta.main) {
  const root = NodeFS.realpathSync.native(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-synthetic-")),
  );
  fixtures(root);
  console.log(root);
}
