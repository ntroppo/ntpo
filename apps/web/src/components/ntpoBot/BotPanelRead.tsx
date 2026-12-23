import { Component, type ReactNode } from "react";
import type { EnvironmentQueryView } from "~/state/query";

interface BotPanelReadProps<A> {
  visit: string | null;
  query: Pick<EnvironmentQueryView<A>, "data" | "refresh" | "isPending" | "failure">;
  onSnapshot?: (data: A) => void;
  children: ReactNode;
}

export class BotPanelRead<A> extends Component<BotPanelReadProps<A>> {
  override componentDidMount() {
    this.read();
  }

  override componentDidUpdate(previous: BotPanelReadProps<A>) {
    this.read(previous);
  }

  private read(previous?: BotPanelReadProps<A>) {
    const { visit, query, onSnapshot } = this.props;
    if (visit === null) return;
    const opened = previous?.visit !== visit || previous.query.refresh !== query.refresh;
    if (opened) query.refresh();
    if (
      query.data !== null &&
      !query.isPending &&
      query.failure === null &&
      (opened ||
        previous?.query.data !== query.data ||
        previous.query.isPending ||
        previous.query.failure !== null)
    ) {
      onSnapshot?.(query.data);
    }
  }

  override render() {
    return this.props.children;
  }
}
