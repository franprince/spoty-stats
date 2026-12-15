import type { SoundtrackTheme } from '../shared/soundtrack';

interface ArtProps {
  theme: SoundtrackTheme;
  color: string;
  frame: number;
}

function Skyline({ frame }: { frame: number }) {
  return (
    <svg
      x={643}
      y={0}
      width={437}
      height={316}
      viewBox="0 0 160 116"
      shapeRendering="crispEdges"
    >
      <defs>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#fff58c" />
          <stop offset="1" stopColor="#ff347c" />
        </linearGradient>
        <pattern
          id="windows"
          width="7"
          height="9"
          patternUnits="userSpaceOnUse"
        >
          <rect width="7" height="9" fill="#1b113c" />
          <path fill="#9861dc" d="M1 1h2v1H1zM4 6h2v1H4z" />
          <path fill="#fb6aa3" d="M4 3h2v1H4z" />
        </pattern>
      </defs>
      {Array.from({ length: 26 }, (_, i) => (
        <rect
          key={i}
          x={(i * 67) % 160}
          y={(i * 31) % 75}
          width="1"
          height="1"
          fill="white"
          opacity={0.55 + 0.4 * Math.sin(frame / 9 + i)}
        />
      ))}
      <circle cx="86" cy="61" r="36" fill="url(#sun)" />
      {[61, 68, 75, 82, 89].map((y, i) => (
        <rect
          key={y}
          x={50}
          y={y}
          width="72"
          height={1 + i * 0.7}
          fill="#341a4c"
        />
      ))}
      {Array.from({ length: 14 }, (_, i) => {
        const x = 160 - ((i * 13 + frame / 5) % 182);
        const y = 64 + ((i * 17) % 34);
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={14}
            height={116 - y}
            fill="url(#windows)"
          />
        );
      })}
    </svg>
  );
}

export function RaceEmblem({
  theme,
  frame,
  color,
  name,
  idle,
}: ArtProps & { name?: string; idle: string }) {
  if (theme === 'night-drive') return <Skyline frame={frame} />;
  if (theme === 'phase-shift')
    return (
      <g
        transform={`translate(857 165) rotate(${frame * 0.6})`}
        fill="none"
        stroke={color}
        strokeWidth={3}
      >
        {Array.from({ length: 32 }, (_, i) => (
          <ellipse
            key={i}
            rx={139}
            ry={47 + 29 * Math.sin((i * Math.PI) / 8 + frame / 50)}
            transform={`rotate(${(i * 180) / 32})`}
          />
        ))}
        <circle r="23" fill="#14141e" stroke="#f4f0e7" strokeWidth="12" />
      </g>
    );
  return (
    <g
      transform={`translate(826 180) rotate(${-7 + 2 * Math.sin(frame / 25)})`}
    >
      <rect
        x="-155"
        y="-98"
        width="310"
        height="196"
        rx="13"
        fill="#201e24"
        stroke="#747178"
        strokeWidth="2"
      />
      <rect x="-134" y="-84" width="268" height="132" rx="6" fill="#f4efdf" />
      <foreignObject x="-120" y="-82" width="240" height="42">
        <div
          style={{
            fontSize: 32,
            lineHeight: '42px',
            color: '#141318',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {name ? '#1 ' + name : idle}
        </div>
      </foreignObject>
      <path d="M-134 0H134" stroke={color} strokeWidth="54" />
      <rect x="-105" y="-31" width="210" height="62" fill="#100f13" rx="31" />
      <path d="M-38 0H38" stroke="#776b63" strokeWidth="29" />
      {[-72, 72].map((x) => (
        <g key={x} transform={`translate(${x} 0) rotate(${frame * 4})`}>
          <circle r="23" fill="#faf4e5" />
          <circle
            r="15"
            fill="#18161a"
            stroke="#18161a"
            strokeWidth="7"
            strokeDasharray="7 9"
          />
        </g>
      ))}
      <path d="M-92 96l13-37H79l13 37" fill="#37353b" stroke="#65636b" />
      {[-60, -37, 37, 60].map((x) => (
        <circle key={x} cx={x} cy="79" r="6" fill="#0b0a0d" />
      ))}
    </g>
  );
}

export function RaceBar({
  theme,
  frame,
  color,
  width,
  height,
}: ArtProps & { width: number; height: number }) {
  const h = height,
    x = width;
  if (theme === 'night-drive') {
    const zoom = Math.min(h / 11, x / 23);
    return (
      <g shapeRendering="crispEdges">
        <path
          d="M0 0H800"
          stroke="#504076"
          strokeWidth="5"
          strokeDasharray="21 23"
          strokeDashoffset={frame * 4}
        />
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            d={`M0 ${(i - 1.5) * h * 0.17}H${x - 19 * zoom}`}
            stroke={color}
            strokeWidth={h * 0.1}
          />
        ))}
        <path
          d={`M797 ${-h / 2}v${h}m7 0v${-h}`}
          stroke="#bcb4df"
          strokeDasharray={h / 6}
          strokeWidth="7"
        />
        <g transform={`translate(${x} 0) scale(${zoom}) translate(-23 -5)`}>
          <path fill={color} d="M0 8V4h5V2h2V0h7v2h2v2h5v1h2v3z" />
          <path fill="#261d48" d="M6 4V2h4v2zm6 0V2h3v2z" />
          <path fill="white" d="M2 4h17v1H2zM21 5h2v1h-2z" />
          {[5, 17].map((i) => (
            <circle key={i} cx={i} cy={8} r="2" fill="#fff" stroke="#08061a" />
          ))}
        </g>
      </g>
    );
  }
  if (theme === 'phase-shift') {
    const wave = 'q40 -21 80 0t80 0'.repeat(6);
    return (
      <g>
        <path d="M0 0H810" stroke="#17161c" strokeWidth="2" />
        <svg y={-h / 2} width={x} height={h} overflow="hidden">
          <rect width={x} height={h} fill={color} />
          {[-1, 0, 1].map((i) => (
            <path
              key={i}
              d={`M${-((frame * 2) % 160)} ${h * (0.5 + i * 0.18)}${wave}`}
              fill="none"
              stroke="#fff"
              strokeWidth="3"
            />
          ))}
        </svg>
        <g transform={`translate(${x} 0) rotate(${frame * 2})`}>
          <circle r={h * 0.54} fill="#14141e" />
          {[0, 45, 90, 135].map((a) => (
            <path
              key={a}
              d={`M${-h * 0.38} 0h${h * 0.76}`}
              transform={`rotate(${a})`}
              stroke="#fff"
              strokeWidth="4"
            />
          ))}
        </g>
      </g>
    );
  }
  return (
    <g>
      <rect y={-h / 2} width={813} height={h} rx="8" fill="#29272e" />
      <rect y={-h / 2} width={x} height={h} rx="8" fill={color} />
      {x > h * 2 &&
        [0, 1, 2].map((i) => (
          <path
            key={i}
            d={`M${x - h * (0.8 + i * 0.23)} ${-h * 0.5}l${-h * 0.4} ${h}`}
            stroke="#151319"
            strokeWidth={h * 0.1}
          />
        ))}
      <g transform={`translate(${x} 0) rotate(${frame * 4})`}>
        <circle r={h * 0.54} fill="#141317" stroke={color} strokeWidth="3" />
        <circle
          r={h * 0.29}
          fill="#141317"
          stroke={color}
          strokeWidth={h * 0.18}
          strokeDasharray={h * 0.15}
        />
      </g>
    </g>
  );
}
