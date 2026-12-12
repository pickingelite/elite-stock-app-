interface BrandLogoProps {
  alt: string;
  size?: 'sm' | 'md';
}

export function BrandLogo({ alt, size = 'sm' }: BrandLogoProps) {
  const dimensions =
    size === 'sm'
      ? 'w-[86px] h-[38px] sm:w-[104px] sm:h-[46px]'
      : 'w-[132px] h-[58px]';

  return (
    <span className="inline-flex items-center justify-center bg-white rounded-lg px-1.5 sm:px-2 py-1 border border-neutral-200/80 dark:border-neutral-800 shrink-0">
      <span className={`relative block overflow-hidden ${dimensions}`}>
        <img
          src="/assets/aistudio/_____bb3b23c3.png"
          alt={alt}
          referrerPolicy="no-referrer"
          className="absolute max-w-none pointer-events-none select-none"
          style={{
            width: '170%',
            height: 'auto',
            left: '-37.5%',
            top: '-122%',
          }}
        />
      </span>
    </span>
  );
}
