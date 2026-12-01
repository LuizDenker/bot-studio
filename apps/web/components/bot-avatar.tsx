'use client';

import {
  resolveSpherePersonality,
  SPHERE_PALETTES,
  type SphereAccessory,
  type SphereEyeStyle,
  type SphereMouthStyle,
  type SpherePalette,
  type SpherePersonality,
} from '@bothub/shared';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
} from 'react';
import { cn } from '@/lib/utils';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** Evita repetir requisições de imagens explicitamente informadas que falharam. */
const missingImages = new Set<string>();

const SIZES: Record<AvatarSize, string> = {
  xs: 'h-9 w-9',
  sm: 'h-12 w-12',
  md: 'h-16 w-16',
  lg: 'h-20 w-20 sm:h-24 sm:w-24',
  xl: 'h-36 w-36 sm:h-44 sm:w-44 lg:h-52 lg:w-52 xl:h-60 xl:w-60',
};

function Eyes({ style, palette }: { style: SphereEyeStyle; palette: SpherePalette }) {
  if (style === 'visor') {
    return (
      <>
        <rect
          className="bot-face__visor"
          x="21"
          y="28"
          width="54"
          height="28"
          rx="12"
          fill={palette.screen}
          opacity="0.94"
        />
        <rect
          className="bot-face__visor"
          x="23"
          y="30"
          width="50"
          height="24"
          rx="10"
          fill="none"
          stroke={palette.rim}
          strokeOpacity="0.42"
        />
        <circle className="bot-face__eye bot-face__eye-left" cx="38" cy="43" r="3.4" fill={palette.ink} />
        <circle className="bot-face__eye bot-face__eye-right" cx="58" cy="43" r="3.4" fill={palette.ink} />
        <path d="M30 38 Q48 31 66 38" fill="none" stroke={palette.light} strokeOpacity="0.35" strokeWidth="1.4" />
      </>
    );
  }

  if (style === 'bars') {
    return (
      <>
        <rect className="bot-face__eye bot-face__eye-left" x="32" y="35" width="7" height="15" rx="3.5" fill={palette.ink} />
        <rect className="bot-face__eye bot-face__eye-right" x="57" y="35" width="7" height="15" rx="3.5" fill={palette.ink} />
      </>
    );
  }

  if (style === 'equalizer') {
    return (
      <g fill={palette.ink}>
        <rect className="bot-face__bar" x="31" y="38" width="5.5" height="12" rx="2.75" />
        <rect className="bot-face__bar" x="45.25" y="31" width="5.5" height="26" rx="2.75" />
        <rect className="bot-face__bar" x="59.5" y="36" width="5.5" height="16" rx="2.75" />
      </g>
    );
  }

  return (
    <>
      <circle className="bot-face__eye bot-face__eye-left" cx="36" cy="43" r="4.4" fill={palette.ink} />
      <circle className="bot-face__eye bot-face__eye-right" cx="60" cy="43" r="4.4" fill={palette.ink} />
      <circle className="bot-face__spark" cx="37.5" cy="41.3" r="1.4" opacity="0.85" />
      <circle className="bot-face__spark" cx="61.5" cy="41.3" r="1.4" opacity="0.85" />
      <path d="M31 34 Q48 30 65 34" fill="none" stroke={palette.light} strokeOpacity="0.4" strokeWidth="1.6" strokeLinecap="round" />
    </>
  );
}

function Mouth({ style, palette }: { style: SphereMouthStyle; palette: SpherePalette }) {
  const idle =
    style === 'wave'
      ? 'M34 66 Q41 60 48 66 T62 66'
      : style === 'smile'
        ? 'M36 63 Q48 73 60 63'
        : 'M39 66 H57';
  const live =
    style === 'wave'
      ? 'M33 66 Q40 57 47 66 T61 66'
      : style === 'smile'
        ? 'M34 62 Q48 76 62 62'
        : 'M37 65 Q48 72 59 65';

  return (
    <g fill="none" stroke={palette.ink} strokeWidth="3" strokeLinecap="round">
      <path className="bot-face__mouth bot-face__mouth--idle" d={idle} />
      <path className="bot-face__mouth bot-face__mouth--live" d={live} />
    </g>
  );
}

function Accessory({ style, palette }: { style: SphereAccessory; palette: SpherePalette }) {
  if (style === 'antenna') {
    return (
      <g className="bot-face__antenna" stroke={palette.rim} strokeWidth="2.5" strokeLinecap="round">
        <path d="M38 12 L33 5" />
        <circle cx="33" cy="5" r="2.8" fill={palette.rim} stroke="none" />
        <path d="M58 12 L63 5" />
        <circle cx="63" cy="5" r="2.8" fill={palette.rim} stroke="none" />
      </g>
    );
  }

  if (style === 'headphones') {
    return (
      <g fill="none" stroke={palette.rim} strokeWidth="3" strokeLinecap="round">
        <path d="M16 49 A32 32 0 0 1 80 49" />
        <rect x="12" y="45" width="7.5" height="15" rx="3" fill={palette.rim} />
        <rect x="76.5" y="45" width="7.5" height="15" rx="3" fill={palette.rim} />
      </g>
    );
  }

  if (style === 'studio') {
    return (
      <g stroke={palette.rim} strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M28 22 Q25 12 36 12" />
        <rect x="32" y="8" width="12" height="17" rx="5" fill={palette.rim} fillOpacity="0.85" />
        <circle cx="67" cy="18" r="3.4" />
        <line className="bot-face__dial" x1="67" y1="18" x2="67" y2="14.5" />
        <circle cx="76" cy="25" r="2" fill={palette.rim} fillOpacity="0.7" stroke="none" />
      </g>
    );
  }

  return (
    <g transform="translate(48 18)">
      <circle r="6.5" fill="none" stroke={palette.rim} strokeWidth="2" />
      <line
        className="bot-face__dial"
        x1="0"
        y1="0"
        x2="0"
        y2="-5.5"
        stroke={palette.rim}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>
  );
}

