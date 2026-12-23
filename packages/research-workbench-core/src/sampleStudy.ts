export function sampleStudy(version = 1) {
  const data = [
    [
      "id",
      "time",
      "unit",
      "model",
      "dataset",
      "batch",
      "stat",
      "scope",
      "depth",
      "device",
      "warmup",
      "repetition",
    ],
    ...[
      ["R1", "12.0", "기준"],
      ["R2", "9.0", "후보"],
      ["R3", "20.0", "기준"],
      ["R4", version === 1 ? "22.0" : "19.0", "후보"],
    ].map(([id, value, model]) => [
      id,
      value,
      "ms",
      model,
      "평가 A",
      "1",
      "mean",
      id === "R1" || id === "R2" ? "인코더" : "전체",
      id === "R2" ? "사전 계산" : "포함",
      "장비 A",
      "10",
      "독립",
    ]),
  ];
  return {
    title: "속도 비교 검토",
    text: "# 속도 비교 검토\n\nR2가 R1보다 전체 처리 시간이 짧다.\n\n두 인코더의 깊이 계산 비용이 같은 범위에 포함되었을까?\n\n## 재측정\n\nR3과 R4는 깊이 계산을 포함해 다시 측정했다.",
    csv: data.map((row) => row.join(",")).join("\n"),
  };
}

export const statisticsPrefix = "sample-stats-";

export function statisticsStudy(version = 1) {
  const aligned = version === 2;
  const title = "표본·회귀 효과 비교 검토";
  const claim = aligned
    ? "같은 표본으로 다시 추정하자 두 회귀계수가 모두 양수였다."
    : "교육 참여와 소득 증가율의 관계가 양수에서 음수로 바뀌었다.";
  const value = aligned ? "2.1" : "-1.1";
  const text = [
    "# " + title,
    claim,
    "가상 패널 자료 · 교육 참여자의 연간 소득 증가율 차이",
    "기본 모형은 +2.4%p, 연령을 보정한 모형은 " + (aligned ? "+2.1" : "−1.1") + "%p를 추정했다.",
    aligned
      ? "2018–2022년의 결측 없는 동일한 1,240명을 사용했다. 연령 보정에 따른 추정치 차이가 인과효과를 뜻하지는 않는다."
      : "기본 모형은 2018–2022년 결측 없는 1,240명, 보정 모형은 2020–2023년 결측을 다중 대체한 1,680명을 사용했다.",
    aligned
      ? "신뢰구간과 모형 가정을 추가로 확인하자."
      : "연령 보정만으로 부호가 바뀌었다고 볼 수 있을까? 다음 버전에서 기간과 결측 처리를 맞춰 보자.",
  ].join("\n\n");
  return {
    title,
    text,
    claim,
    csv: [
      "id,coefficient,unit,model,dataset,scope,stat,repetition,n",
      "A,2.4,%p,기본 회귀,완전 사례,2018–2022,회귀계수,개인,1240",
      [
        "B",
        value,
        "%p",
        "연령 보정",
        aligned ? "완전 사례" : "다중 대체",
        aligned ? "2018–2022" : "2020–2023",
        "회귀계수",
        "개인",
        aligned ? 1240 : 1680,
      ].join(","),
    ].join("\n"),
  };
}
