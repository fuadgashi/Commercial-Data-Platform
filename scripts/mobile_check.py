"""mobile_check — space budget and component audit for the PBIR mobile layer.

    python scripts/mobile_check.py            every page
    python scripts/mobile_check.py Month      one page
    python scripts/mobile_check.py --strict   exit 1 on any finding but EXEMPT and CUSTOM

Runs from anywhere in the repo - it locates the *.Report folders itself and, from
outside one, checks every report in the project in turn.

For every visible visual it resolves each component the mobile layer inherits or
overrides, computes the usable content box, and compares it to the demand. The
rules are the ones in docs/report.md, Phone layout, and in this script; a finding is a candidate to confirm in Desktop,
not a verdict.

Reading rules the script depends on:
  * selector-scoped entries are never read as a global value (per-column
    `columnWidth` is declared with selectors).
  * grid width is decided by `columnHeaders.columnAdjustment`, not by summing
    column widths; the standard is 'fixedWidth'.
  * a container title bound to a measure is the header band, not a title-shown
    violation, and its strip is its content, not chrome.
  * reference labels bind through objects.referenceLabel[].properties.value
    (a Measure) keyed by selector.id = field-<guid>, not through queryState.
  * hidden visuals are the bookmark-revealed drawer: checked for tap targets
    and type size, not for layout.
  * tooltip pages are skipped - the phone shows their desktop layout.
"""
import json, glob, os, re, sys, collections
from pathlib import Path


def report_folder():
    """The *.Report folder, whether we were run from it, the repo root or scripts/.
    Outside a report folder with several reports in the project, checks each in turn."""
    here = Path.cwd()
    if (here / 'definition' / 'pages').is_dir():
        return here
    for base in (here, Path(__file__).resolve().parent.parent / 'reports'):
        hit = sorted(base.glob('*.Report/definition/pages'))
        if len(hit) == 1:
            return hit[0].parent.parent
        if hit:
            import subprocess
            worst = 0
            for h in hit:
                report = h.parent.parent
                print(f'=== {report.name}', flush=True)
                worst = max(worst, subprocess.run([sys.executable, __file__, *sys.argv[1:]], cwd=report).returncode)
            sys.exit(worst)
    sys.exit('mobile_check: no *.Report folder found - run inside the project')


os.chdir(report_folder())

LH = 1.3
CHAR_W = 0.55
CANVAS = 324
DATA = {'pivotTable', 'tableEx', 'cardVisual', 'lineClusteredColumnComboChart',
        'clusteredBarChart', 'lineChart', 'barChart', 'clusteredColumnChart',
        'donutChart', 'areaChart', 'gauge'}
CUSTOM_PREFIX = 'htmlContent'
TXT = re.compile(r'(fontSize|textSize|FontSize)$')

# A canvas unit is not a CSS pixel: the 324u canvas maps to the device width, so
# 1u = deviceWidth/324. 25u clears WCAG's 24 CSS px on every common phone;
# 20u clears it only at 390px and wider.
WCAG_TARGET = 24
HOUSE_TARGET = 25
# The named exception: the drawer close icon at 20u, on any page. It is
# the size that is exempt - a close icon under 20u is still a failure.
EXEMPT_TITLES = {
    'Close': (20, "drawer close icon at 20u; 24.1 CSS px at 390px and wider, "
                  "21:1 contrast on an opaque white panel"),
}


def exemption(title, side):
    """(reason) if this control is the documented exception at its documented
    size, else None."""
    hit = EXEMPT_TITLES.get(title)
    if hit and abs(side - hit[0]) < 0.5:
        return hit[1]
    return None


def lit(p):
    try:
        return p['expr']['Literal']['Value']
    except (KeyError, TypeError):
        return None


def num(x):
    if x is None:
        return None
    try:
        return float(str(x).rstrip('LD'))
    except ValueError:
        return None


