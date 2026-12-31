// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The glyphs the chat's controls draw, from the hub's own icon set. A glyph
 * names no size of its own, so the control it sits in sizes it.
 */
import { Icon, type IconName } from '../../kit/icon.tsx';
import { cn } from './cn.ts';

export interface GlyphProps {
  readonly className?: string | undefined;
}

function glyph(name: IconName, turn?: string) {
  return function Glyph({ className }: GlyphProps) {
    const classes = cn(turn, className);
    return classes ? <Icon name={name} className={classes} /> : <Icon name={name} />;
  };
}

export const CloseIcon = glyph('close');
export const CheckIcon = glyph('check');
export const SearchIcon = glyph('search');
export const CopyIcon = glyph('copy');
export const ChevronDownIcon = glyph('chevron');
export const ChevronUpIcon = glyph('chevron', 'rotate-180');
export const ChevronRightIcon = glyph('right');
export const ChevronLeftIcon = glyph('left');
export const UpDownIcon = glyph('updown');
export const ErrorIcon = glyph('error');
export const WarningIcon = glyph('warn');
export const InfoIcon = glyph('info');
export const RefreshIcon = glyph('refresh');
export const ShrinkIcon = glyph('shrink');
export const BackgroundIcon = glyph('layers');
export const BellIcon = glyph('bell');
export const GlobeIcon = glyph('globe');
export const ShieldIcon = glyph('guard');
export const WrapTextIcon = glyph('wrap');
export const LightbulbIcon = glyph('bulb');
export const FlagIcon = glyph('flag');
export const ChatIcon = glyph('chat');
export const ChatsIcon = glyph('chats');
export const EyeIcon = glyph('eye');
export const CodeIcon = glyph('code');
export const TerminalIcon = glyph('terminal');
export const MailIcon = glyph('mail');
export const PeopleIcon = glyph('users');
export const DiagramIcon = glyph('diagram');
export const PlayIcon = glyph('play');
export const PauseIcon = glyph('pause');
export const PausedIcon = glyph('paused');
export const FinishedIcon = glyph('finished');
export const OpenIcon = glyph('open');
export const BrainIcon = glyph('brain');
export const SquarePenIcon = glyph('pen');
export const PencilIcon = glyph('pencil');
export const QuoteIcon = glyph('quote');
export const WrenchIcon = glyph('wrench');
export const HammerIcon = glyph('hammer');
export const QueueIcon = glyph('plus');
export const SendNowIcon = glyph('steer');
export const PlanIcon = glyph('road');
export const ActIcon = glyph('wrench');
export const LockIcon = glyph('lock');
export const ClockIcon = glyph('clock');
export const EraserIcon = glyph('eraser');
export const ArrowIcon = glyph('arrow');
export const TypeIcon = glyph('type');
export const UndoIcon = glyph('undo');
export const DownloadIcon = glyph('export');
export const EllipsisIcon = glyph('more');
export const BookmarkIcon = glyph('bookmark');
export const RecordIcon = glyph('record');
export const FileIcon = glyph('page');
export const PaperclipIcon = glyph('clip');
export const BotIcon = glyph('bot');
export const ComputerIcon = glyph('monitor');
export const BriefcaseIcon = glyph('briefcase');
export const ExpandIcon = glyph('expand');
export const MinusIcon = glyph('minus');
export const ForkIcon = glyph('fork');
export const ThumbUpIcon = glyph('thumb-up');
export const ThumbDownIcon = glyph('thumb-down');
export const PlusIcon = glyph('plus');
export const ListTreeIcon = glyph('tree');
export const StopIcon = glyph('stop');
export const PinIcon = glyph('pin');
export const TrashIcon = glyph('trash');
export const PanelIcon = glyph('panel');
export const LinkIcon = glyph('link');
export const ListIcon = glyph('list');
export const GripIcon = glyph('grip');
export const SlidersIcon = glyph('sliders');
export const DetailsIcon = glyph('menu');
