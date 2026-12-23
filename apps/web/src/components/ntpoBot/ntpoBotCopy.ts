import {
  ntpoBotRefusalStep,
  ntpoBotRefusedBy,
  ntpoBotRefusedText,
  type NtpoBotAvailability,
} from "@ntpo/client-runtime/ntpoBot";

import { APP_DISPLAY_NAME } from "~/branding";
import type { ResearchLocale } from "~/research/i18n";

const EN_EXAMPLES = [
  "Fix the flaky test in my project",
  "Review the latest changes",
  "How is the work going?",
] as const;

const KO_EXAMPLES = [
  "이 프로젝트의 최신 실험 결과를 요약해줘",
  "핵심 가설 검증과 재현 실험을 계획해줘",
  "지금 진행 중인 연구 작업 상태를 알려줘",
] as const;

export function ntpoBotExamples(locale: ResearchLocale): readonly string[] {
  return locale === "ko" ? KO_EXAMPLES : EN_EXAMPLES;
}

export function ntpoBotReadOnlyNotice(locale: ResearchLocale): string {
  return locale === "ko"
    ? "이 대화는 읽기 전용이며 메시지를 보낼 수 없어요."
    : "You can read this chat but can't send messages.";
}

export function ntpoBotMemberDefaultPurpose(locale: ResearchLocale): string {
  return locale === "ko"
    ? "여기서 답변하고 각 연구 작업은 독립 대화에서 진행해요."
    : "It answers here and does the work in its own threads.";
}

export function ntpoBotComposerPlaceholder({
  botName,
  canSend,
  memberName,
  memberDeleted,
  openQuestion,
  locale,
}: {
  readonly botName: string;
  readonly canSend: boolean;
  readonly memberName: string | null;
  readonly memberDeleted: boolean;
  readonly openQuestion: string | null;
  readonly locale: ResearchLocale;
}): string {
  if (locale === "ko") {
    if (canSend) return openQuestion ?? `${botName}에게 연구 지시 보내기`;
    if (memberDeleted) return `${memberName ?? botName}이(가) 삭제됐어요`;
    return `${botName}을(를) 사용할 수 없어요`;
  }
  if (canSend) return openQuestion ?? `Message ${botName}`;
  if (memberDeleted) return `${memberName ?? botName} was deleted`;
  return `${botName} isn't available`;
}

export function ntpoBotOfflineHomeCopy(
  availability: Extract<NtpoBotAvailability, { kind: "home_offline" }>,
  mainName: string,
  locale: ResearchLocale,
): string {
  if (locale === "ko") {
    return availability.known
      ? `${mainName}은(는) 현재 연결되지 않은 ${availability.label}에서 실행 중이에요.`
      : `${mainName}의 홈(${availability.label})은 이 앱에 등록된 기기가 아니에요.`;
  }
  return availability.known
    ? `${mainName} runs on ${availability.label}, which isn't connected.`
    : `${mainName}'s home (${availability.label}) isn't a computer this app knows.`;
}

export function ntpoBotNoticeCopy(
  availability: NtpoBotAvailability,
  mainName: string,
  openName: string,
  locale: ResearchLocale,
): {
  title: string;
  description: string;
  retryLabel: string | null;
} {
  const refusedBy = ntpoBotRefusedBy(availability);
  if (refusedBy !== null) {
    return {
      title: ntpoBotRefusedText(refusedBy),
      description:
        ntpoBotRefusalStep(availability) ??
        (locale === "ko"
          ? `메시지를 보내려면 이 기기를 ${refusedBy}와 다시 페어링해 주세요.`
          : `Pair this device with ${refusedBy} again to send messages.`),
      retryLabel: null,
    };
  }
  switch (availability.kind) {
    case "ready":
      return {
        title: mainName,
        description:
          locale === "ko"
            ? "연구에 필요한 일을 알려 주세요. 작업별로 대화가 열려요."
            : "Text it like a person. It answers here and does the work in its own threads.",
        retryLabel: null,
      };
    case "connecting":
      return {
        title: locale === "ko" ? `${mainName}에 연결하는 중…` : `Connecting to ${mainName}…`,
        description: locale === "ko" ? "잠시만 기다려 주세요." : "This takes a moment.",
        retryLabel: null,
      };
    case "home_offline":
      return {
        title:
          locale === "ko"
            ? `${mainName}의 기기를 기다리는 중`
            : `Waiting for ${mainName}'s computer`,
        description: ntpoBotOfflineHomeCopy(availability, mainName, locale),
        retryLabel: null,
      };
    case "offline":
      return {
        title:
          locale === "ko"
            ? `${mainName}의 기기가 오프라인이에요`
            : `${mainName}'s computer is offline`,
        description:
          locale === "ko"
            ? "기기가 다시 연결되면 메시지를 보낼 수 있어요."
            : "You can send messages again once it reconnects.",
        retryLabel: null,
      };
    case "legacy_active":
      return {
        title:
          locale === "ko"
            ? "이전 전역 에이전트가 아직 작업 중이에요"
            : "Your global agent is still working",
        description:
          locale === "ko"
            ? "작업이 끝나면 ntpo bot으로 전환돼요. 기존 기록은 전역 에이전트에 남아요."
            : "This becomes ntpo bot when it finishes. Its history stays in the global agent.",
        retryLabel: locale === "ko" ? "다시 확인" : "Check again",
      };
    case "error":
      return {
        title: locale === "ko" ? `${openName}에 연결할 수 없어요` : `Couldn't reach ${openName}`,
        description:
          availability.message ??
          (locale === "ko" ? `${openName}에 연결할 수 없어요` : `Couldn't reach ${openName}`),
        retryLabel: locale === "ko" ? "다시 시도" : "Try again",
      };
    case "unsupported":
      return {
        title:
          locale === "ko"
            ? "이 서버에서는 아직 ntpo bot을 사용할 수 없어요"
            : "ntpo bot isn't available here yet",
        description:
          locale === "ko"
            ? `이 서버는 ntpo bot을 지원하지 않아요. 대화하려면 서버의 ${APP_DISPLAY_NAME}을 업데이트해 주세요.`
            : `This server doesn't support ntpo bot. Update ${APP_DISPLAY_NAME} on the server to chat with it.`,
        retryLabel: null,
      };
  }
}