class V:
    def __init__(self, vdir):
        self.v = json.load(open(vdir + 'visual.json', encoding='utf-8'))
        self.m = json.load(open(vdir + 'mobile.json', encoding='utf-8'))
        self.t = self.v['visual']['visualType']
        self.pos = self.m['position']
        self.hidden = bool(self.v.get('isHidden'))

    def raw(self, obj, prop):
        """selector-less only; mobile wins over desktop. Returns (value, 'M'|'D'|'-')."""
        for bag in ('objects', 'visualContainerObjects'):
            for src, tag in ((self.m.get(bag), 'M'), (self.v['visual'].get(bag), 'D')):
                for e in (src or {}).get(obj, []) or []:
                    if 'selector' in e:
                        continue
                    if prop in (e.get('properties') or {}):
                        return e['properties'][prop], tag
        return None, '-'

    def get(self, obj, prop):
        return lit(self.raw(obj, prop)[0])

    def src(self, obj, prop):
        return self.raw(obj, prop)[1]

    def n(self, obj, prop):
        return num(self.get(obj, prop))

    def maxfont(self, obj, prop='fontSize'):
        """EFFECTIVE size: most specific selector wins, mobile before desktop at
        the same scope."""
        for pred in (lambda sel: sel is not None and 'metadata' in sel,
                     lambda sel: sel is not None and sel.get('id') == 'default',
                     lambda sel: sel is None):
            for bag in ('objects', 'visualContainerObjects'):
                for src in (self.m.get(bag), self.v['visual'].get(bag)):
                    for e in (src or {}).get(obj, []) or []:
                        if not pred(e.get('selector')):
                            continue
                        x = num(lit((e.get('properties') or {}).get(prop)))
                        if x:
                            return x
        return None

    def ref_slots(self):
        """Reference labels bind through objects.referenceLabel[].properties.value
        (a Measure) with selector.id = field-<guid> - not through queryState."""
        ids, meas = set(), []
        for src in (self.m.get('objects'), self.v['visual'].get('objects')):
            for grp in ('referenceLabel', 'referenceLabelTitle',
                        'referenceLabelValue', 'referenceLabelDetail'):
                for e in (src or {}).get(grp, []) or []:
                    sid = (e.get('selector') or {}).get('id', '')
                    if isinstance(sid, str) and sid.startswith('field-'):
                        ids.add(sid)
                    val = (e.get('properties') or {}).get('value')
                    if val and 'Measure' in json.dumps(val):
                        meas.append(val)
        return len(ids), len(meas)

    def roles(self):
        q = self.v['visual'].get('query', {}).get('queryState', {})
        return {k: len(x.get('projections', [])) for k, x in q.items()}

    def title_text(self):
        t, _ = self.raw('title', 'text')
        if t is None:
            return ''
        v = lit(t)
        return v.strip("'") if isinstance(v, str) else '<measure>'

    def title_is_measure(self):
        t, _ = self.raw('title', 'text')
        return t is not None and 'Literal' not in json.dumps(t)

    def page_link(self):
        return self.get('visualLink', 'show') == 'true' and \
            self.get('visualLink', 'type') == "'PageNavigation'"


# The type scale. Total and subtotal rows are left out on
# purpose: they follow the desktop formatting (reset to default on the phone).
SCALE = {'callout': 12, 'above': 9, 'button': 9, 'inside': 8, 'tab': 8, 'caption': 8}
INSIDE = {
    ('pivotTable', 'values', 'fontSize'), ('pivotTable', 'rowHeaders', 'fontSize'),
    ('pivotTable', 'columnHeaders', 'fontSize'), ('pivotTable', 'grid', 'textSize'),
    ('tableEx', 'values', 'fontSize'), ('tableEx', 'columnHeaders', 'fontSize'),
    ('tableEx', 'grid', 'textSize'),
    ('*', 'categoryAxis', 'fontSize'), ('*', 'categoryAxis', 'titleFontSize'),
    ('*', 'valueAxis', 'fontSize'), ('*', 'valueAxis', 'titleFontSize'),
    ('*', 'y2Axis', 'fontSize'), ('*', 'y2Axis', 'secFontSize'),
    ('*', 'legend', 'fontSize'), ('*', 'labels', 'fontSize'),
    ('*', 'labels', 'detailFontSize'), ('*', 'target', 'fontSize'),
    ('cardVisual', 'label', 'fontSize'),
    ('cardVisual', 'referenceLabelTitle', 'titleFontSize'),
    ('cardVisual', 'referenceLabelValue', 'valueFontSize'),
    ('cardVisual', 'referenceLabelDetail', 'detailFontSize'),
    ('slicer', 'items', 'textSize'), ('slicer', 'date', 'textSize'),
    ('slicer', 'header', 'textSize'),
}

