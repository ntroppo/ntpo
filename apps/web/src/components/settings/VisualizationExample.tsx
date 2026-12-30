import type { ChatVisualizationMode } from "@ntpo/contracts/settings";

function example(ko: boolean) {
  return {
    models: ko ? (["모델 A", "모델 B"] as const) : (["Model A", "Model B"] as const),
    seconds: ko ? (["1.4초", "0.6초"] as const) : (["1.4 s", "0.6 s"] as const),
    time: ko ? "응답 시간" : "Response time",
    accuracy: ko ? "정확도" : "Accuracy",
  };
}

type Example = ReturnType<typeof example>;

function Bars(props: {
  readonly title: string;
  readonly models: Example["models"];
  readonly values: readonly [string, string];
  readonly widths: readonly [number, number];
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-muted-foreground">{props.title}</p>
      {props.models.map((model, index) => (
        <div
          key={model}
          className="grid grid-cols-[3.25rem_minmax(0,1fr)_2.5rem] items-center gap-2"
        >
          <span>{model}</span>
          <span
            className={
              index === 1 ? "h-2.5 rounded-xs bg-chart-1" : "h-2.5 rounded-xs bg-foreground/30"
            }
            style={{ width: `${props.widths[index]}%` }}
          />
          <span className="tabular-nums">{props.values[index]}</span>
        </div>
      ))}
    </div>
  );
}

function KeyNumber(props: {
  readonly label: string;
  readonly value: string;
  readonly change: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-border px-2 py-1">
      <p className="text-muted-foreground">{props.label}</p>
      <p className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-sm font-semibold tabular-nums">{props.value}</span>
        <span className="text-success-foreground">{props.change}</span>
      </p>
    </div>
  );
}

/** What an agent's answer to the same question looks like in each mode. */
export function VisualizationExample(props: {
  readonly mode: ChatVisualizationMode;
  readonly ko: boolean;
}) {
  const { mode, ko } = props;
  const { models, seconds, time, accuracy } = example(ko);
  const timeBars = (
    <Bars
      title={ko ? "응답 시간 (짧을수록 좋아요)" : "Response time (shorter is better)"}
      models={models}
      values={seconds}
      widths={[100, 43]}
    />
  );
  if (mode === "report")
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <KeyNumber
            label={ko ? "모델 B 응답 시간" : "Model B time"}
            value={seconds[1]}
            change={ko ? "0.8초 단축" : "−0.8 s"}
          />
          <KeyNumber label={ko ? "모델 B 정확도" : "Model B accuracy"} value="92%" change="+4%p" />
        </div>
        {timeBars}
        <Bars title={accuracy} models={models} values={["88%", "92%"]} widths={[88, 92]} />
        <p>
          <strong className="font-semibold">{ko ? "결론" : "Conclusion"}</strong>{" "}
          {ko ? "모델 B를 추천해요." : "Use model B."}
        </p>
      </div>
    );
  if (mode === "smart")
    return (
      <div className="space-y-3">
        <p>
          {ko
            ? "모델 B가 더 빠르고, 정확도도 92%로 A(88%)보다 높아요."
            : "Model B is faster, and its accuracy is higher too: 92% against 88%."}
        </p>
        {timeBars}
      </div>
    );
  return (
    <div className="space-y-3">
      <p>
        {ko
          ? "모델 B가 더 나아요. 더 빠르고 정확해요."
          : "Model B is better: faster and more accurate."}
      </p>
      <table className="w-full border-collapse text-left">
        <thead className="text-muted-foreground">
          <tr className="border-b border-border">
            <th className="py-1.5 font-normal">{ko ? "모델" : "Model"}</th>
            <th className="py-1.5 font-normal">{time}</th>
            <th className="py-1.5 font-normal">{accuracy}</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {models.map((model, index) => (
            <tr key={model} className="border-b border-border">
              <td className="py-1.5">{model}</td>
              <td className="py-1.5">{seconds[index]}</td>
              <td className="py-1.5">{index === 0 ? "88%" : "92%"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
