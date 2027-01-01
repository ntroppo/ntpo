import { createElement, type ReactElement, type ReactNode, type SVGProps } from "react";

import type { IconNode } from "./iconNode";
import * as solar from "./solar.generated";

export interface IconProps extends SVGProps<SVGSVGElement> {
  readonly size?: number | string;
  readonly absoluteStrokeWidth?: boolean;
}

export type IconComponent = ((props: IconProps) => ReactElement) & { displayName?: string };

function reactAttributes(attrs: IconNode[number][1], key: number) {
  const props: Record<string, string | number> = { key };
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    props[name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = value;
  }
  return props;
}

function solarIcon(node: IconNode, displayName: string): IconComponent {
  let children: ReactNode[] | undefined;
  const glyph = () =>
    (children ??= node.map(([tag, attrs], index) =>
      createElement(tag, reactAttributes(attrs, index)),
    ));
  const Icon: IconComponent = ({
    size = 24,
    strokeWidth = 1.5,
    absoluteStrokeWidth: _absoluteStrokeWidth,
    children: extraChildren,
    ...props
  }) => {
    const labelled =
      props["aria-label"] !== undefined ||
      props["aria-labelledby"] !== undefined ||
      props.role !== undefined;
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={labelled ? undefined : true}
        data-icon={displayName}
        {...props}
      >
        {glyph()}
        {extraChildren}
      </svg>
    );
  };
  Icon.displayName = displayName;
  return Icon;
}