/**
 * Esfera 3D determinística: o SVG volumétrico é a forma canônica e evita
 * requisições a arquivos opcionais que não existem no deploy. Uma imagem local
 * só entra em cena quando explicitamente informada por `image`.
 * O avatar é decorativo; o rótulo fica no elemento que o envolve.
 */
export function BotAvatar({
  seed,
  kind,
  size = 'md',
  active = false,
  image,
  personality,
  className,
  ...props
}: {
  seed: string;
  kind?: string;
  size?: AvatarSize;
  active?: boolean;
  /** Sobrescreve o caminho calculado; `null` força o fallback SVG. */
  image?: string | null;
  /** Personalidade assinada pelo domínio; sem ela, o elenco é resolvido por seed/kind. */
  personality?: SpherePersonality;
} & HTMLAttributes<HTMLSpanElement>) {
  const resolved = personality ?? resolveSpherePersonality(seed, kind);
  const palette = SPHERE_PALETTES[resolved.palette];
  const face = resolved.face;
  const src = image === null ? null : image ?? null;
  const gradientId = `sphere-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const [imageFailed, setImageFailed] = useState(() => Boolean(src && missingImages.has(src)));
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setImageFailed(Boolean(src && missingImages.has(src)));
    // O erro pode acontecer antes da hidratação; nesse caso o onError do React
    // não dispara, então conferimos o resultado da imagem depois de montar.
    const element = imageRef.current;
    if (src && element?.complete && element.naturalWidth === 0) {
      missingImages.add(src);
      setImageFailed(true);
    }
  }, [src]);

  const showImage = Boolean(src) && !imageFailed;

  const sphereStyle = {
    '--bot-light': palette.light,
    '--bot-body': palette.body,
    '--bot-shadow': palette.shadow,
    '--bot-rim': palette.rim,
    '--bot-glow': palette.glow,
  } as CSSProperties;

  return (
    <span
      className={cn(
        'bot-avatar relative inline-grid shrink-0 place-items-center rounded-full',
        SIZES[size],
        active && 'bot-avatar--active ring-2 ring-accent/80 ring-offset-2 ring-offset-background',
        className,
      )}
      style={sphereStyle}
      title={resolved.voice}
      aria-hidden="true"
      {...props}
    >
      {showImage ? (
        // Imagem local opcional com fallback SVG determinístico; next/image não se aplica.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          ref={imageRef}
          src={src ?? undefined}
          alt=""
          decoding="async"
          draggable={false}
          onError={() => {
            if (src) missingImages.add(src);
            setImageFailed(true);
          }}
          className="bot-avatar__img"
        />
      ) : (
        <svg viewBox="0 0 96 96" className="h-full w-full" focusable="false">
          <defs>
            <radialGradient id={`${gradientId}-body`} cx="30%" cy="20%" r="85%">
              <stop offset="0%" stopColor={palette.light} />
              <stop offset="45%" stopColor={palette.body} />
              <stop offset="100%" stopColor={palette.shadow} />
            </radialGradient>
            <linearGradient id={`${gradientId}-ring`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={palette.rim} stopOpacity="0.75" />
              <stop offset="55%" stopColor={palette.rim} stopOpacity="0.08" />
              <stop offset="100%" stopColor={palette.light} stopOpacity="0.4" />
            </linearGradient>
          </defs>

          <circle
            cx="48"
            cy="48"
            r="44"
            fill={`url(#${gradientId}-body)`}
            stroke={palette.rim}
            strokeOpacity="0.6"
            strokeWidth="2"
          />
          <ellipse
            cx="48"
            cy="48"
            rx="40"
            ry="23"
            fill="none"
            stroke={`url(#${gradientId}-ring)`}
            strokeWidth="1.6"
            transform="rotate(-18 48 48)"
          />
          <path d="M13 63 Q48 91 83 63" fill="none" stroke={palette.shadow} strokeOpacity="0.55" strokeWidth="7" />
          <ellipse className="bot-avatar__specular" cx="34" cy="26" rx="17" ry="9" opacity="0.22" transform="rotate(-28 34 26)" />
          <circle cx="48" cy="48" r="37" fill="none" stroke={palette.rim} strokeOpacity="0.2" strokeWidth="1" />

          <Accessory style={face.accessory} palette={palette} />
          <Eyes style={face.eyes} palette={palette} />
          <Mouth style={face.mouth} palette={palette} />
        </svg>
      )}
    </span>
  );
}
