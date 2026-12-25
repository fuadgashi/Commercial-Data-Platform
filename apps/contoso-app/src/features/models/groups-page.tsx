import { useMemo, useState, type KeyboardEvent } from "react";

import { Table } from "@/features/import/table";
import { Switch } from "@/features/contoso/retailers";
import { useContoso } from "@/hooks/contoso.context";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { formatChange, formatDate, formatEuro, formatMonth, formatMonthLetter, formatShare, formatShortEuro, formatWhole, toModelDate } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { connection, modelsGroups } from "@/queries";
import type { Group, GroupKind, Member, Week } from "@/queries/models/groups";
import type { Filters } from "@/queries/contoso/filters";
import { Scatter, type Point } from "./scatter";
import { CARD, NOTE, STRENGTH, TITLE, useSize, useWords, waiting } from "./shared";

/** The groups from the strongest: D first for the products, A first for the retailers, as the model ranks them. */
const ORDER: Record<GroupKind, string[]> = { item: ["D", "C", "B", "A"], retailer: ["A", "B", "C", "D"] };
const rankOf = (kind: GroupKind, group: string) => Math.max(0, ORDER[kind].indexOf(group));

/**
 * The four groups: the four groups from the strongest, each a tile in its colour with what it holds, its sell-out and its
 * part of it, and its presence and its part of it. How the groups are made in a box under the pointer. A tap picks a
 * group for the chart, the scatter and the table; a second tap lets it go.
 */
function GroupsCard({ kind, groups, picked, onPick }: { kind: GroupKind; groups: Group[]; picked: string | null; onPick: (g: string | null) => void }) {
    const { culture, t } = useWords();
    const sorted = [...groups].sort((a, b) => rankOf(kind, a.group) - rankOf(kind, b.group));
    return (
        <section className={CARD} aria-label={t.groupsTitle}>
            <div title={t.tipMethod}>
                <h2 className={TITLE}>{t.groupsTitle}</h2>
                <p className={NOTE}>{t.kindNote[kind]}</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {sorted.map((g) => {
                    const on = picked === g.group;
                    return (
                        <button
                            key={g.group}
                            type="button"
                            aria-pressed={on}
                            onClick={() => onPick(on ? null : g.group)}
                            className={`grid min-w-0 content-start gap-1 rounded-xl border-2 px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "border-emphasis-foreground bg-muted" : "border-transparent bg-muted/60 hover:bg-muted"} ${picked !== null && !on ? "opacity-60" : ""}`}
                        >
                            <span className="flex items-center gap-2 text-200 leading-200 font-semibold text-foreground">
                                <span className={`size-2.5 shrink-0 rounded-full ${STRENGTH[rankOf(kind, g.group)].bg}`} aria-hidden="true" />
                                {t.group} {g.group}
                                <span className="font-normal text-muted-foreground">· {t.members[kind](formatWhole(g.members, culture))}</span>
                            </span>
                            <span className="font-numeric text-400 leading-400 font-bold text-emphasis-foreground">{formatEuro(g.sales, culture)}</span>
                            <span className={`font-numeric ${NOTE}`}>{formatShare(g.sales_share, culture)} {t.ofSellOut}</span>
                            <span className={`font-numeric ${NOTE}`}>{t.presence[kind]}: {formatWhole(g.presence, culture)} · {formatShare(g.presence_share, culture)} {t.ofAll}</span>
                        </button>
                    );
                })}
            </div>
        </section>
    );
}

/** The width in pixels from which the short names of twelve months fit under the weeks; a narrower chart shows their letters. */
const SHORT_NAMES_FROM = 448;
/** The room in pixels that the letters of one month take. */
const LETTER_ROOM = 20;

/** A round top for a scale: 1, 2, 2,5 or 5 of a power of ten at or above `value`, split in `steps` equal steps. */
function niceScale(value: number, steps: number): { max: number; step: number } {
    const raw = Math.max(value, 1) / steps;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
    return { max: Math.ceil(Math.max(value, 1) / step - 1e-9) * step, step };
}

