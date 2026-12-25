import { useState } from "react";

import { useSize } from "./shared";

/** One point of a scatter: where it stands, its size from 0 to 1, its colour, and the lines of its box under the pointer. */
export interface Point {
    key: string;
    x: number;
    y: number;
    size?: number;
    fill: string;
    lines: string[];
    faded?: boolean;
}

export interface Axis {
    min: number;
    max: number;
    log?: boolean;
    ticks: { value: number; label: string }[];
    title: string;
}

const PAD = { left: 52, right: 12, top: 12, bottom: 40 };
/** The room in pixels that the label of a mark on the bottom axis takes. */
const LABEL_ROOM = 46;

/**
 * A scatter drawn in SVG on two axes, the horizontal one linear or logarithmic, with optional lines across it, such as the
 * average and no change of the BCG matrix. A point under the pointer, or under the focus of the arrow keys, shows its box;
 * a tap calls `onPick`. The chart fills the width and the height left in its card, at least 18rem high, in real pixels,
 * so a bubble stays round.
 */
export function Scatter({ points, x, y, lines = [], label, onPick }: {
    points: Point[];
    x: Axis;
    y: Axis;
    lines?: { axis: "x" | "y"; value: number; label: string }[];
    label: string;
    onPick?: (key: string) => void;
}) {
    const [at, setAt] = useState<number | null>(null);
    const { ref, width: W, height: H } = useSize<HTMLDivElement>();
    const fx = (v: number) => {
        const [a, b, c] = x.log ? [Math.log10(x.min), Math.log10(x.max), Math.log10(Math.max(v, x.min))] : [x.min, x.max, v];
        return PAD.left + ((Math.min(Math.max(c, a), b) - a) / (b - a || 1)) * (W - PAD.left - PAD.right);
    };
    const fy = (v: number) => H - PAD.bottom - ((Math.min(Math.max(v, y.min), y.max) - y.min) / (y.max - y.min || 1)) * (H - PAD.top - PAD.bottom);
    // On a narrow chart only as many labels as stand beside each other without touching
    const every = Math.max(1, Math.ceil((LABEL_ROOM * (x.ticks.length - 1)) / Math.max(1, W - PAD.left - PAD.right)));
    const shown = at === null ? null : points[at];
    const onKey = (e: React.KeyboardEvent) => {
        if (points.length === 0) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            setAt((i) => Math.min(points.length - 1, Math.max(0, (i ?? -1) + (e.key === "ArrowRight" ? 1 : -1))));
        } else if (e.key === "Enter" && shown && onPick) onPick(shown.key);
    };

    return (
        <div ref={ref} className="relative min-h-72 w-full flex-1">
            {W > 0 && H > 0 && (
            <svg
                width={W}
                height={H}
                viewBox={`0 0 ${W} ${H}`}
                className="absolute inset-0 rounded-md text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                role="img"
                aria-label={label}
                tabIndex={0}
                onKeyDown={onKey}
                onMouseLeave={() => setAt(null)}
                onBlur={() => setAt(null)}
            >
                {x.ticks.map((t, i) => (
                    <g key={`x${t.value}`}>
                        <line x1={fx(t.value)} x2={fx(t.value)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-border" />
                        {i % every === 0 && (every === 1 || fx(t.value) + LABEL_ROOM / 2 <= W) && <text x={fx(t.value)} y={H - PAD.bottom + 14} textAnchor="middle" className="fill-muted-foreground">{t.label}</text>}
                    </g>
                ))}
                {y.ticks.map((t) => (
                    <g key={`y${t.value}`}>
                        <line x1={PAD.left} x2={W - PAD.right} y1={fy(t.value)} y2={fy(t.value)} className="stroke-border" />
                        <text x={PAD.left - 6} y={fy(t.value) + 4} textAnchor="end" className="fill-muted-foreground">{t.label}</text>
                    </g>
                ))}
                <text x={(PAD.left + W - PAD.right) / 2} y={H - 6} textAnchor="middle" className="fill-muted-foreground font-semibold">{x.title}</text>
                <text x={12} y={(PAD.top + H - PAD.bottom) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(PAD.top + H - PAD.bottom) / 2})`} className="fill-muted-foreground font-semibold">{y.title}</text>
                {lines.map((l) =>
                    l.axis === "x" ? (
                        <g key={`lx${l.value}`}>
                            <line x1={fx(l.value)} x2={fx(l.value)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-strong-border" strokeWidth={1.5} strokeDasharray="4 3" />
                            <text x={fx(l.value) + 4} y={PAD.top + 10} className="fill-muted-foreground">{l.label}</text>
                        </g>
                    ) : (
                        <g key={`ly${l.value}`}>
                            <line x1={PAD.left} x2={W - PAD.right} y1={fy(l.value)} y2={fy(l.value)} className="stroke-strong-border" strokeWidth={1.5} strokeDasharray="4 3" />
                            <text x={W - PAD.right - 4} y={fy(l.value) - 4} textAnchor="end" className="fill-muted-foreground">{l.label}</text>
                        </g>
                    ),
                )}
                {points.map((p, i) => (
                    <circle
                        key={p.key}
                        cx={fx(p.x)}
                        cy={fy(p.y)}
                        r={3 + (p.size ?? 0.2) * 13}
                        className={`${p.fill} stroke-card ${onPick ? "cursor-pointer" : ""}`}
                        strokeWidth={1}
                        fillOpacity={p.faded ? 0.15 : i === at ? 1 : 0.7}
                        onMouseEnter={() => setAt(i)}
                        onClick={() => onPick?.(p.key)}
                    />
                ))}
                {shown && <circle cx={fx(shown.x)} cy={fy(shown.y)} r={3 + (shown.size ?? 0.2) * 13 + 3} className="fill-none stroke-emphasis-foreground" strokeWidth={2} />}
            </svg>
            )}
            {shown && W > 0 && (
                <div
                    className="pointer-events-none absolute z-10 grid max-w-64 gap-0.5 rounded-lg border border-border bg-card px-3 py-2 text-100 leading-100 shadow-lg"
                    style={{ left: `${(fx(shown.x) / W) * 100}%`, top: `${(fy(shown.y) / H) * 100}%`, transform: `translate(${fx(shown.x) > W / 2 ? "-105%" : "5%"}, -50%)` }}
                    aria-live="polite"
                >
                    {shown.lines.map((l, i) => <span key={i} className={i === 0 ? "font-semibold text-foreground" : "font-numeric text-muted-foreground"}>{l}</span>)}
                </div>
            )}
        </div>
    );
}
