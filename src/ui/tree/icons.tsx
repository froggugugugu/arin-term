// 画面の小さなアイコン(設計書 §15.2 #12: 自作の少数の SVG。ツリーのほか、上部の帯とサイドバーの道具のボタンも使う)。
// どれも 16×16 の単色の線画で、色は currentColor(CSS で控えめな色を付ける)。
// 飾りなので読み上げない(aria-hidden。意味はボタンの aria-label や行の役割と名前が伝える)。

interface IconProps {
  className?: string;
}

const common = {
  width: 16,
  height: 16,
  viewBox: "0 0 16 16",
  fill: "none",
  "aria-hidden": true,
  focusable: false,
} as const;

/** 開閉の印(右向きの山形。開くと CSS で 90 度回す)。 */
export function ChevronIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M6 4.5 9.5 8 6 11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** フォルダ(薄く塗った面と輪郭)。 */
export function FolderIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path
        d="M1.75 4.25c0-.69.56-1.25 1.25-1.25h3.1l1.4 1.5H13c.69 0 1.25.56 1.25 1.25v6.5c0 .69-.56 1.25-1.25 1.25H3c-.69 0-1.25-.56-1.25-1.25v-8Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M1.75 6.25h12.5" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** ファイル(右上を折った紙)。 */
export function FileIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path
        d="M3.75 2.25c0-.28.22-.5.5-.5h4.6l3.4 3.4v8.6c0 .28-.22.5-.5.5h-7.5a.5.5 0 0 1-.5-.5v-11.5Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M8.75 1.9v3.35h3.35" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

/** リンクの印(アイコンの左下に重ねる小さな曲がった矢印。Finder のエイリアスの印にならう)。 */
export function LinkBadgeIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <rect x="0.5" y="8.5" width="7" height="7" rx="1.75" className="tree-icon__badge-bg" />
      <path d="M2.4 13.6c0-1.9 1-2.8 2.8-2.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M4.1 9.6 5.4 10.8 4.1 12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 隠しファイルを表示(目)。 */
export function EyeIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path
        d="M1.5 8s2.4-4.25 6.5-4.25S14.5 8 14.5 8s-2.4 4.25-6.5 4.25S1.5 8 1.5 8Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** すべて折りたたむ(上下から内へ向かう山形)。 */
export function CollapseAllIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M5 2.75 8 5.5l3-2.75M5 13.25 8 10.5l3 2.75" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 8h10" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** 閉じる(×。知らせを閉じる)。 */
export function CloseIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="m4.5 4.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** サイドバーの開閉(macOS のツールバーのサイドバーの印: 角の丸い枠と、左に寄せた仕切り)。 */
export function SidebarIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.25" stroke="currentColor" strokeWidth="1.1" />
      <path d="M6.25 2.75v10.5" stroke="currentColor" strokeWidth="1.1" />
      <path d="M3.5 5.25h1.25M3.5 7h1.25M3.5 8.75h1.25" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

/** 前へ(左向きの山形。タイル表示の前のページ)。 */
export function ChevronLeftIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M10 3.75 5.75 8 10 12.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 次へ(右向きの山形。タイル表示の次のページ)。 */
export function ChevronRightIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M6 3.75 10.25 8 6 12.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** タブ表示(角の丸い窓と、上端のタブの帯。表示モードの切替)。 */
export function TabsViewIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.1" />
      <path d="M1.75 5.75h12.5M6.25 2.75v3" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** タイル表示(2×2 の角の丸います目。表示モードの切替)。 */
export function TilesViewIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <rect x="2" y="2.5" width="5.25" height="4.75" rx="1.25" stroke="currentColor" strokeWidth="1.1" />
      <rect x="8.75" y="2.5" width="5.25" height="4.75" rx="1.25" stroke="currentColor" strokeWidth="1.1" />
      <rect x="2" y="8.75" width="5.25" height="4.75" rx="1.25" stroke="currentColor" strokeWidth="1.1" />
      <rect x="8.75" y="8.75" width="5.25" height="4.75" rx="1.25" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/**
 * 元に戻す(拡大を解いてタイル表示へ。macOS のフルスクリーンを解く印にならい、右上と左下の角から内へ向かう 2 つの矢印)。
 */
export function RestoreIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path
        d="M9.5 2.75V6.5h3.75M9.5 6.5l4-4M6.5 13.25V9.5H2.75M6.5 9.5l-4 4"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 追加(+。フォルダを追加)。 */
export function PlusIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M8 3.25v9.5M3.25 8h9.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

/** 絞り込み(Xcode のナビゲータの絞り込み欄の印: 円の中に短くなっていく 3 本の線。T59c)。 */
export function FilterIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.1" />
      <path d="M4.75 6h6.5M5.75 8h4.5M6.75 10h2.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** 入力を消す(塗った円の中の ×。macOS の検索欄の消すボタン。T59c)。× の色は CSS の .clear-field-icon__cross で欄の地の色にする。 */
export function ClearFieldIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <circle cx="8" cy="8" r="6" fill="currentColor" />
      <path className="clear-field-icon__cross" d="m5.75 5.75 4.5 4.5m0-4.5-4.5 4.5" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/** 上向きの山形(前の一致へ。ターミナルの検索の帯。T61a)。 */
export function ChevronUpIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M3.75 10 8 5.75 12.25 10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 下向きの山形(次の一致へ。ターミナルの検索の帯。T61a)。 */
export function ChevronDownIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <path d="M3.75 6 8 10.25 12.25 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 虫めがね(ターミナルの検索の帯の入力欄の印。T61a)。 */
export function SearchIcon({ className }: IconProps) {
  return (
    <svg {...common} className={className}>
      <circle cx="7" cy="7" r="4.25" stroke="currentColor" strokeWidth="1.3" />
      <path d="m10.25 10.25 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