/** A smooth line through the points that never swings past them, as a monotone cubic: no bump above a peak or below zero. */
function monotonePath(points: [number, number][]): string {
    const n = points.length;
    if (n === 0) return "";
    if (n < 3) return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");
    const dx = points.slice(1).map(([x], i) => x - points[i][0]);
    const slope = points.slice(1).map(([, y], i) => (y - points[i][1]) / (dx[i] || 1));
    const tangent = points.map((_, i) => {
        if (i === 0) return slope[0];
        if (i === n - 1) return slope[n - 2];
        return slope[i - 1] * slope[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / slope[i - 1] + (dx[i] + 2 * dx[i - 1]) / slope[i]);
    });
    let d = `M${points[0][0]},${points[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[i + 1];
        const h = dx[i] / 3;
        d += ` C${x0 + h},${y0 + tangent[i] * h} ${x1 - h},${y1 - tangent[i + 1] * h} ${x1},${y1}`;
    }
    return d;
}

interface Series {
    group: string;
    values: (number | null)[];
    rank: number;
    faded: boolean;
    strong: boolean;
}

/**
 * The lines of the weeks on one scale with round marks on the left, the months along the bottom when `months`, a soft
 * fill under a strong line, and at the week `at` a rule across and a dot on each line. The chart is as wide as its card
 * and `height` pixels high, so a dot stays round.
 */
function WeekLines({ weeks, series, height, steps, months, at, onAt, label }: {
    weeks: unknown[];
    series: Series[];
    height: number;
    steps: number;
    months: boolean;
    at: number;
    onAt: (i: number | null) => void;
    label: string;
}) {
    const { culture } = useWords();
    const { ref, width } = useSize<HTMLDivElement>();
    const pad = { left: 60, right: 10, top: 8, bottom: months ? 22 : 6 };
    const top = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
    const scale = niceScale(top, steps);
    const inner = Math.max(1, width - pad.left - pad.right);
    const fx = (i: number) => pad.left + (weeks.length < 2 ? inner / 2 : (i / (weeks.length - 1)) * inner);
    const fy = (v: number | null) => height - pad.bottom - (Math.max(0, v ?? 0) / scale.max) * (height - pad.top - pad.bottom);
    const ticks = Array.from({ length: Math.round(scale.max / scale.step) + 1 }, (_, i) => i * scale.step);
    const monthMarks = weeks
        .map((w, i) => ({ i, date: toModelDate(w) }))
        .filter(({ i, date }, k, all) => date && (i === 0 ? false : all[k - 1].date?.getMonth() !== date.getMonth()));
    // On a phone only as many months as stand beside each other without touching
    const every = width < SHORT_NAMES_FROM ? Math.max(1, Math.ceil((LETTER_ROOM * monthMarks.length) / inner)) : 1;
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        onAt(Math.min(weeks.length - 1, Math.max(0, at + (e.key === "ArrowRight" ? 1 : -1))));
    };
    const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
        const box = e.currentTarget.getBoundingClientRect();
        const i = Math.round(((e.clientX - box.left - pad.left) / inner) * (weeks.length - 1));
        onAt(Math.min(weeks.length - 1, Math.max(0, i)));
    };
    const ordered = [...series].sort((a, b) => Number(a.strong) - Number(b.strong) || b.rank - a.rank);

    return (
        <div ref={ref} className="w-full" style={{ height }}>
            {width > 0 && (
                <svg
                    width={width}
                    height={height}
                    viewBox={`0 0 ${width} ${height}`}
                    className="block rounded-md text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    role="img"
                    aria-label={label}
                    tabIndex={0}
                    onKeyDown={onKey}
                    onMouseMove={onMove}
                    onMouseLeave={() => onAt(null)}
                    onBlur={() => onAt(null)}
                >
                    {ticks.map((v) => (
                        <g key={v}>
                            <line x1={pad.left} x2={width - pad.right} y1={fy(v)} y2={fy(v)} className={v === 0 ? "stroke-strong-border" : "stroke-border"} strokeDasharray={v === 0 ? undefined : "3 3"} />
                            <text x={pad.left - 8} y={fy(v) + 4} textAnchor="end" className="fill-muted-foreground font-numeric">{formatShortEuro(v, culture)}</text>
                        </g>
                    ))}
                    {months && monthMarks.filter((_, k) => k % every === 0).map(({ i, date }) => (
                        <text key={i} x={fx(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground">{width < SHORT_NAMES_FROM ? formatMonthLetter(date as Date, culture) : formatMonth(date as Date, culture)}</text>
                    ))}
                    <line x1={fx(at)} x2={fx(at)} y1={pad.top} y2={height - pad.bottom} className="stroke-strong-border" />
                    {ordered.map((s) => {
                        const points = s.values.map((v, i) => [fx(i), fy(v)] as [number, number]);
                        const line = monotonePath(points);
                        return (
                            <g key={s.group} opacity={s.faded ? 0.2 : 1}>
                                {s.strong && points.length > 1 && (
                                    <path d={`${line} L${points[points.length - 1][0]},${fy(0)} L${points[0][0]},${fy(0)} Z`} className={STRENGTH[s.rank].fill} fillOpacity={0.12} />
                                )}
                                <path d={line} className={`fill-none ${STRENGTH[s.rank].stroke}`} strokeWidth={s.strong ? 2.75 : 2} strokeLinejoin="round" strokeLinecap="round" />
                                <circle cx={fx(at)} cy={fy(s.values[at] ?? null)} r={3.5} className={`${STRENGTH[s.rank].fill} stroke-card`} strokeWidth={1.5} />
                            </g>
                        );
                    })}
                </svg>
            )}
        </div>
    );
}

/**
 * Sell-out by week: each group's sell-out by week over the last twelve months, one smooth line in its colour, with
 * round amounts on the left and the months along the bottom. A switch between one scale for the four groups and a small
 * chart for each group on its own scale, so a small group shows its own ups and downs. A tile over the chart shows one
 * week, the last by default, or the week under the pointer or, once a chart has the focus, the arrow keys, with each
 * group's sell-out and a dot on each line. With a group picked, the other lines fade and the picked line takes a fill.
 */
function WeeksCard({ kind, filters, picked }: { kind: GroupKind; filters: Filters; picked: string | null }) {
    const { culture, t } = useWords();
    const [at, setAt] = useState<number | null>(null);
    const [scale, setScale] = useState<"one" | "each">("one");
    const result = useSemanticModelQuery({ connection, query: modelsGroups.weeksQuery(kind, filters) });
    const { weeks, byGroup } = useMemo(() => {
        const rows = rowsOf<Week>(result.data);
        const keys = [...new Set(rows.map((r) => String(r.week_start)))];
        const map = new Map<string, (number | null)[]>();
        for (const g of ORDER[kind]) map.set(g, keys.map(() => null));
        for (const r of rows) map.get(r.cluster)?.splice(keys.indexOf(String(r.week_start)), 1, r.sales);
        return { weeks: keys.map((k) => rows.find((r) => String(r.week_start) === k)?.week_start), byGroup: map };
    }, [result.data, kind]);
    const shown = Math.max(0, at ?? weeks.length - 1);
    const series = (g: string): Series => ({ group: g, values: byGroup.get(g) ?? [], rank: rankOf(kind, g), faded: picked !== null && picked !== g, strong: picked === g });

    return (
        <section className={CARD} aria-label={t.weeksTitle}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className={TITLE}>{t.weeksTitle}</h2>
                    <p className={NOTE}>{t.weeksNote}</p>
                </div>
                <Switch<"one" | "each"> label={t.scale} value={scale} onChange={setScale} options={[{ id: "one", label: t.scaleOne }, { id: "each", label: t.scaleEach }]} />
            </div>
            {waiting(result.data, "h-64") ?? (
                <>
                    <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-muted/60 px-3 py-2 sm:grid-cols-4" aria-live="polite">
                        <p className="col-span-2 text-100 leading-100 font-semibold text-muted-foreground sm:col-span-4">{t.week} {formatDate(toModelDate(weeks[shown]), culture, true)}</p>
                        {ORDER[kind].map((g) => (
                            <p key={g} className={`grid gap-0.5 ${picked !== null && picked !== g ? "opacity-50" : ""}`}>
                                <span className={`flex items-center gap-1.5 ${NOTE}`}><span className={`size-2 rounded-full ${STRENGTH[rankOf(kind, g)].bg}`} aria-hidden="true" />{t.group} {g}</span>
                                <span className="font-numeric text-300 leading-300 font-bold text-emphasis-foreground">{formatEuro(byGroup.get(g)?.[shown] ?? null, culture)}</span>
                            </p>
                        ))}
                    </div>
                    {scale === "one" ? (
                        <WeekLines weeks={weeks} series={ORDER[kind].map(series)} height={224} steps={4} months at={shown} onAt={setAt} label={t.weeksTitle} />
                    ) : (
                        <div className="grid gap-1">
                            {ORDER[kind].map((g, i) => (
                                <div key={g} className={picked !== null && picked !== g ? "opacity-50" : ""}>
                                    <p className={`flex items-center gap-1.5 pl-1 ${NOTE}`}>
                                        <span className={`size-2 rounded-full ${STRENGTH[rankOf(kind, g)].bg}`} aria-hidden="true" />
                                        {t.group} {g}
                                    </p>
                                    <WeekLines
                                        weeks={weeks}
                                        series={[{ ...series(g), faded: false }]}
                                        height={i === ORDER[kind].length - 1 ? 74 : 54}
                                        steps={2}
                                        months={i === ORDER[kind].length - 1}
                                        at={shown}
                                        onAt={setAt}
                                        label={`${t.weeksTitle}: ${t.group} ${g}`}
                                    />
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

/** Value against presence: each product or retailer as a dot in its group's colour, the value on a logarithmic axis against the presence. With a group picked, the others fade. */
function ScatterCard({ kind, members, picked }: { kind: GroupKind; members: Member[]; picked: string | null }) {
    const { culture, t } = useWords();
    const values = members.map((m) => m.sales ?? 0).filter((v) => v > 0);
    const low = 10 ** Math.floor(Math.log10(Math.max(1, Math.min(...values, 1e9))));
    const high = 10 ** Math.ceil(Math.log10(Math.max(10, ...values)));
    const most = Math.max(1, ...members.map((m) => m.presence ?? 0));
    const step = 10 ** Math.floor(Math.log10(most));
    const yMax = Math.ceil(most / step) * step;
    const points: Point[] = members
        .filter((m) => (m.sales ?? 0) > 0)
        .map((m, i) => ({
            key: `${m.name}-${i}`,
            x: m.sales as number,
            y: m.presence ?? 0,
            size: 0.05,
            fill: STRENGTH[rankOf(kind, m.group)].fill,
            faded: picked !== null && m.group !== picked,
            lines: [m.name ?? "–", `${t.group} ${m.group}`, `${t.colValue}: ${formatEuro(m.sales, culture)}`, `${t.presence[kind]}: ${formatWhole(m.presence, culture)}`],
        }));
    const xTicks = [];
    for (let v = low; v <= high; v *= 10) xTicks.push({ value: v, label: formatShortEuro(v, culture) });
    const yTicks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => ({ value: i * step, label: formatWhole(i * step, culture) }));
    return (
        <section className={CARD} aria-label={t.scatterTitle}>
            <div>
                <h2 className={TITLE}>{t.scatterTitle}</h2>
                <p className={NOTE}>{t.scatterNote[kind]}</p>
            </div>
            <Scatter points={points} label={t.scatterTitle} x={{ min: low, max: high, log: true, ticks: xTicks, title: t.colValue }} y={{ min: 0, max: yMax, ticks: yTicks, title: t.presence[kind] }} />
        </section>
    );
}

/** The growth as the change it is: above 0% green, below red, as the model's change reads. */
function Growth({ value }: { value: number | null }) {
    const { culture } = useWords();
    if (value === null) return <span className="text-muted-foreground">–</span>;
    const tone = value === 0 ? "text-muted-foreground" : value > 0 ? "text-good" : "text-bad";
    return <span className={`font-semibold ${tone}`}>{formatChange(value, culture)}</span>;
}

/**
 * Items or Retailers: one row for each product or retailer with a group, the largest value first: for a product its
 * product family in a column as wide as the name, its group in its colour, its value of the twelve months over a bar on
 * one scale in the colour of its group with its part of the sell-out, its growth this year to date, its presence with its
 * part of the whole, and the day of its last sale with the days since. On a phone the value and the growth. The chips of the groups,
 * the same pick as the tiles; a search by name; every head of numbers sorts.
 */
function MembersCard({ kind, members, picked, onPick }: { kind: GroupKind; members: Member[]; picked: string | null; onPick: (g: string | null) => void }) {
    const { culture, t } = useWords();
    const shown = picked === null ? members : members.filter((m) => m.group === picked);
    const largest = Math.max(1, ...members.map((m) => m.sales ?? 0));
    const chips = [
        { id: "all", label: t.all, count: formatWhole(members.length, culture) },
        ...ORDER[kind].map((g) => ({ id: g, label: `${t.group} ${g}`, count: formatWhole(members.filter((m) => m.group === g).length, culture) })),
    ];
    return (
        <section className={CARD} aria-label={t.membersTitle[kind]}>
            <h2 className={TITLE}>{t.membersTitle[kind]}</h2>
            <Table<Member>
                key={kind}
                rows={shown}
                nameLabel={t.colName[kind]}
                searchLabel={t.colName[kind]}
                sort={{ key: "sales", descending: true }}
                top={<Switch<string> label={t.group} value={picked ?? "all"} onChange={(v) => onPick(v === "all" ? null : v)} options={chips} />}
                columns={[
                    ...(kind === "item"
                        ? [{ key: "detail" as const, label: t.colFamily, text: true, left: true, wide: true, width: "minmax(0,1fr)", render: (m: Member) => <span className="font-sans text-muted-foreground" title={m.detail ?? undefined}>{m.detail ?? "–"}</span> }]
                        : []),
                    {
                        key: "group",
                        label: t.group,
                        text: true,
                        width: "3.5rem",
                        render: (m) => (
                            <span className="inline-flex items-center gap-1.5 font-sans">
                                <span className={`size-2 shrink-0 rounded-full ${STRENGTH[rankOf(kind, m.group)].bg}`} aria-hidden="true" />
                                {m.group}
                            </span>
                        ),
                    },
                    {
                        key: "sales",
                        label: t.colValue,
                        width: "12rem",
                        render: (m) => (
                            <span className="grid gap-1">
                                <span className="font-semibold">{formatEuro(m.sales, culture)}</span>
                                <span className="flex items-center gap-2" title={t.tipSalesShare}>
                                    <span className="block h-1 flex-1 rounded-full bg-muted" aria-hidden="true">
                                        <span className={`block h-full rounded-full ${STRENGTH[rankOf(kind, m.group)].bg}`} style={{ width: `${(Math.max(0, m.sales ?? 0) / largest) * 100}%`, minWidth: 2 }} />
                                    </span>
                                    <span className={`w-11 text-right ${NOTE}`}>{formatShare(m.sales_share, culture)}</span>
                                </span>
                            </span>
                        ),
                    },
                    { key: "growth", label: t.colGrowthYear, tip: t.tipGrowthYear, width: "6.5rem", render: (m) => <Growth value={m.growth} /> },
                    {
                        key: "presence",
                        label: t.colPresence[kind],
                        width: "6rem",
                        wide: true,
                        render: (m) => (
                            <span className="grid" title={t.tipPresenceShare[kind]}>
                                <span>{formatWhole(m.presence, culture)}</span>
                                <span className={NOTE}>{formatShare(m.presence_share, culture)}</span>
                            </span>
                        ),
                    },
                    {
                        key: "days",
                        label: t.colLastSale,
                        tip: t.tipLastSale,
                        width: "7.5rem",
                        wide: true,
                        render: (m) => (
                            <span className="grid">
                                <span>{formatDate(toModelDate(m.last_sale), culture, true)}</span>
                                <span className={NOTE}>{m.days === null ? "–" : t.daysAgo(m.days, formatWhole(m.days, culture))}</span>
                            </span>
                        ),
                    },
                ]}
            />
        </section>
    );
}

/**
 * Models → Groups: the four groups of the products or of the retailers (`queries/models/groups.ts`): the sell-out of
 * the last twelve months, with the filters on the products and no period. A switch at the top between the products and
 * the retailers. From 1400px wide the groups stand across the width, then the weeks beside the scatter, half the width
 * each, the scatter as tall as the weeks, and the table across the width; below, one under the other.
 */
export function GroupsPage() {
    const { t } = useWords();
    const { filters } = useContoso();
    const [kind, setKind] = useState<GroupKind>("item");
    const [picked, setPicked] = useState<string | null>(null);
    const groupsResult = useSemanticModelQuery({ connection, query: modelsGroups.groupsQuery(kind, filters) });
    const membersResult = useSemanticModelQuery({ connection, query: modelsGroups.membersQuery(kind, filters) });
    const groups = useMemo(() => rowsOf<Group>(groupsResult.data), [groupsResult.data]);
    const members = useMemo(() => rowsOf<Member>(membersResult.data), [membersResult.data]);

    return (
        <div className="flex flex-col gap-(--grid-gap)">
            <Switch<GroupKind>
                label={t.groupsTitle}
                value={kind}
                onChange={(next) => {
                    setKind(next);
                    setPicked(null);
                }}
                options={(["item", "retailer"] as const).map((id) => ({ id, label: t.kinds[id] }))}
            />
            {waiting(groupsResult.data, "h-36") ?? <GroupsCard kind={kind} groups={groups} picked={picked} onPick={setPicked} />}
            <div className="grid gap-(--grid-gap) min-[1400px]:grid-cols-2">
                <WeeksCard kind={kind} filters={filters} picked={picked} />
                {waiting(membersResult.data, "h-80") ?? <ScatterCard kind={kind} members={members} picked={picked} />}
            </div>
            {waiting(membersResult.data, "h-80") ?? <MembersCard kind={kind} members={members} picked={picked} onPick={setPicked} />}
        </div>
    );
}