# Action buttons are typed by their role on screen, not by visualType. The
# drawer carries its own hierarchy (all hidden actionButtons in the files):
#
#     Section0 ............... 11pt    the drawer's heading
#     Section1 .. Section7 ... 10pt    the menu rows
#     SectionNDescription ..... 9pt    the line under each row
#
# The page-tab strip (visible, PageNavigation link), the slicer captions
# (Slicer1 Caption .. Slicer5 Caption) and the Details links - fill off, sitting
# in a matrix header as text - take 8pt; every other button takes the 9pt tier.
DRAWER = ((r'Section\d+Description$', 9), (r'Section0$', 11), (r'Section\d+$', 10))


def scale_for(vis, grp, prop):
    """(tier label, wanted pt) for this property, or None if it is not typed."""
    t = vis.title_text()
    if grp == 'text' and prop == 'fontSize':
        for pattern, pt in DRAWER:
            if re.match(pattern, t):
                return 'drawer', pt
        if vis.t == 'actionButton' and (re.match(r'Slicer\d Caption$', t)
                                        or (t == 'Details' and vis.get('fill', 'show') == 'false')):
            return 'caption', SCALE['caption']
        if vis.t == 'actionButton' and not vis.hidden and vis.page_link():
            return 'tab', SCALE['tab']
    if (vis.t, grp, prop) in INSIDE or ('*', grp, prop) in INSIDE:
        return 'inside', SCALE['inside']
    if (vis.t, grp, prop) == ('cardVisual', 'value', 'fontSize'):
        return 'callout', SCALE['callout']
    if grp in ('title', 'subTitle') and prop == 'fontSize':
        return 'above', SCALE['above']
    if vis.t in ('actionButton', 'shape') and grp == 'text' and prop == 'fontSize':
        return 'button', SCALE['button']
    return None


def text_scale(vis, pg):
    """Every typed text size against the scale. Runs on hidden visuals too."""
    out = []
    ref = f"{pg}/{vis.t[:24]}" + (' [drawer]' if vis.hidden else '')
    box = f"{vis.pos['width']}x{vis.pos['height']}"
    seen, bad = set(), []
    for bag in ('objects', 'visualContainerObjects'):
        for src in (vis.m.get(bag), vis.v['visual'].get(bag)):
            for grp, arr in (src or {}).items():
                for e in arr or []:
                    for prop in (e.get('properties') or {}):
                        if not TXT.search(prop):
                            continue
                        hit = scale_for(vis, grp, prop)
                        if not hit or (grp, prop) in seen:
                            continue
                        seen.add((grp, prop))
                        # a title nobody shows is not a type defect
                        if grp in ('title', 'subTitle'):
                            sh = vis.get(grp, 'show')
                            if sh == 'false' or (sh is None and vis.t in ('actionButton', 'shape')):
                                continue
                        tier, want = hit
                        cur = vis.maxfont(grp, prop)
                        if cur is not None and cur != want:
                            bad.append(f"{grp}.{prop} {cur:g} (want {want})")
    if bad:
        out.append(('TEXT', ref, box, '; '.join(sorted(bad))))
    return out


FRAME = ('border', 'background', 'padding')
HEADER_ZONE = 250   # content origin: the page header above it is not checked


def frame(vis, pg):
    """On data visuals below the header zone, border, background and padding are
    declared together - all three (values or [] = reset to default) or none.
    Desktop drops an all-empty set on save, and none means the same thing.
    One left out falls to Power BI's system default, not to the theme: the
    wrong border colour and radius. visualHeader is left as it is."""
    if vis.t in ('actionButton', 'shape', 'image', 'textbox') or vis.hidden:
        return []
    if vis.pos['y'] < HEADER_ZONE:
        return []
    vco = vis.m.get('visualContainerObjects') or {}
    have = [k for k in FRAME if k in vco]
    if not have or len(have) == len(FRAME):
        return []
    miss = [k for k in FRAME if k not in have]
    return [('FRAME', f"{pg}/{vis.t[:24]}", f"{vis.pos['width']}x{vis.pos['height']}",
             f"mobile declares {', '.join(have)}; missing {', '.join(miss)}")]