export const ActivityIcon = solarIcon(solar.pulse, "ActivityIcon");
export const AlarmClockIcon = solarIcon(solar.alarm, "AlarmClockIcon");
export const AlarmClockOffIcon = solarIcon(solar.alarmTurnOff, "AlarmClockOffIcon");
export const ArchiveIcon = solarIcon(solar.archive, "ArchiveIcon");
export const ArchiveXIcon = solarIcon(solar.archiveUp, "ArchiveXIcon");
export const ArrowDownIcon = solarIcon(solar.arrowDown, "ArrowDownIcon");
export const ArrowDownUpIcon = solarIcon(solar.sortVertical, "ArrowDownUpIcon");
export const ArrowLeftIcon = solarIcon(solar.arrowLeft, "ArrowLeftIcon");
export const ArrowRightIcon = solarIcon(solar.arrowRight, "ArrowRightIcon");
export const ArrowRightLeftIcon = solarIcon(solar.transferHorizontal, "ArrowRightLeftIcon");
export const ArrowUpIcon = solarIcon(solar.arrowUp, "ArrowUpIcon");
export const ArrowUpDownIcon = solarIcon(solar.sortVertical, "ArrowUpDownIcon");
export const ArrowUpFromLineIcon = solarIcon(solar.arrowUpFromLine, "ArrowUpFromLineIcon");
export const ArrowUpLeftIcon = solarIcon(solar.arrowLeftUp, "ArrowUpLeftIcon");
export const ArrowUpRightIcon = solarIcon(solar.arrowRightUp, "ArrowUpRightIcon");
export const BatteryIcon = solarIcon(solar.batteryFull, "BatteryIcon");
export const BellIcon = solarIcon(solar.bell, "BellIcon");
export const BlocksIcon = solarIcon(solar.blocks, "BlocksIcon");
export const BookOpenIcon = solarIcon(solar.book, "BookOpenIcon");
export const BoldIcon = solarIcon(solar.textBold, "BoldIcon");
export const BookmarkIcon = solarIcon(solar.bookmark, "BookmarkIcon");
export const BotIcon = solarIcon(solar.ghost, "BotIcon");
export const BoxIcon = solarIcon(solar.box, "BoxIcon");
export const BrowserIcon = solarIcon(solar.windowFrame, "BrowserIcon");
export const BrainIcon = solarIcon(solar.brain, "BrainIcon");
export const BugIcon = solarIcon(solar.bug, "BugIcon");
export const CalendarArrowDownIcon = solarIcon(solar.sortFromTopToBottom, "CalendarArrowDownIcon");
export const CalendarArrowUpIcon = solarIcon(solar.sortFromBottomToTop, "CalendarArrowUpIcon");
export const CalendarClockIcon = solarIcon(solar.calendarMark, "CalendarClockIcon");
export const CalendarIcon = solarIcon(solar.calendar, "CalendarIcon");
export const CameraIcon = solarIcon(solar.camera, "CameraIcon");
export const ChartNoAxesColumnIcon = solarIcon(solar.chart2, "ChartNoAxesColumnIcon");
export const CheckIcon = solarIcon(solar.check, "CheckIcon");
export const ChevronDownIcon = solarIcon(solar.altArrowDown, "ChevronDownIcon");
export const ChevronLeftIcon = solarIcon(solar.altArrowLeft, "ChevronLeftIcon");
export const ChevronRightIcon = solarIcon(solar.altArrowRight, "ChevronRightIcon");
export const ChevronUpIcon = solarIcon(solar.altArrowUp, "ChevronUpIcon");
export const ChevronsLeftRightEllipsisIcon = solarIcon(
  solar.chevronsLeftRightEllipsis,
  "ChevronsLeftRightEllipsisIcon",
);
export const ChevronsUpDownIcon = solarIcon(solar.chevronsUpDown, "ChevronsUpDownIcon");
export const CircleIcon = solarIcon(solar.record, "CircleIcon");
export const CircleAlertIcon = solarIcon(solar.dangerCircle, "CircleAlertIcon");
export const CircleArrowUpIcon = solarIcon(solar.roundArrowUp, "CircleArrowUpIcon");
export const CircleCheckIcon = solarIcon(solar.checkCircle, "CircleCheckIcon");
export const CircleDashedIcon = solarIcon(solar.circleDashed, "CircleDashedIcon");
export const CircleDotIcon = solarIcon(solar.circleDot, "CircleDotIcon");
export const CircleSlashIcon = solarIcon(solar.forbiddenCircle, "CircleSlashIcon");
export const CircleStopIcon = solarIcon(solar.stopCircle, "CircleStopIcon");
export const CircleXIcon = solarIcon(solar.closeCircle, "CircleXIcon");
export const ClockIcon = solarIcon(solar.clockCircle, "ClockIcon");
export const CloudDownloadIcon = solarIcon(solar.cloudDownload, "CloudDownloadIcon");
export const CloudIcon = solarIcon(solar.cloud, "CloudIcon");
export const CloudUploadIcon = solarIcon(solar.cloudUpload, "CloudUploadIcon");
export const CodeIcon = solarIcon(solar.code, "CodeIcon");
export const Columns2Icon = solarIcon(solar.columns2, "Columns2Icon");
export const CompassIcon = solarIcon(solar.compass, "CompassIcon");
export const CopyIcon = solarIcon(solar.copy, "CopyIcon");
export const CornerLeftUpIcon = solarIcon(solar.arrowToTopLeft, "CornerLeftUpIcon");
export const CornerUpRightIcon = solarIcon(solar.forward, "CornerUpRightIcon");
export const CpuIcon = solarIcon(solar.cpu, "CpuIcon");
export const DatabaseIcon = solarIcon(solar.database, "DatabaseIcon");
export const DownloadIcon = solarIcon(solar.download, "DownloadIcon");
export const EllipsisIcon = solarIcon(solar.menuDots, "EllipsisIcon");
export const ExternalLinkIcon = solarIcon(solar.squareArrowRightUp, "ExternalLinkIcon");
export const EyeIcon = solarIcon(solar.eye, "EyeIcon");
export const EyeOffIcon = solarIcon(solar.eyeClosed, "EyeOffIcon");
export const FileCodeIcon = solarIcon(solar.fileCode, "FileCodeIcon");
export const FileDiffIcon = solarIcon(solar.fileDiff, "FileDiffIcon");
export const FileIcon = solarIcon(solar.file, "FileIcon");
export const FileJsonIcon = solarIcon(solar.fileBraces, "FileJsonIcon");
export const FileSearchIcon = solarIcon(solar.fileSearch, "FileSearchIcon");
export const FileSpreadsheetIcon = solarIcon(solar.fileSpreadsheet, "FileSpreadsheetIcon");
export const FileTextIcon = solarIcon(solar.fileText, "FileTextIcon");
export const FilesIcon = solarIcon(solar.documents, "FilesIcon");
export const FilmIcon = solarIcon(solar.clapperboardPlay, "FilmIcon");
export const FlagIcon = solarIcon(solar.flag, "FlagIcon");
export const FlaskConicalIcon = solarIcon(solar.testTube, "FlaskConicalIcon");
export const FolderClosedIcon = solarIcon(solar.folder, "FolderClosedIcon");
export const FolderGitIcon = solarIcon(solar.folderGit, "FolderGitIcon");
export const FolderIcon = solarIcon(solar.folder, "FolderIcon");
export const FolderOpenIcon = solarIcon(solar.folderOpen, "FolderOpenIcon");
export const FolderPlusIcon = solarIcon(solar.addFolder, "FolderPlusIcon");
export const FolderTreeIcon = solarIcon(solar.folderTree, "FolderTreeIcon");
export const FolderWithFilesIcon = solarIcon(solar.folderWithFiles, "FolderWithFilesIcon");
export const GaugeIcon = solarIcon(solar.speedometerMiddle, "GaugeIcon");
export const GitBranchIcon = solarIcon(solar.gitBranch, "GitBranchIcon");
export const GitBranchPlusIcon = solarIcon(solar.gitBranch, "GitBranchPlusIcon");
export const GitCommitIcon = solarIcon(solar.gitCommit, "GitCommitIcon");
export const GitForkIcon = solarIcon(solar.gitFork, "GitForkIcon");
export const GitMergeIcon = solarIcon(solar.gitGraph, "GitMergeIcon");
export const GitPullRequestArrowIcon = solarIcon(solar.gitPullRequest, "GitPullRequestArrowIcon");
export const GitPullRequestClosedIcon = solarIcon(solar.gitPullRequest, "GitPullRequestClosedIcon");
export const GitPullRequestDraftIcon = solarIcon(solar.gitPullRequest, "GitPullRequestDraftIcon");
export const GlobeIcon = solarIcon(solar.global, "GlobeIcon");
export const GripVerticalIcon = solarIcon(solar.gripVertical, "GripVerticalIcon");
export const HammerIcon = solarIcon(solar.toolbox, "HammerIcon");
export const HardDriveIcon = solarIcon(solar.ssdRound, "HardDriveIcon");
export const HistoryIcon = solarIcon(solar.history, "HistoryIcon");
export const HomeIcon = solarIcon(solar.home, "HomeIcon");
export const ImageIcon = solarIcon(solar.gallery, "ImageIcon");
export const InboxIcon = solarIcon(solar.inbox, "InboxIcon");
export const InfoIcon = solarIcon(solar.infoCircle, "InfoIcon");
export const KeyboardIcon = solarIcon(solar.keyboard, "KeyboardIcon");
export const LaptopIcon = solarIcon(solar.laptop, "LaptopIcon");
export const LayersIcon = solarIcon(solar.layers, "LayersIcon");
export const LightbulbIcon = solarIcon(solar.lightbulb, "LightbulbIcon");
export const LinkIcon = solarIcon(solar.link, "LinkIcon");
export const ListIcon = solarIcon(solar.list, "ListIcon");
export const ListChecksIcon = solarIcon(solar.listCheck, "ListChecksIcon");
export const ListFilterIcon = solarIcon(solar.filter, "ListFilterIcon");
export const ListOrderedIcon = solarIcon(solar.listOrdered, "ListOrderedIcon");
export const ListTodoIcon = solarIcon(solar.checklist, "ListTodoIcon");
export const LoaderCircleIcon = solarIcon(solar.loader, "LoaderCircleIcon");
export const LockIcon = solarIcon(solar.lock, "LockIcon");
export const LogInIcon = solarIcon(solar.login, "LogInIcon");
export const MailIcon = solarIcon(solar.letter, "MailIcon");
export const MaximizeIcon = solarIcon(solar.maximize, "MaximizeIcon");
export const MemoryStickIcon = solarIcon(solar.sdCard, "MemoryStickIcon");
export const MessageCircleIcon = solarIcon(solar.chatRound, "MessageCircleIcon");
export const MessageCircleQuestionIcon = solarIcon(
  solar.chatRoundQuestionMark,
  "MessageCircleQuestionIcon",
);
export const MessageSquareDashedIcon = solarIcon(solar.chatSquare, "MessageSquareDashedIcon");
export const MessageSquareIcon = solarIcon(solar.chatRoundDots, "MessageSquareIcon");
export const MessageSquareOffIcon = solarIcon(solar.chatRoundOff, "MessageSquareOffIcon");
export const MessageSquarePlusIcon = solarIcon(solar.chatRoundAdd, "MessageSquarePlusIcon");
export const MessageSquareWarningIcon = solarIcon(
  solar.chatRoundWarning,
  "MessageSquareWarningIcon",
);
export const MessagesSquareIcon = solarIcon(solar.chatRoundDots, "MessagesSquareIcon");
export const MinimizeIcon = solarIcon(solar.minimize, "MinimizeIcon");
export const MinusIcon = solarIcon(solar.minus, "MinusIcon");
export const MonitorIcon = solarIcon(solar.monitor, "MonitorIcon");
export const MoonIcon = solarIcon(solar.moon, "MoonIcon");
export const MoreVerticalIcon = solarIcon(solar.menuDotsVertical, "MoreVerticalIcon");
export const MousePointerIcon = solarIcon(solar.cursor, "MousePointerIcon");
export const MousePointerClickIcon = solarIcon(solar.cursorSquare, "MousePointerClickIcon");
export const OctagonAlertIcon = solarIcon(solar.danger, "OctagonAlertIcon");
export const PackageIcon = solarIcon(solar.box, "PackageIcon");
export const PackagePlusIcon = solarIcon(solar.boxMinimalistic, "PackagePlusIcon");
export const PaintbrushIcon = solarIcon(solar.paintBrush, "PaintbrushIcon");
export const PaletteIcon = solarIcon(solar.palette, "PaletteIcon");
export const PanelBottomIcon = solarIcon(solar.panelBottom, "PanelBottomIcon");
export const PanelLeftIcon = solarIcon(solar.panelLeft, "PanelLeftIcon");
export const PanelRightIcon = solarIcon(solar.panelRight, "PanelRightIcon");
export const PaperclipIcon = solarIcon(solar.paperclip, "PaperclipIcon");
export const PenLineIcon = solarIcon(solar.pen2, "PenLineIcon");
export const PencilIcon = solarIcon(solar.pen, "PencilIcon");
export const PencilRulerIcon = solarIcon(solar.rulerPen, "PencilRulerIcon");
export const PictureInPictureIcon = solarIcon(solar.pip, "PictureInPictureIcon");
export const PilcrowIcon = solarIcon(solar.paragraphSpacing, "PilcrowIcon");
export const PinIcon = solarIcon(solar.pin, "PinIcon");
export const PinOffIcon = solarIcon(solar.pin, "PinOffIcon");
export const PlayIcon = solarIcon(solar.play, "PlayIcon");
export const PlugIcon = solarIcon(solar.plugCircle, "PlugIcon");
export const PlusIcon = solarIcon(solar.add, "PlusIcon");
export const PowerIcon = solarIcon(solar.power, "PowerIcon");
export const PresentationIcon = solarIcon(solar.presentationGraph, "PresentationIcon");
export const QrCodeIcon = solarIcon(solar.qrCode, "QrCodeIcon");
export const QuoteIcon = solarIcon(solar.quote, "QuoteIcon");
export const RadioTowerIcon = solarIcon(solar.station, "RadioTowerIcon");
export const RedoIcon = solarIcon(solar.undoRight, "RedoIcon");
export const ReplyIcon = solarIcon(solar.undoLeft, "ReplyIcon");
export const RefreshCwIcon = solarIcon(solar.refresh, "RefreshCwIcon");
export const RocketIcon = solarIcon(solar.rocket, "RocketIcon");
export const RotateCcwIcon = solarIcon(solar.restart, "RotateCcwIcon");
export const RotateCwIcon = solarIcon(solar.refresh, "RotateCwIcon");
export const RouteIcon = solarIcon(solar.route, "RouteIcon");
export const Rows3Icon = solarIcon(solar.rows3, "Rows3Icon");
export const ScreenRotationIcon = solarIcon(solar.smartphoneRotateAngle, "ScreenRotationIcon");
export const ScaleIcon = solarIcon(solar.scale, "ScaleIcon");
export const SearchIcon = solarIcon(solar.magnifer, "SearchIcon");
export const SendIcon = solarIcon(solar.plain, "SendIcon");
export const ServerIcon = solarIcon(solar.server, "ServerIcon");
export const Settings2Icon = solarIcon(solar.tuning2, "Settings2Icon");
export const SettingsIcon = solarIcon(solar.settings, "SettingsIcon");
export const ShieldAlertIcon = solarIcon(solar.shieldWarning, "ShieldAlertIcon");
export const ShieldCheckIcon = solarIcon(solar.shieldCheck, "ShieldCheckIcon");
export const ShieldIcon = solarIcon(solar.shield, "ShieldIcon");
export const ShieldQuestionIcon = solarIcon(solar.shieldKeyhole, "ShieldQuestionIcon");
export const SlidersHorizontalIcon = solarIcon(solar.tuning, "SlidersHorizontalIcon");
export const SmartphoneIcon = solarIcon(solar.smartphone, "SmartphoneIcon");
export const SmilePlusIcon = solarIcon(solar.smileCircle, "SmilePlusIcon");
export const SnapShotIcon = solarIcon(solar.objectScan, "SnapShotIcon");
export const SparklesIcon = solarIcon(solar.stars, "SparklesIcon");
export const SquareIcon = solarIcon(solar.stop, "SquareIcon");
export const SquareCodeIcon = solarIcon(solar.codeSquare, "SquareCodeIcon");
export const SquareMenuIcon = solarIcon(solar.hamburgerMenu, "SquareMenuIcon");
export const SquarePenIcon = solarIcon(solar.penNewSquare, "SquarePenIcon");
export const SquareSplitHorizontalIcon = solarIcon(solar.columns2, "SquareSplitHorizontalIcon");
export const SquareSplitVerticalIcon = solarIcon(solar.rows2, "SquareSplitVerticalIcon");
export const SshIcon = solarIcon(solar.key, "SshIcon");
export const StarIcon = solarIcon(solar.star, "StarIcon");
export const SunIcon = solarIcon(solar.sun, "SunIcon");
export const TagIcon = solarIcon(solar.tag, "TagIcon");
export const TargetIcon = solarIcon(solar.target, "TargetIcon");
export const TerminalIcon = solarIcon(solar.command, "TerminalIcon");
export const TextIcon = solarIcon(solar.text, "TextIcon");
export const TextSearchIcon = solarIcon(solar.fileSearch, "TextSearchIcon");
export const TextWrapIcon = solarIcon(solar.listArrowDown, "TextWrapIcon");
export const TrashIcon = solarIcon(solar.trashBinMinimalistic, "TrashIcon");
export const TrendingDownIcon = solarIcon(solar.graphDown, "TrendingDownIcon");
export const TrendingUpIcon = solarIcon(solar.graphUp, "TrendingUpIcon");
export const TriangleAlertIcon = solarIcon(solar.dangerTriangle, "TriangleAlertIcon");
export const UndoIcon = solarIcon(solar.undoLeft, "UndoIcon");
export const UnlinkIcon = solarIcon(solar.unlink, "UnlinkIcon");
export const UnplugIcon = solarIcon(solar.unlinkMinimalistic, "UnplugIcon");
export const UploadIcon = solarIcon(solar.upload, "UploadIcon");
export const UserCheckIcon = solarIcon(solar.userCheck, "UserCheckIcon");
export const UserLockIcon = solarIcon(solar.shieldUser, "UserLockIcon");
export const UserPlusIcon = solarIcon(solar.userPlus, "UserPlusIcon");
export const UserRoundIcon = solarIcon(solar.userRounded, "UserRoundIcon");
export const UserRoundXIcon = solarIcon(solar.userCrossRounded, "UserRoundXIcon");
export const UsersIcon = solarIcon(solar.usersGroupRounded, "UsersIcon");
export const WifiOffIcon = solarIcon(solar.wiFiOff, "WifiOffIcon");
export const WorkflowIcon = solarIcon(solar.structure, "WorkflowIcon");
export const WrenchIcon = solarIcon(solar.settingsMinimalistic, "WrenchIcon");
export const XIcon = solarIcon(solar.close, "XIcon");
export const ZapIcon = solarIcon(solar.bolt, "ZapIcon");
export const TableIcon = solarIcon(solar.table, "TableIcon");
export const ChevronsDownUpIcon = solarIcon(solar.chevronsDownUp, "ChevronsDownUpIcon");
export const PanelLeftCloseIcon = solarIcon(solar.panelLeftClose, "PanelLeftCloseIcon");
export const LockOpenIcon = solarIcon(solar.lockUnlocked, "LockOpenIcon");
export const ListPlusIcon = solarIcon(solar.listPlus, "ListPlusIcon");
export const VolumeIcon = solarIcon(solar.volumeLoud, "VolumeIcon");
export const VolumeOffIcon = solarIcon(solar.volumeCross, "VolumeOffIcon");
