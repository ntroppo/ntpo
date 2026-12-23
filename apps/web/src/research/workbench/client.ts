import { tr } from "./translations";
// @effect-diagnostics cryptoRandomUUID:off - The offline page has no Effect services or backend.
import type {
  Bridge,
  Response,
} from "../../../../../packages/research-workbench-core/src/model.ts";
declare global {
  interface Window {
    reviewBridge: Bridge;
  }
}
export type Input = Record<string, unknown>;
export type Run = <T = unknown>(method: string, input?: Input) => Promise<T>;
export function message(code: string) {
  const messages: Record<string, string> = {
    WATCH_WRITING: tr("파일 완료 대기 중"),
    WATCH_LIMIT: tr("폴더 항목이 너무 많아요. 더 작은 폴더를 선택해 주세요."),
    EMPTY_FILE: tr("빈 파일이 있어요. 작성이 끝나면 다시 확인해 주세요."),
    READ_FAILED: tr("파일을 읽을 수 없어요. 위치와 읽기 권한을 확인한 뒤 다시 선택해 주세요."),
    INVALID_TASK: tr("과제 ID는 영문·숫자·밑줄·하이픈으로 40자 이내로 입력해 주세요."),
    SFTP_FAILED: tr(
      "원격 자료를 읽지 못했어요. 연결과 경로를 확인하고 다시 시도해 주세요. 로컬 자료는 유지돼요.",
    ),
    HOST_KEY: tr("서버의 호스트 키를 확인하지 못해 전송을 중단했어요."),
    SSH_DISABLED: tr("개발판에서 SSH가 비활성화되어 있어요."),
    BUSY: tr("이전 요청이 끝나면 다시 시도해 주세요."),
    INVALID_LEDGER: tr(
      "협업 기록이나 작성자 정보가 올바르지 않아요. 프로젝트와 파일을 확인해 주세요.",
    ),
    INVALID_PATH: tr("폴더 경로와 파일 패턴을 확인해 주세요. 심볼릭 링크는 사용할 수 없어요."),
    UNMATCHED_CLAIM: tr("같은 원본 버전과 주장이 필요해요. 중복 주장과 원본 위치를 확인해 주세요."),
    INVALID_PACKET: tr("응답 형식이나 버전이 다르거나 이미 해소된 질문이에요."),
    DUPLICATE_REPLY: tr("이미 연결한 응답이에요."),
    INVALID_FILE: tr("지원하지 않는 파일이거나 50 MiB를 넘었어요."),
    INVALID_IMAGE: tr("PNG 또는 JPEG 그림을 확인해 주세요."),
    BODY_LIMIT: tr("본문은 한 파일, 최대 5 MiB까지 가져올 수 있어요."),
    FILE_COUNT: tr("이름이 겹치지 않는 첨부를 20개까지 선택해 주세요."),
    TOTAL_LIMIT: tr("자료 전체 용량은 200 MiB까지예요."),
    PIXEL_LIMIT: tr("그림은 2,500만 화소까지 지원해요."),
    INVALID_ENCODING: tr("인코딩을 바꾼 뒤 다시 확인해 주세요."),
    INVALID_CSV: tr("CSV 따옴표와 구분자를 확인해 주세요."),
    SOURCE_CHANGED: tr("자료가 변경됐어요. 다시 확인해 주세요."),
    HANDLE_EXPIRED: tr("선택한 파일의 유효 시간이 지났어요. 다시 선택해 주세요."),
    EVIDENCE_CORRUPTED: tr("자료 사본이 손상됐어요. 검증된 백업으로 복원해 주세요."),
    DUPLICATE_VERSION: tr("이미 같은 버전이 있어요."),
    NAME_MISMATCH: tr("프로젝트 이름이 일치하지 않아요."),
    STORE_FULL: tr("저장 공간이 부족해요."),
    REVISION_CONFLICT: tr(
      "다른 창에서 이 프로젝트를 변경했어요. 초안을 복사한 뒤 최신 내용을 확인해 주세요.",
    ),
    INCOMPARABLE_PAIR: tr("조건이 다른 비교는 채택할 수 없어요."),
    UNRESOLVED_COUNTER: tr("해결되지 않은 반대 근거나 반론을 확인해 주세요."),
    MISSING_SUPPORT: tr("근거와 적용 조건이 필요해요. 원인 주장에는 대조군 근거도 추가해 주세요."),
    QUESTION_REQUIRED: tr("보류하려면 먼저 열린 질문을 남겨 주세요."),
    REASON_REQUIRED: tr("반대 근거나 기각 이유를 남겨 주세요."),
    SENSITIVE_CONTENT_UNCONFIRMED: tr("최신 미리보기에서 가려진 내용을 확인해 주세요."),
    INVALID_MANIFEST: tr("결과 파일의 형식과 원본 위치를 확인해 주세요."),
    AMBIGUOUS_SCALE: tr("정확도 값과 척도를 확인해 주세요. 백분율은 % 단위로 기록해 주세요."),
    INVALID_METRIC: tr("숫자가 있는 행과 지표 열을 선택해 주세요."),
    INCOMPLETE_PLAN: tr("요청서의 모든 항목을 작성해 주세요."),
    REQUEST_MISMATCH: tr("계획과 결과 파일이 일치하지 않아요."),
    SCHEMA_NEWER_THAN_APP: tr("이 백업을 지원하는 버전으로 업데이트해 주세요."),
    INVALID_BACKUP: tr("백업 검증 실패. 기존 자료를 유지해요."),
    INVALID_DATA: tr("입력 또는 파일 형식을 확인해 주세요. 저장할 때는 새 파일명을 사용해 주세요."),
    STORE_UNAVAILABLE: tr("검토 저장소를 열 수 없어요."),
    CLIPBOARD_FAILED: tr("클립보드에 복사하지 못했어요."),
  };
  return messages[code];
}
export async function invoke<T>(
  projectId: string,
  expectedRevision: number,
  method: string,
  input: Input = {},
): Promise<Response<T>> {
  return window.reviewBridge.call<T>({
    projectId,
    expectedRevision,
    method,
    input,
    requestId: crypto.randomUUID(),
  });
}
