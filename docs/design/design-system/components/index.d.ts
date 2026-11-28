// ezgym components: window.EZ. Every component is a function that returns an HTML string.
export type IconName = 'check'|'back'|'next'|'pause'|'play'|'plus'|'minus'|'close'|'skip'|'swap'|'sliders'|'print'|'star'|'trash'|'undo'|'today'|'history'|'program'|'more'|'timer';
export type SetKind = 'bar'|'warmup'|'work'|'amrap'|'fsl'|'partner'|'aux';
export type SetState = 'todo'|'current'|'done'|'skipped'|'missed';
export interface SetItem { kind: SetKind; state?: SetState; group?: string; weight?: number; reps?: number }
export type Plate = 55|45|35|25|10|5|2.5|1.25;

export interface ButtonProps { label?: string; variant?: 'primary'|'secondary'|'ghost'|'destructive'; icon?: IconName; size?: 'lg'|'cover'; block?: boolean; disabled?: boolean }
export declare function Button(props: ButtonProps): string;
export interface IconButtonProps { icon: IconName; label: string; size?: 'cover'; active?: boolean; tone?: 'red'; hideLabel?: boolean }
export declare function IconButton(props: IconButtonProps): string;
export interface StepperProps { kind?: 'weight'|'reps'|'amrap'; value: number|string; unit?: string; step?: number; min?: number; target?: number; size?: 'cover'; label?: string }
export declare function Stepper(props: StepperProps): string;
export interface ChipProps { label: string; tone?: 'amrap'|'green'|'red'|'muted'; icon?: IconName; tap?: boolean; selected?: boolean }
export declare function Chip(props: ChipProps): string;
export interface ToggleProps { on: boolean; label?: string; size?: 'cover' }
export declare function Toggle(props: ToggleProps): string;
export interface EmptyStateProps { title: string; body?: string; icon?: IconName; size?: 'compact'; attrs?: string }
export declare function EmptyState(props: EmptyStateProps): string;
export interface SetRingProps { sets: SetItem[]; centre?: string; id?: string; label?: string; labels?: boolean }
export declare function SetRing(props: SetRingProps): string;
export interface LiftCardProps { kind?: 'add'; name?: string; sets?: SetItem[]; topWeight?: number; top?: string; topAmrap?: boolean; last?: string; legend?: string; done?: boolean; result?: string; resultTone?: 'green'|'red' }
export declare function LiftCard(props: LiftCardProps): string;
export interface TimerDisplayProps { elapsed: string; target: string; state?: 'resting'|'over'|'paused'; over?: string }
export declare function TimerDisplay(props: TimerDisplayProps): string;
export interface HalfBarProps { plates: Plate[]; add?: Plate[]; remove?: Plate[]; variant?: 'bar'|'pulley'; bar?: number; steps?: boolean; caption?: boolean }
export declare function HalfBar(props: HalfBarProps): string;
export interface PlateListProps { plates?: Plate[]; add?: Plate[]; remove?: Plate[]; caption?: string; size?: 'lg'; empty?: string }
export declare function PlateList(props: PlateListProps): string;
export interface TabBarProps { active?: 'today'|'history'|'program' }
export declare function TabBar(props: TabBarProps): string;
export interface ListRowProps { title: string; meta?: string; trail?: string; lead?: string; chevron?: boolean; size?: 'cover' }
export declare function ListRow(props: ListRowProps): string;
export interface ProposalCardProps { kind: string; subject: string; from?: string; to?: string; was?: string; now?: string; reason?: string }
export declare function ProposalCard(props: ProposalCardProps): string;
export interface TimelineBlock { name: string; detail: string; state?: 'done'|'current'|'future'; here?: string; weeks?: ('done'|'current'|'todo')[]; trail?: string }
export interface TimelineProps { blocks: TimelineBlock[] }
export declare function Timeline(props: TimelineProps): string;
export interface BottomSheetProps { title: string; meta?: string; body?: string }
export declare function BottomSheet(props: BottomSheetProps): string;
export interface DialogProps { title: string; body: string; confirm?: string; cancel?: string; destructive?: boolean }
export declare function Dialog(props: DialogProps): string;
export interface ToastProps { text: string; action?: string; left?: number }
export declare function Toast(props: ToastProps): string;
export interface CoverBandProps { zone?: boolean }
export declare function CoverBand(props: CoverBandProps): string;
declare global { interface Window { EZ: { icon(name: IconName, size?: number): string; Option(p: { title: string; meta?: string; more?: boolean }): string; sample: { squat(current: number): SetItem[] };
  Button: typeof Button; IconButton: typeof IconButton; Stepper: typeof Stepper; Chip: typeof Chip; SetRing: typeof SetRing; LiftCard: typeof LiftCard; TimerDisplay: typeof TimerDisplay; HalfBar: typeof HalfBar; PlateList: typeof PlateList; TabBar: typeof TabBar; ListRow: typeof ListRow; ProposalCard: typeof ProposalCard; Timeline: typeof Timeline; BottomSheet: typeof BottomSheet; Dialog: typeof Dialog; Toast: typeof Toast; CoverBand: typeof CoverBand } } }