def budget(vis):
    w, h = vis.pos['width'], vis.pos['height']
    eaten = []
    pl, pr = vis.n('padding', 'left') or 0, vis.n('padding', 'right') or 0
    ptop, pb = vis.n('padding', 'top') or 0, vis.n('padding', 'bottom') or 0
    if pl or pr or ptop or pb:
        eaten.append(f"padding {pl:.0f}/{ptop:.0f}/{pr:.0f}/{pb:.0f}")
    w -= pl + pr
    h -= ptop + pb
    if vis.get('border', 'show') == 'true':
        bw = vis.n('border', 'width') or 1
        w -= 2 * bw
        h -= 2 * bw
        eaten.append(f"border {bw:.0f}x2")
    # a measure-bound title IS the visual's content (header button) - not chrome
    if vis.get('title', 'show') != 'false' and not vis.title_is_measure():
        fs = vis.n('title', 'fontSize') or 12
        strip = fs * LH + (vis.n('spacing', 'spaceBelowTitle') or 5)
        h -= strip
        eaten.append(f"title {strip:.0f}")
    if vis.get('subTitle', 'show') == 'true':
        fs = vis.n('subTitle', 'fontSize') or 10
        strip = fs * LH + (vis.n('spacing', 'spaceBelowSubTitle') or 5)
        h -= strip
        eaten.append(f"subtitle {strip:.0f}")
    return w, h, eaten


def target(vis, pg):
    """Tap-target check. Decided by the link, not the visual type: an image or
    shape with a live visualLink is a control."""
    out = []
    if vis.get('visualLink', 'show') != 'true':
        return out
    ref, box = f"{pg}/{vis.t[:24]}", f"{vis.pos['width']}x{vis.pos['height']}"
    side = min(vis.pos['width'], vis.pos['height'])
    name = vis.title_text() or vis.t
    why = exemption(vis.title_text(), side)
    if why:
        out.append(('EXEMPT', ref, box, f"{side:.0f}u target, documented exception - {why}"))
    elif side < WCAG_TARGET:
        out.append(('TARGET', ref, box, f"{name} {side:.0f}u - under WCAG 2.5.8's {WCAG_TARGET} on every device"))
    elif side < HOUSE_TARGET:
        out.append(('TARGET', ref, box, f"{name} {side:.0f}u - clears WCAG but under the {HOUSE_TARGET}u house minimum"))
    return out


