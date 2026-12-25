// インラインSVGアイコン（外部フォント・CDN不使用、Material風の線画）
interface IconProps {
  size?: number;
  className?: string;
}

function base(size: number, className: string | undefined, children: React.ReactNode) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const IconSortDown = ({ size = 22, className }: IconProps) =>
  base(size, className, <path d="M12 4v14m0 0 6-6m-6 6-6-6" />);

export const IconCheckSquare = ({ size = 22, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5.5" />
    </>,
  );

export const IconSearch = ({ size = 22, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>,
  );

// 設定アイコン: 花添付の歯車画像（256×256）を64×64アルファマスクPNG化して埋め込み。
// CSS mask + currentColor でライト/ダーク両テーマのアイコン色に追従する。
const GEAR_MASK =
  'url(data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAADfklEQVR42uWbS0tVURTHf2pECvYw0x7a7WFBI0VKBSEcVPQYGD76IjrQS59EtIZB0mNoio0KLRTNgQ2EopS0MnqYlWHYwH0o5N7Tfq3TPecu2ANhr9f/7r32WussIVqqAOaBjSzrpdqTWLof4nywBpMMwHsNAJaSDMCaBgBrURpUEDEAG7lmV2GEzu8w2FuSywCUW+raZ7B3t6WOMmkAhv4KZK2GvHuFwAK4AqwDH4BhqdMymSFgpQ34z2oEwGC1GMhNZ+Cf9O38dIixfRr8RcBDAwBGFc+/qC9ExrTkL791jWXhPQUMGDi+dfUDJ7PIHtPgdz4JIwbGLgPHFF8HMOXgeKZfs1PJPgK8MeAdsn1vi4FvCUnAdgIrNgnHRkIAKLB9Bi8mwPlWVwE9Hu9y1KvHF4p9MXS+3/dRGo+R8xNS1eDbGHRsPpvUEqa1QH0Mgl6tdD8g159GI5+2GQrv9GDggur7TQKvVc5fDTQA7cABR/ltwF0pdGcdAtMs0KSho0EFMVs9M1LOpxyMSlvo63bQVyMBgG1V1+54nG103pRqaJquLg96bTNRpyi6S5WdjcB51Wb6n3dxzkL/qLL9tCrTS8OanIPAIrDqMRur8whAvUe71lQ/4V6Q1C0IpKLLAldwScDOpULgkICxt2Iis1Lqw8i4gMwnEoZKAfAqJjLFAPglILMoTgCkYiJTDIBGAZlNQrbKPC8Cdi4L2LmASgbuqD++eBTus3lS59GuVTbnlG4T8qW7FDiqStNzKq00VTTnEYAZC/3DwAWVCqeAPTgOXtig3evB+a6oi6FsdMPSkA4Hne2WOgckAKhxuHfdFvquO+hLSb0Yz3Dr1es8j83Ac8fWm1hXuE29GC60qGQ8DZ4hYD9wRjVdqxzlX8Ng2DLv2+KmmWCK3KcqySvwSbXLcpneAZUSJ2AiBs4Hma33fkQ/efx5vJc8HpBojbHzwbrkEgTzekiqlORQsQ0AK8ADwwzvsEK7E4+jqvwZlCwAjrM5FK1LI8B3F+Uuo7InHF+QATbHbTNRJKOyAYWNveoOS5s0VUbRG94Im16b8n2PXMflWwwAaDaQG8m4fEDBV+J14LIhb61gP/EqmsPRPqjMku+gAQDVljrKyWEqMQBge07Wzh4or/9tDuCnxp4fURoUNQAfNfZ8TTIAjzT2PCbBVAG8CAl+8ybdHB/0GzVIMi36sz0iAAAAAElFTkSuQmCC)';

export const IconGear = ({ size = 22, className }: IconProps) => (
  <span
    className={className}
    aria-hidden="true"
    style={{
      display: 'inline-block',
      flex: 'none',
      width: size,
      height: size,
      background: 'currentColor',
      WebkitMaskImage: GEAR_MASK,
      maskImage: GEAR_MASK,
      WebkitMaskSize: 'contain',
      maskSize: 'contain',
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
      WebkitMaskPosition: 'center',
      maskPosition: 'center',
    }}
  />
);

export const IconDoc = ({ size = 24, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M7 3.5h7L19 8v12.5H7z" />
      <path d="M14 3.5V8h5M9.5 12.5h5M9.5 16h5" />
    </>,
  );

export const IconBook = ({ size = 24, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M12 6.5C10.5 5 8 4.5 4.5 4.5v14c3.5 0 6 .5 7.5 2 1.5-1.5 4-2 7.5-2v-14c-3.5 0-6 .5-7.5 2Z" />
      <path d="M12 6.5v14" />
    </>,
  );

export const IconPerson = ({ size = 24, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5 20c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8" />
    </>,
  );

export const IconFeather = ({ size = 24, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M19.5 4.5c-6 .5-11 4-13 10.5L5 20l5-1.5C16.5 16.5 20 11.5 19.5 4.5Z" />
      <path d="M5 20C8 14 12 9.5 17 6" />
    </>,
  );

export const IconPlus = ({ size = 26, className }: IconProps) =>
  base(size, className, <path d="M12 5v14M5 12h14" />);

export const IconDotsVertical = ({ size = 22, className }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="12" cy="5" r="1.9" />
    <circle cx="12" cy="12" r="1.9" />
    <circle cx="12" cy="19" r="1.9" />
  </svg>
);

export const IconDragDots = ({ size = 20, className }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="9" cy="6" r="1.7" />
    <circle cx="15" cy="6" r="1.7" />
    <circle cx="9" cy="12" r="1.7" />
    <circle cx="15" cy="12" r="1.7" />
    <circle cx="9" cy="18" r="1.7" />
    <circle cx="15" cy="18" r="1.7" />
  </svg>
);

export const IconFolder = ({ size = 22, className }: IconProps) =>
  base(
    size,
    className,
    <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5Z" />,
  );

export const IconCopy = ({ size = 20, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>,
  );

export const IconTrash = ({ size = 20, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M4.5 6.5h15M9.5 6V4.5A1.5 1.5 0 0 1 11 3h2a1.5 1.5 0 0 1 1.5 1.5V6M6.5 6.5l1 13h9l1-13M10 10.5v6M14 10.5v6" />
    </>,
  );

export const IconBack = ({ size = 24, className }: IconProps) =>
  base(size, className, <path d="M20 12H5m0 0 6-6m-6 6 6 6" />);

export const IconSave = ({ size = 22, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M5 3.5h11L20.5 8v12.5h-16v-16A1.5 1.5 0 0 1 5 3.5Z" />
      <path d="M8 3.5v5h8v-5M8 20.5v-7h8v7" />
    </>,
  );

export const IconCheckCircle = ({ size = 15, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.3 2.4 2.4 4.6-5.2" />
    </>,
  );

export const IconUndo = ({ size = 22, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M8.5 6 5 9.5 8.5 13" />
      <path d="M5 9.5h9a5.5 5.5 0 0 1 0 11h-3" />
    </>,
  );

export const IconChevronUp = ({ size = 20, className }: IconProps) =>
  base(size, className, <path d="m6 14.5 6-6 6 6" />);

export const IconCalendar = ({ size = 26, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <rect x="4" y="6" width="16" height="14" rx="2" />
      <path d="M4 10.5h16M8.5 4v4M15.5 4v4" />
    </>,
  );

export const IconClose = ({ size = 22, className }: IconProps) =>
  base(size, className, <path d="m6 6 12 12M18 6 6 18" />);

export const IconEdit = ({ size = 20, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M4.5 19.5 5.7 15 16.8 3.9a2.1 2.1 0 0 1 3 3L8.7 18Z" />
      <path d="m14.5 6.2 3.3 3.3" />
    </>,
  );

export const IconLogin = ({ size = 20, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13A1.5 1.5 0 0 1 18.5 20H14" />
      <path d="M10.5 8 14 11.5 10.5 15M14 11.5H4" />
    </>,
  );

export const IconHelp = ({ size = 15, className }: IconProps) =>
  base(
    size,
    className,
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.4A2.6 2.6 0 1 1 12 13.4v1.1M12 17.4h.01" />
    </>,
  );

export const IconDownload = ({ size = 18, className }: IconProps) =>
  base(
    size,
    className,
    <path d="M12 4v11m0 0 5-5m-5 5-5-5M5 20h14" />,
  );

export const IconUpload = ({ size = 18, className }: IconProps) =>
  base(
    size,
    className,
    <path d="M12 15V4m0 0 5 5m-5-5L7 9M5 20h14" />,
  );


export const IconExport = ({ size = 21, className }: IconProps) =>
  base(size, className, <>
    <path d="M12 15V4m0 0L8.5 7.5M12 4l3.5 3.5" />
    <path d="M5 13v6a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6" />
  </>);

export const IconSend = ({ size = 20, className }: IconProps) =>
  base(size, className, <path d="M12 19V6m0 0l-5 5m5-5l5 5" />);

export const IconCheck = ({ size = 20, className }: IconProps) =>
  base(size, className, <path d="M5 12.5l4.5 4.5L19 7.5" />);

export const IconLink = ({ size = 21, className }: IconProps) =>
  base(size, className, <>
    <path d="M14 5h5v5M19 5l-7 7" />
    <path d="M19 13.5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V8A1.5 1.5 0 0 1 6.5 6.5H12" />
  </>);

export const IconList = ({ size = 21, className }: IconProps) =>
  base(size, className, <>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="2.6" />
  </>);

export const IconQuote = ({ size = 21, className }: IconProps) =>
  base(size, className, <>
    <path d="M10 6h10M10 12h10M10 18h10" />
    <path d="m4 9 3 3-3 3" />
  </>);

export const IconCode = ({ size = 21, className }: IconProps) =>
  base(size, className, <path d="m8 7-5 5 5 5M16 7l5 5-5 5" />);