def check(vis, pg):
    uw, uh, eaten = budget(vis)
    ref = f"{pg}/{vis.t[:24]}"
    box = f"{vis.pos['width']}x{vis.pos['height']}"

    if uw <= 0 or uh <= 0:
        return [('CONTAINER', ref, box, f"chrome consumes the visual: {', '.join(eaten)}")]

    out = target(vis, pg)

    if vis.t.startswith(CUSTOM_PREFIX):
        return out + [('CUSTOM', ref, box, "custom visual - no layout model; verify in Desktop")]

    if vis.t in ('pivotTable', 'tableEx'):
        fl = vis.roles()
        cols = sum(fl.values()) if vis.t == 'tableEx' else (
            fl.get('Rows', 0) + fl.get('Values', 0) * max(1, fl.get('Columns', 0)))
        # house rule: grids keep their desktop column widths on the phone and
        # scroll sideways - columnAdjustment 'fixedWidth', widths untouched
        adj = vis.get('columnHeaders', 'columnAdjustment')
        if adj != "'fixedWidth'":
            out.append(('GRIDFIT', ref, box,
                        f"columnAdjustment {adj} from {vis.src('columnHeaders','columnAdjustment')} "
                        f"- the standard is 'fixedWidth' ({cols} cols)"))
        vfs = vis.n('values', 'fontSize') or 10
        hfs = vis.n('columnHeaders', 'fontSize') or 10
        rowh = max(vfs, hfs) * LH + (vis.n('grid', 'rowPadding') or 3)
        rows_fit = int((uh - rowh) // rowh)
        if rows_fit < 6:
            out.append(('ROWS', ref, box, f"row {rowh:.0f}u -> {rows_fit} data rows in {uh:.0f}u"))
        if vis.get('visualHeader', 'show') == 'false':
            out.append(('FOCUS', ref, box,
                        f"visualHeader.show=false from {vis.src('visualHeader','show')} "
                        f"- no ellipsis, so no focus mode on a {cols}-column grid"))

    elif vis.t == 'cardVisual':
        tiles = sum(vis.roles().values()) or 1
        cols = vis.n('layout', 'columnCount') or 1
        rows = vis.n('layout', 'rowCount') or -(-tiles // int(cols))
        mt = vis.n('layout', 'maxTiles')
        cell = vis.n('layout', 'cellPadding') or 0
        fixed = vis.get('layout', 'showFixedSize') == 'true'
        fh, fw = vis.n('layout', 'fixedHeight'), vis.n('layout', 'fixedWidth')
        tile_h = fh if (fixed and fh) else uh / max(rows, 1) - cell
        tile_w = fw if (fixed and fw) else uw / max(cols, 1) - cell
        cs = (vis.n('layout', 'calloutSize') or 35) / 100
        band = cs * tile_h
        vfs = vis.maxfont('value') or 12
        lfs = vis.maxfont('label') or 10
        if mt and mt < tiles:
            out.append(('TILECAP', ref, box, f"maxTiles {mt:.0f} < {tiles} fields - {tiles-int(mt)} never render"))
        # `fixedWidth` only constrains a card whose tiles run horizontally. With
        # `orientation: 1` they stack vertically and the width is not applied, so
        # a wide fixedWidth is not a defect there - and turning showFixedSize off
        # to "fix" it stops the card stacking at all.
        #
        # There is deliberately no fixedHeight rule: stacked tiles taller than
        # the content box render correctly (overflow absorbs it), and how is not
        # modelled here.
        orient = vis.n('layout', 'orientation')
        if fixed and fw and fw > uw + 0.5 and orient != 1:
            out.append(('TILEW', ref, box, f"fixedWidth {fw:.0f} > {uw:.0f}u usable"))
        if band < vfs * LH:
            out.append(('CALLOUT', ref, box,
                        f"band {band:.1f}u < {vfs:.0f}pt line {vfs*LH:.1f}u (tile {tile_w:.0f}x{tile_h:.0f}, {cs*100:.0f}%)"))
        if tile_h - band < lfs * LH:
            out.append(('LABEL', ref, box, f"{tile_h-band:.1f}u under the callout, {lfs:.0f}pt label needs {lfs*LH:.1f}u"))
        nslots, nmeas = vis.ref_slots()
        # reference slots belong to a tile, not to the visual. A 3-tile card
        # with 9 bound slots renders 3 rows per tile, not 9, so charging all of
        # them against one tile invents a budget failure that is not there.
        ntiles = max(int(mt) if mt else tiles, 1)
        nmeas = -(-nmeas // ntiles) if ntiles > 1 else nmeas
        if vis.maxfont('referenceLabelValue', 'valueFontSize') and nslots == 0:
            out.append(('INERT', ref, box, "referenceLabel fonts declared, no field-guid slot bound"))
        if nslots:
            rvfs = vis.maxfont('referenceLabelValue', 'valueFontSize') or 10
            rtfs = vis.maxfont('referenceLabelTitle', 'titleFontSize') or 10
            vspace = vis.n('spacing', 'verticalSpacing') or 2
            rowh = max(rvfs, rtfs) * LH + vspace
            need = vfs * LH + nmeas * rowh
            if need > tile_h + 0.5:
                out.append(('TILEBUDGET', ref, box,
                            f"callout {vfs:.0f}pt ({vfs*LH:.1f}u) + {nmeas} ref rows x {rowh:.1f}u "
                            f"= {need:.1f}u > tile {tile_h:.0f}u"))
            elif band + nmeas * rowh > tile_h + 0.5:
                out.append(('TILEBUDGET', ref, box,
                            f"band {band:.1f}u + {nmeas} ref rows x {rowh:.1f}u "
                            f"= {band + nmeas*rowh:.1f}u > tile {tile_h:.0f}u"))

    elif vis.t == 'slicer':
        ifs = vis.n('items', 'textSize') or 10
        if ifs * LH + 12 > uh + 0.5:
            out.append(('SLICER', ref, box, f"{ifs:.0f}pt item needs {ifs*LH+12:.0f}u, {uh:.0f}u usable"))

    elif vis.t == 'actionButton':
        tfs = vis.n('text', 'fontSize') or 12
        if not vis.title_is_measure() and tfs * LH > uh + 0.5:
            out.append(('BUTTON', ref, box, f"{tfs:.0f}pt text needs {tfs*LH:.0f}u, {uh:.0f}u usable"))

    elif vis.t in DATA:
        chrome = 0
        if vis.get('categoryAxis', 'show') != 'false':
            chrome += (vis.n('categoryAxis', 'fontSize') or 9) * LH + 4
        if vis.get('legend', 'show') == 'true':
            chrome += (vis.n('legend', 'fontSize') or 9) * LH + 6
        if vis.get('categoryAxis', 'showAxisTitle') == 'true':
            chrome += (vis.n('categoryAxis', 'titleFontSize') or 9) * LH
        if uh - chrome < uh * 0.55:
            out.append(('PLOT', ref, box, f"axis+legend {chrome:.0f}u of {uh:.0f}u -> plot {100*(uh-chrome)/uh:.0f}%"))
    return out


pages, tooltip = {}, set()
for f in glob.glob('definition/pages/*/page.json'):
    d = json.load(open(f, encoding='utf-8'))
    pages[d['name']] = d.get('displayName', '')
    if d.get('type') == 'Tooltip':
        tooltip.add(d['name'])
pages_named = [a for a in sys.argv[1:] if not a.startswith('--')]
only = pages_named[0] if pages_named else None
strict = '--strict' in sys.argv

# A page scrolls as far as its furthest visual, and the scrim - the full-page
# `Off Screen` shape the drawer dims the page with - is normally the tallest
# thing on it. If content moves up and the scrim does not, the reader scrolls
# through an invisible shape. Page-level, so collected here and reported after
# the loop.
TAIL = 20
tails = collections.defaultdict(lambda: {'scrim': None, 'reach': 0})

findings, scanned = [], 0
for d in sorted(glob.glob('definition/pages/*/visuals/*/')):
    pid = os.path.normpath(d).split(os.sep)[-3]
    pg = pages[pid]
    if pid in tooltip or (only and pg != only):
        continue
    vis = V(d)
    bottom = vis.pos['y'] + vis.pos['height']
    if vis.title_text() == 'Off Screen':
        tails[pg]['scrim'] = vis.pos
    else:
        tails[pg]['reach'] = max(tails[pg]['reach'], bottom)
    scanned += 1 if not vis.hidden else 0
    if vis.hidden:
        # the bookmark-revealed drawer: live UI, so tap targets and type count
        findings += [(c, r + ' [hidden]', b, m) for c, r, b, m in target(vis, pg)]
        findings += text_scale(vis, pg) + frame(vis, pg)
        continue
    findings += check(vis, pg) + text_scale(vis, pg) + frame(vis, pg)

for pg, t in sorted(tails.items()):
    sc = t['scrim']
    if not sc:
        continue
    gap = sc['height'] - t['reach']
    if gap > TAIL:
        findings.append(('TAIL', f"{pg}/scrim", f"{sc['width']}x{sc['height']}",
                         f"{gap:.0f}u past the last visual at {t['reach']:.0f} "
                         f"— {gap/701:.2f} screens of empty scroll"))

print(f"mobile_check — {scanned} visible visuals" + (f" on {only}" if only else " report-wide"))
print(f"assumptions: line height {LH}x pt, glyph {CHAR_W}x pt, 9-glyph figure, canvas {CANVAS}u")
print()
by = collections.Counter(f[0] for f in findings)
if not findings:
    print("  no findings")
for k, n in by.most_common():
    print(f"  {k:<10}{n}")
print()
for cls, _ in by.most_common():
    for c, ref, box, msg in [f for f in findings if f[0] == cls]:
        print(f"  {cls:<10}{ref:<34}{box:<10}{msg}")

# EXEMPT (the close icon) and CUSTOM (custom visuals with no layout model) are the only
# findings left open on purpose; any other class is work to do.
if strict:
    open_ones = [f for f in findings if f[0] not in ('EXEMPT', 'CUSTOM')]
    print()
    print(f"strict: {len(open_ones)} finding(s) outside EXEMPT and CUSTOM")
    sys.exit(1 if open_ones else 0)
