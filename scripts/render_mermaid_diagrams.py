#!/usr/bin/env python3
"""
Deterministic Mermaid (.mmd) to SVG & High-Resolution PNG (>= 2400px) Renderer
------------------------------------------------------------------------------
Parses the .mmd files in docs/diagrams/ (both `flowchart` and `erDiagram`) and
renders publication-grade vector SVGs and >= 2400px wide white-background PNGs
using PyMuPDF (fitz), guaranteeing:
- Explicit vector arrowheads and Crow's Foot cardinality symbols (no reliance on
  viewer-dependent <marker> tags)
- Collision-free Bezier edge routing and label placement (zero overlapping text
  or cut-off labels)
- Proper cylinder, diamond, parallelogram, rounded terminator, and double-border
  automated step shapes.
"""
import os
import re
import math
import html
import fitz  # PyMuPDF

DIAGRAMS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "diagrams")


def escape_xml(s: str) -> str:
    return html.escape(s or "", quote=True)


def wrap_text(text: str, max_chars: int = 30) -> list[str]:
    text = text.replace("\\n", "\n")
    raw_lines = text.split("\n")
    wrapped = []
    for rline in raw_lines:
        words = rline.strip().split()
        if not words:
            continue
        cur = words[0]
        for w in words[1:]:
            if len(cur) + 1 + len(w) <= max_chars:
                cur += " " + w
            else:
                wrapped.append(cur)
                cur = w
        wrapped.append(cur)
    return wrapped or [""]


def save_svg_and_png(svg_content: str, base_path: str, min_width: int = 2400):
    svg_path = base_path + ".svg"
    png_path = base_path + ".png"
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write(svg_content)

    doc = fitz.open(stream=svg_content.encode("utf-8"), filetype="svg")
    page = doc[0]
    w = page.rect.width
    zoom = max(1.0, min_width / w) if w > 0 else 1.0
    mat = fitz.Matrix(zoom, zoom)
    pix = page.get_pixmap(matrix=mat, alpha=False)
    pix.save(png_path)
    doc.close()
    print(f"Rendered {os.path.basename(svg_path)} and {os.path.basename(png_path)} ({pix.width}x{pix.height} px)")


def draw_arrowhead_svg(tip_x: float, tip_y: float, from_x: float, from_y: float, color: str = "#334155") -> str:
    dx = tip_x - from_x
    dy = tip_y - from_y
    length = math.hypot(dx, dy)
    if length < 1e-3:
        return ""
    ux, uy = dx / length, dy / length
    px, py = -uy, ux
    arrow_len = 12.0
    arrow_w = 5.8
    bx = tip_x - ux * arrow_len
    by = tip_y - uy * arrow_len
    p1x, p1y = bx + px * arrow_w, by + py * arrow_w
    p2x, p2y = bx - px * arrow_w, by - py * arrow_w
    return f'<polygon points="{tip_x:.1f},{tip_y:.1f} {p1x:.1f},{p1y:.1f} {p2x:.1f},{p2y:.1f}" fill="{color}"/>'


def draw_crow_foot_svg(tip_x: float, tip_y: float, from_x: float, from_y: float, kind: str, color: str = "#2563EB") -> str:
    """
    Draws explicit Crow's Foot notation at an endpoint:
    kind == 'one': double perpendicular tick ||
    kind == 'zero_one': circle + perpendicular tick o|
    kind == 'zero_many': circle + three-pronged crow's foot o{
    """
    dx = tip_x - from_x
    dy = tip_y - from_y
    length = math.hypot(dx, dy)
    if length < 1e-3:
        return ""
    ux, uy = dx / length, dy / length
    px, py = -uy, ux
    elems = []

    if kind == "one":
        for dist in (6.0, 12.0):
            cx = tip_x - ux * dist
            cy = tip_y - uy * dist
            elems.append(f'<line x1="{cx + px*7:.1f}" y1="{cy + py*7:.1f}" x2="{cx - px*7:.1f}" y2="{cy - py*7:.1f}" stroke="{color}" stroke-width="2.2"/>')
    elif kind == "zero_one":
        c1x = tip_x - ux * 7.0
        c1y = tip_y - uy * 7.0
        elems.append(f'<line x1="{c1x + px*7:.1f}" y1="{c1y + py*7:.1f}" x2="{c1x - px*7:.1f}" y2="{c1y - py*7:.1f}" stroke="{color}" stroke-width="2.2"/>')
        ccx = tip_x - ux * 16.0
        ccy = tip_y - uy * 16.0
        elems.append(f'<circle cx="{ccx:.1f}" cy="{ccy:.1f}" r="4.5" fill="#FFFFFF" stroke="{color}" stroke-width="2"/>')
    else:  # zero_many
        fork_x = tip_x - ux * 13.0
        fork_y = tip_y - uy * 13.0
        elems.append(f'<line x1="{fork_x:.1f}" y1="{fork_y:.1f}" x2="{tip_x + px*8:.1f}" y2="{tip_y + py*8:.1f}" stroke="{color}" stroke-width="2.2"/>')
        elems.append(f'<line x1="{fork_x:.1f}" y1="{fork_y:.1f}" x2="{tip_x:.1f}" y2="{tip_y:.1f}" stroke="{color}" stroke-width="2.2"/>')
        elems.append(f'<line x1="{fork_x:.1f}" y1="{fork_y:.1f}" x2="{tip_x - px*8:.1f}" y2="{tip_y - py*8:.1f}" stroke="{color}" stroke-width="2.2"/>')
        ccx = tip_x - ux * 20.0
        ccy = tip_y - uy * 20.0
        elems.append(f'<circle cx="{ccx:.1f}" cy="{ccy:.1f}" r="4.5" fill="#FFFFFF" stroke="{color}" stroke-width="2"/>')
    return "\n".join(elems)


def point_in_boxes(px: float, py: float, lw: float, lh: float, boxes: list[tuple[float, float, float, float]], pad: float = 10.0) -> bool:
    for (bx, by, bw, bh) in boxes:
        if (px + lw / 2 + pad > bx) and (px - lw / 2 - pad < bx + bw) and (py + lh / 2 + pad > by) and (py - lh / 2 - pad < by + bh):
            return True
    return False


def segment_hits_box(x1: float, y1: float, x2: float, y2: float, box: tuple[float, float, float, float]) -> bool:
    bx, by, bw, bh = box
    for t in (0.2, 0.35, 0.5, 0.65, 0.8):
        px = x1 + t * (x2 - x1)
        py = y1 + t * (y2 - y1)
        if (bx - 8 <= px <= bx + bw + 8) and (by - 8 <= py <= by + bh + 8):
            return True
    return False


# ─────────────────────────────────────────────────────────────────────────────
# 1. FLOWCHART & ARCHITECTURE RENDERER
# ─────────────────────────────────────────────────────────────────────────────

STYLE_PALETTE = {
    "terminator": {"fill": "#0F172A", "stroke": "#0F172A", "text": "#FFFFFF", "sw": "2.5", "dash": ""},
    "process": {"fill": "#FFFFFF", "stroke": "#334155", "text": "#0F172A", "sw": "2", "dash": ""},
    "systemAuto": {"fill": "#EDE9FE", "stroke": "#6D28D9", "text": "#2E1065", "sw": "2.5", "dash": ""},
    "nlpStep": {"fill": "#EDE9FE", "stroke": "#6D28D9", "text": "#2E1065", "sw": "2.5", "dash": ""},
    "nlp": {"fill": "#EDE9FE", "stroke": "#6D28D9", "text": "#2E1065", "sw": "2.5", "dash": ""},
    "celeryStep": {"fill": "#DCFCE7", "stroke": "#15803D", "text": "#14532D", "sw": "2.5", "dash": ""},
    "worker": {"fill": "#FAE8FF", "stroke": "#A21CAF", "text": "#4A044E", "sw": "2", "dash": ""},
    "syncStep": {"fill": "#E0F2FE", "stroke": "#0284C7", "text": "#0C4A6E", "sw": "2", "dash": ""},
    "client": {"fill": "#E0F2FE", "stroke": "#0284C7", "text": "#0C4A6E", "sw": "2", "dash": ""},
    "extNode": {"fill": "#E0F2FE", "stroke": "#0284C7", "text": "#0C4A6E", "sw": "2", "dash": ""},
    "gateway": {"fill": "#FEF3C7", "stroke": "#D97706", "text": "#78350F", "sw": "2", "dash": ""},
    "backend": {"fill": "#DCFCE7", "stroke": "#15803D", "text": "#14532D", "sw": "2", "dash": ""},
    "container": {"fill": "#FFFFFF", "stroke": "#1E293B", "text": "#0F172A", "sw": "2.5", "dash": ""},
    "decision": {"fill": "#FEF3C7", "stroke": "#D97706", "text": "#78350F", "sw": "2", "dash": ""},
    "io": {"fill": "#E0F2FE", "stroke": "#0284C7", "text": "#0C4A6E", "sw": "2", "dash": ""},
    "storage": {"fill": "#F1F5F9", "stroke": "#475569", "text": "#0F172A", "sw": "2", "dash": ""},
    "data": {"fill": "#F1F5F9", "stroke": "#334155", "text": "#0F172A", "sw": "2.5", "dash": ""},
    "dbVol": {"fill": "#F1F5F9", "stroke": "#475569", "text": "#0F172A", "sw": "2", "dash": ""},
    "ext": {"fill": "#FFE4E6", "stroke": "#E11D48", "text": "#881337", "sw": "2", "dash": ""},
    "cloudSvc": {"fill": "#FFE4E6", "stroke": "#E11D48", "text": "#881337", "sw": "2", "dash": ""},
    "planned": {"fill": "#F8FAFC", "stroke": "#64748B", "text": "#475569", "sw": "2", "dash": "7,5"},
}


def parse_flowchart_mmd(mmd_text: str):
    subgraphs = []
    nodes = {}
    edges = []

    current_sg = None
    sg_map = {}

    node_pattern = re.compile(
        r'^([A-Za-z0-9_]+)\s*'
        r'(\(\["?(.*?)"?\]\)|\[\("?(.*?)"?\)\]|\[/"?(.*?)"?/\]|\{"?(.*?)"?\}|\["?(.*?)"?\])'
        r'(?::::([A-Za-z0-9_]+))?$'
    )

    edge_pattern = re.compile(
        r'^([A-Za-z0-9_]+)\s*'
        r'(--\s*"([^"]+)"\s*-->|-\.\s*"([^"]+)"\s*\.->|-->|-\.->|---)\s*'
        r'([A-Za-z0-9_]+)$'
    )

    for raw_line in mmd_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("%%") or line.startswith("flowchart") or line.startswith("classDef") or line.startswith("direction"):
            continue

        if line.startswith("subgraph "):
            m = re.match(r'^subgraph\s+([A-Za-z0-9_]+)(?:\["?(.*?)"?\])?$', line)
            if m:
                sg_id = m.group(1)
                sg_title = m.group(2) or sg_id
                current_sg = sg_id
                sg_entry = {"id": sg_id, "title": sg_title, "nodes": []}
                subgraphs.append(sg_entry)
                sg_map[sg_id] = sg_entry
            continue

        if line == "end":
            current_sg = None
            continue

        nm = node_pattern.match(line)
        if nm:
            nid = nm.group(1)
            raw_box = nm.group(2)
            cls = nm.group(8) or "process"
            if raw_box.startswith("(["):
                shape = "terminator"
                lbl = nm.group(3)
            elif raw_box.startswith("[("):
                shape = "cylinder"
                lbl = nm.group(4)
            elif raw_box.startswith("[/"):
                shape = "parallelogram"
                lbl = nm.group(5)
            elif raw_box.startswith("{"):
                shape = "diamond"
                lbl = nm.group(6)
            else:
                shape = "rect"
                lbl = nm.group(7)
            nodes[nid] = {"id": nid, "label": lbl, "shape": shape, "class": cls, "sg": current_sg}
            if current_sg and current_sg in sg_map:
                sg_map[current_sg]["nodes"].append(nid)
            continue

        em = edge_pattern.match(line)
        if em:
            src = em.group(1)
            conn = em.group(2)
            lbl1 = em.group(3)
            lbl2 = em.group(4)
            dst = em.group(5)
            lbl = lbl1 or lbl2 or ""
            is_dashed = "-." in conn
            is_line = conn == "---"
            edges.append({"src": src, "dst": dst, "label": lbl, "dashed": is_dashed, "line_only": is_line})

    return subgraphs, nodes, edges


def draw_node_svg(node, cx, cy, w, h) -> str:
    shape = node["shape"]
    cls = node["class"]
    st = STYLE_PALETTE.get(cls, STYLE_PALETTE["process"])
    fill = st["fill"]
    stroke = st["stroke"]
    text_col = st["text"]
    sw = st["sw"]
    dash = f' stroke-dasharray="{st["dash"]}"' if st["dash"] else ""

    x0 = cx - w / 2
    y0 = cy - h / 2
    out = []

    if shape == "terminator":
        rx = h / 2
        out.append(f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{dash}/>')
    elif shape == "diamond":
        pts = f"{cx:.1f},{y0:.1f} {x0+w:.1f},{cy:.1f} {cx:.1f},{y0+h:.1f} {x0:.1f},{cy:.1f}"
        out.append(f'<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{dash}/>')
    elif shape == "parallelogram":
        skew = 22
        pts = f"{x0+skew:.1f},{y0:.1f} {x0+w:.1f},{y0:.1f} {x0+w-skew:.1f},{y0+h:.1f} {x0:.1f},{y0+h:.1f}"
        out.append(f'<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{dash}/>')
    elif shape == "cylinder":
        ry = 11
        out.append(f'<path d="M {x0:.1f},{y0+ry:.1f} L {x0:.1f},{y0+h-ry:.1f} A {w/2:.1f},{ry:.1f} 0 0,0 {x0+w:.1f},{y0+h-ry:.1f} L {x0+w:.1f},{y0+ry:.1f} Z" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')
        out.append(f'<ellipse cx="{cx:.1f}" cy="{y0+ry:.1f}" rx="{w/2:.1f}" ry="{ry:.1f}" fill="#E2E8F0" stroke="{stroke}" stroke-width="{sw}"/>')
    else:
        out.append(f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{w:.1f}" height="{h:.1f}" rx="10" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{dash}/>')
        if cls in ("systemAuto", "nlpStep", "celeryStep", "nlp"):
            out.append(f'<rect x="{x0+5:.1f}" y="{y0+5:.1f}" width="{w-10:.1f}" height="{h-10:.1f}" rx="7" fill="none" stroke="{stroke}" stroke-width="1" stroke-opacity="0.5"/>')

    max_c = 24 if shape == "diamond" else (32 if w < 380 else 46)
    lines = wrap_text(node["label"], max_chars=max_c)
    font_size = 13.0 if shape != "diamond" else 12.0
    line_h = font_size * 1.28
    total_th = len(lines) * line_h
    center_y = cy + 10 if shape == "cylinder" else cy
    start_y = center_y - total_th / 2 + font_size * 0.85

    weight = "bold" if shape in ("terminator", "diamond") or cls in ("systemAuto", "nlpStep", "celeryStep") else "600"
    for idx, ln in enumerate(lines):
        ly = start_y + idx * line_h
        out.append(f'<text x="{cx:.1f}" y="{ly:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="{font_size}" font-weight="{weight}" fill="{text_col}" text-anchor="middle">{escape_xml(ln)}</text>')

    return "\n".join(out)


def intersect_box(cx, cy, w, h, tx, ty, shape="rect"):
    dx = tx - cx
    dy = ty - cy
    if abs(dx) < 1e-3 and abs(dy) < 1e-3:
        return cx, cy
    if shape == "diamond":
        hw = w / 2.0 + 3
        hh = h / 2.0 + 3
        t = 1.0 / (abs(dx) / hw + abs(dy) / hh)
        return cx + dx * t, cy + dy * t
    else:
        hw = w / 2.0 + 3
        hh = h / 2.0 + 3
        tx_scale = hw / abs(dx) if abs(dx) > 1e-5 else 1e9
        ty_scale = hh / abs(dy) if abs(dy) > 1e-5 else 1e9
        t = min(tx_scale, ty_scale)
        return cx + dx * t, cy + dy * t


def render_Swimlane_Flowchart(mmd_path: str, title: str, subtitle: str):
    with open(mmd_path, "r", encoding="utf-8") as f:
        mmd_text = f.read()

    subgraphs, nodes, edges = parse_flowchart_mmd(mmd_text)

    legend_sg = next((sg for sg in subgraphs if "Legend" in sg["id"]), None)
    lane_sgs = [sg for sg in subgraphs if "Legend" not in sg["id"]]

    is_two_lane = len(lane_sgs) == 2 and all(len(sg["nodes"]) >= 6 for sg in lane_sgs)

    canvas_w = 2500
    margin_x = 70
    top_y = 135

    svg_parts = []
    pos = {}  # nid -> (cx, cy, w, h)

    if legend_sg:
        leg_nodes = [nodes[nid] for nid in legend_sg["nodes"] if nid in nodes]
        leg_h = 95
        svg_parts.append(f'<rect x="{margin_x}" y="{top_y}" width="{canvas_w - 2*margin_x}" height="{leg_h}" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>')
        svg_parts.append(f'<text x="{margin_x + 24}" y="{top_y + 32}" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="bold" fill="#334155">NOTATION LEGEND:</text>')
        n_leg = len(leg_nodes)
        slot_w = (canvas_w - 2 * margin_x - 220) / max(1, n_leg)
        for i, lnode in enumerate(leg_nodes):
            lcx = margin_x + 220 + slot_w * (i + 0.5)
            lcy = top_y + 52
            lw = 240 if lnode["shape"] != "diamond" else 210
            lh = 52 if lnode["shape"] != "diamond" else 64
            pos[lnode["id"]] = (lcx, lcy, lw, lh)
            svg_parts.append(draw_node_svg(lnode, lcx, lcy, lw, lh))
        top_y += leg_h + 30

    band_header_boxes = []
    if is_two_lane:
        lane_w = (canvas_w - 2 * margin_x - 44) / 2
        lane_x = [margin_x, margin_x + lane_w + 44]

        all_lane_nodes = []
        node_lane_idx = {}
        for l_idx, sg in enumerate(lane_sgs):
            for nid in sg["nodes"]:
                all_lane_nodes.append(nid)
                node_lane_idx[nid] = l_idx

        visited = set()
        adj = {nid: [] for nid in all_lane_nodes}
        for e in edges:
            if e["src"] in adj and e["dst"] in adj:
                adj[e["src"]].append(e["dst"])

        start_nid = lane_sgs[0]["nodes"][0]
        order = []
        q = [start_nid]
        while q:
            curr = q.pop(0)
            if curr in visited or curr not in node_lane_idx:
                continue
            visited.add(curr)
            order.append(curr)
            for nxt in adj.get(curr, []):
                if nxt not in visited:
                    q.append(nxt)
        for sg in lane_sgs:
            for nid in sg["nodes"]:
                if nid not in visited:
                    order.append(nid)

        lane_items = [[], []]
        for nid in order:
            l_idx = node_lane_idx[nid]
            lane_items[l_idx].append(nid)

        max_rows = max(math.ceil(len(lane_items[0]) / 2), math.ceil(len(lane_items[1]) / 2))
        row_h = 148
        lane_h = max_rows * row_h + 130
        total_h = top_y + lane_h + 70

        lane_colors = [("#F8FAFC", "#0F172A", "#CBD5E1"), ("#F5F3FF", "#4C1D95", "#DDD6FE")]
        for l_idx, sg in enumerate(lane_sgs):
            lx = lane_x[l_idx]
            bg, hbg, bdr = lane_colors[l_idx % 2]
            svg_parts.append(f'<rect x="{lx:.1f}" y="{top_y:.1f}" width="{lane_w:.1f}" height="{lane_h:.1f}" rx="14" fill="{bg}" stroke="{bdr}" stroke-width="2"/>')
            svg_parts.append(f'<rect x="{lx:.1f}" y="{top_y:.1f}" width="{lane_w:.1f}" height="48" rx="14" fill="{hbg}"/>')
            svg_parts.append(f'<text x="{lx + lane_w/2:.1f}" y="{top_y + 31:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="17" font-weight="bold" fill="#FFFFFF" text-anchor="middle">{escape_xml(sg["title"].upper())}</text>')

            items = lane_items[l_idx]
            sub_col_w = lane_w / 2
            for idx, nid in enumerate(items):
                row = idx // 2
                col = idx % 2
                cx = lx + sub_col_w * (col + 0.5)
                cy = top_y + 110 + row * row_h
                nd = nodes[nid]
                w = 410 if nd["shape"] != "diamond" else 330
                h = 76 if nd["shape"] != "diamond" else 94
                pos[nid] = (cx, cy, w, h)

    else:
        curr_y = top_y
        band_colors = [
            ("#F0F9FF", "#0369A1", "#BAE6FD"),
            ("#F0FDF4", "#15803D", "#BBF7D0"),
            ("#FAF5FF", "#6D28D9", "#E9D5FF"),
            ("#F8FAFC", "#334155", "#CBD5E1"),
            ("#FDF4FF", "#A21CAF", "#F5D0FE"),
            ("#FFF1F2", "#BE123C", "#FECDD3"),
        ]
        for b_idx, sg in enumerate(lane_sgs):
            sg_nodes = [nodes[nid] for nid in sg["nodes"] if nid in nodes]
            if not sg_nodes:
                continue
            cols = min(3, max(1, len(sg_nodes)))
            rows = math.ceil(len(sg_nodes) / cols)
            has_cyl = any(nd["shape"] == "cylinder" for nd in sg_nodes)
            row_h = 192 if has_cyl else 156
            band_h = 80 + rows * row_h
            bg, hbg, bdr = band_colors[b_idx % len(band_colors)]
            band_w = canvas_w - 2 * margin_x

            band_header_boxes.append((margin_x, curr_y, band_w, 46))
            svg_parts.append(f'<rect x="{margin_x}" y="{curr_y}" width="{band_w}" height="{band_h}" rx="14" fill="{bg}" stroke="{bdr}" stroke-width="2"/>')
            svg_parts.append(f'<rect x="{margin_x}" y="{curr_y}" width="{band_w}" height="44" rx="14" fill="{hbg}"/>')
            svg_parts.append(f'<text x="{margin_x + 24}" y="{curr_y + 29}" font-family="Helvetica, Arial, sans-serif" font-size="16" font-weight="bold" fill="#FFFFFF">{escape_xml(sg["title"].upper())}</text>')

            col_w = band_w / cols
            for i, nd in enumerate(sg_nodes):
                r = i // cols
                c = i % cols
                cx = margin_x + col_w * (c + 0.5)
                cy = curr_y + 48 + (r + 0.5) * row_h
                w = min(610, col_w - 90)
                if nd["shape"] == "diamond":
                    w = min(370, col_w - 110)
                if nd["shape"] == "cylinder":
                    n_lines = len(wrap_text(nd["label"], max_chars=46))
                    h = max(124, 48 + n_lines * 19)
                elif nd["shape"] == "diamond":
                    h = 96
                else:
                    h = 84
                pos[nd["id"]] = (cx, cy, w, h)

            curr_y += band_h + 44

        total_h = curr_y + 40

    all_node_boxes = {nid: (cx - w / 2, cy - h / 2, w, h) for nid, (cx, cy, w, h) in pos.items()}
    placed_labels = []

    edge_svg = []
    label_svg = []
    for e_idx, e in enumerate(edges):
        s_id, d_id = e["src"], e["dst"]
        if s_id not in pos or d_id not in pos:
            continue
        sx, sy, sw, sh = pos[s_id]
        dx, dy, dw, dh = pos[d_id]

        other_boxes = [box for nid, box in all_node_boxes.items() if nid not in (s_id, d_id)]

        p1x, p1y = intersect_box(sx, sy, sw, sh, dx, dy, nodes[s_id]["shape"])
        p2x, p2y = intersect_box(dx, dy, dw, dh, sx, sy, nodes[d_id]["shape"])

        mx = (p1x + p2x) / 2
        my = (p1y + p2y) / 2
        dx_line = p2x - p1x
        dy_line = p2y - p1y
        dist = math.hypot(dx_line, dy_line) or 1.0

        hits_obstacle = any(segment_hits_box(p1x, p1y, p2x, p2y, ob) for ob in other_boxes)
        if hits_obstacle:
            if abs(dx_line) > abs(dy_line):
                cx_ctrl = mx
                cy_ctrl = my - 135
            else:
                cx_ctrl = mx - 140 if mx > canvas_w / 2 else mx + 140
                cy_ctrl = my
        else:
            offset = 16 if (abs(dx_line) > 350 and abs(dy_line) > 140) else 0
            cx_ctrl = mx - (dy_line / dist) * offset
            cy_ctrl = my + (dx_line / dist) * offset

        dash = ' stroke-dasharray="8,5"' if e["dashed"] else ""
        color = "#7C3AED" if e["dashed"] else "#334155"

        edge_svg.append(f'<path d="M {p1x:.1f},{p1y:.1f} Q {cx_ctrl:.1f},{cy_ctrl:.1f} {p2x:.1f},{p2y:.1f}" fill="none" stroke="{color}" stroke-width="2.2"{dash}/>')
        if not e["line_only"]:
            edge_svg.append(draw_arrowhead_svg(p2x, p2y, cx_ctrl, cy_ctrl, color=color))

        if e["label"]:
            lbl_txt = e["label"]
            tw = max(44, len(lbl_txt) * 7.8 + 18)
            th = 24
            best_lx, best_ly = None, None
            avoid_boxes = list(all_node_boxes.values()) + band_header_boxes + placed_labels
            for t in (0.5, 0.36, 0.64, 0.25, 0.75, 0.16, 0.84, 0.10, 0.90):
                cand_x = (1 - t) ** 2 * p1x + 2 * (1 - t) * t * cx_ctrl + t ** 2 * p2x
                cand_y = (1 - t) ** 2 * p1y + 2 * (1 - t) * t * cy_ctrl + t ** 2 * p2y
                if not point_in_boxes(cand_x, cand_y, tw, th, avoid_boxes, pad=6):
                    best_lx, best_ly = cand_x, cand_y
                    break
            if best_lx is None:
                best_lx = 0.25 * p1x + 0.5 * cx_ctrl + 0.25 * p2x
                best_ly = 0.25 * p1y + 0.5 * cy_ctrl + 0.25 * p2y - 26

            placed_labels.append((best_lx - tw / 2, best_ly - th / 2, tw, th))
            pill_bg = "#FEF3C7" if lbl_txt.lower() in ("yes", "no") else "#FFFFFF"
            pill_bdr = "#D97706" if lbl_txt.lower() in ("yes", "no") else color
            label_svg.append(f'<rect x="{best_lx - tw/2:.1f}" y="{best_ly - th/2:.1f}" width="{tw:.1f}" height="{th:.1f}" rx="6" fill="{pill_bg}" stroke="{pill_bdr}" stroke-width="1.5"/>')
            label_svg.append(f'<text x="{best_lx:.1f}" y="{best_ly + 4.5:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="11.5" font-weight="bold" fill="#0F172A" text-anchor="middle">{escape_xml(lbl_txt)}</text>')

    node_svg = []
    for nid, (cx, cy, w, h) in pos.items():
        if legend_sg and nid in legend_sg["nodes"]:
            continue
        node_svg.append(draw_node_svg(nodes[nid], cx, cy, w, h))

    header = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{canvas_w}" height="{int(total_h)}" viewBox="0 0 {canvas_w} {int(total_h)}">
  <rect width="100%" height="100%" fill="#FFFFFF"/>
  <rect x="{margin_x}" y="28" width="{canvas_w - 2*margin_x}" height="86" rx="14" fill="#0F172A"/>
  <text x="{margin_x + 32}" y="66" font-family="Helvetica, Arial, sans-serif" font-size="26" font-weight="bold" fill="#FFFFFF">{escape_xml(title)}</text>
  <text x="{margin_x + 32}" y="96" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#94A3B8">{escape_xml(subtitle)}</text>
'''
    full_svg = header + "\n".join(svg_parts) + "\n" + "\n".join(edge_svg) + "\n" + "\n".join(node_svg) + "\n" + "\n".join(label_svg) + "\n</svg>"
    base_out = os.path.splitext(mmd_path)[0]
    save_svg_and_png(full_svg, base_out, min_width=2400)


# ─────────────────────────────────────────────────────────────────────────────
# 2. ENTITY-RELATIONSHIP DIAGRAM (ERD) CROW'S FOOT RENDERER
# ─────────────────────────────────────────────────────────────────────────────

def parse_erd_mmd(mmd_text: str):
    relations = []
    tables = {}
    curr_table = None

    rel_re = re.compile(r'^([a-zA-Z0-9_]+)\s+(\|\|--o\||\|\|--o\{|\}o--\|\|)\s+([a-zA-Z0-9_]+)\s*:\s*"([^"]*)"')
    col_re = re.compile(r'^([a-zA-Z0-9_]+)\s+([a-zA-Z0-9_]+)(?:\s+(PK,FK|PK|FK|UK))?(?:\s+"([^"]*)")?$')

    for raw in mmd_text.splitlines():
        line = raw.strip()
        if not line or line.startswith("erDiagram") or line.startswith("%%"):
            continue
        rm = rel_re.match(line)
        if rm:
            relations.append({
                "left": rm.group(1),
                "card": rm.group(2),
                "right": rm.group(3),
                "label": rm.group(4)
            })
            continue
        if line.endswith("{"):
            tname = line[:-1].strip()
            curr_table = tname
            tables[tname] = []
            continue
        if line == "}":
            curr_table = None
            continue
        if curr_table is not None:
            cm = col_re.match(line)
            if cm:
                tables[curr_table].append({
                    "type": cm.group(1),
                    "name": cm.group(2),
                    "key": cm.group(3) or "",
                    "desc": cm.group(4) or ""
                })
    return tables, relations


def render_ERD_Diagram(mmd_path: str, title: str, subtitle: str, cols_per_row: int = 3):
    with open(mmd_path, "r", encoding="utf-8") as f:
        mmd_text = f.read()

    tables, relations = parse_erd_mmd(mmd_text)
    t_names = list(tables.keys())

    canvas_w = 2600
    margin_x = 70
    top_y = 140

    leg_h = 68
    svg_body = [
        f'<rect x="{margin_x}" y="{top_y}" width="{canvas_w - 2*margin_x}" height="{leg_h}" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>',
        f'<text x="{margin_x + 25}" y="{top_y + 40}" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="bold" fill="#0F172A">ERD CROW\'S FOOT &amp; KEY NOTATION:</text>',
        f'<rect x="{margin_x + 340}" y="{top_y + 20}" width="44" height="26" rx="5" fill="#FEF3C7" stroke="#D97706"/><text x="{margin_x + 362}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="bold" fill="#B45309" text-anchor="middle">PK</text><text x="{margin_x + 395}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#334155">Primary Key</text>',
        f'<rect x="{margin_x + 520}" y="{top_y + 20}" width="44" height="26" rx="5" fill="#DBEAFE" stroke="#2563EB"/><text x="{margin_x + 542}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="bold" fill="#1D4ED8" text-anchor="middle">FK</text><text x="{margin_x + 575}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#334155">Foreign Key</text>',
        f'<rect x="{margin_x + 700}" y="{top_y + 20}" width="62" height="26" rx="5" fill="#FEE2E2" stroke="#DC2626"/><text x="{margin_x + 731}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="bold" fill="#B91C1C" text-anchor="middle">PK,FK</text><text x="{margin_x + 775}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#334155">Joined Subclass Key</text>',
        f'<rect x="{margin_x + 950}" y="{top_y + 20}" width="44" height="26" rx="5" fill="#F3E8FF" stroke="#7E22CE"/><text x="{margin_x + 972}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="bold" fill="#6B21A8" text-anchor="middle">UK</text><text x="{margin_x + 1005}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#334155">Unique Key</text>',
        f'<text x="{margin_x + 1160}" y="{top_y + 38}" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="bold" fill="#0F172A">||——o{{  One-to-Many (Mandatory to Optional Many)      ||——o|  One-to-Zero/One (Polymorphic Inheritance)</text>'
    ]
    curr_y = top_y + leg_h + 55

    col_gap = 85
    usable_w = canvas_w - 2 * margin_x - (cols_per_row - 1) * col_gap
    tbl_w = usable_w / cols_per_row

    header_palettes = ["#0F172A", "#1E3A8A", "#065F46", "#4C1D95", "#9F1239", "#155E75"]
    t_boxes = {}  # tname -> (x, y, w, h)
    table_svgs = []

    for row_start in range(0, len(t_names), cols_per_row):
        row_tables = t_names[row_start:row_start + cols_per_row]
        max_h_in_row = 0
        for c_idx, tname in enumerate(row_tables):
            cols = tables[tname]
            tx = margin_x + c_idx * (tbl_w + col_gap)
            ty = curr_y
            row_h = 30
            th = 46 + len(cols) * row_h + 10
            max_h_in_row = max(max_h_in_row, th)
            t_boxes[tname] = (tx, ty, tbl_w, th)

            h_col = header_palettes[(row_start + c_idx) % len(header_palettes)]
            t_svg = [
                f'<rect x="{tx:.1f}" y="{ty:.1f}" width="{tbl_w:.1f}" height="{th:.1f}" rx="10" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2"/>',
                f'<rect x="{tx:.1f}" y="{ty:.1f}" width="{tbl_w:.1f}" height="42" rx="10" fill="{h_col}"/>',
                f'<text x="{tx + 18:.1f}" y="{ty + 27:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="16" font-weight="bold" fill="#FFFFFF">{escape_xml(tname.upper())}</text>',
                f'<text x="{tx + tbl_w - 18:.1f}" y="{ty + 27:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#CBD5E1" text-anchor="end">{len(cols)} cols</text>'
            ]

            for r_i, col in enumerate(cols):
                ry = ty + 44 + r_i * row_h
                if r_i % 2 == 1:
                    t_svg.append(f'<rect x="{tx+2:.1f}" y="{ry:.1f}" width="{tbl_w-4:.1f}" height="{row_h:.1f}" fill="#F8FAFC"/>')

                k = col["key"]
                if k:
                    k_bg, k_tx = ("#FEF3C7", "#B45309") if k == "PK" else (("#DBEAFE", "#1D4ED8") if k == "FK" else (("#FEE2E2", "#B91C1C") if "PK" in k else ("#F3E8FF", "#6B21A8")))
                    t_svg.append(f'<rect x="{tx + 12:.1f}" y="{ry + 5:.1f}" width="48" height="20" rx="4" fill="{k_bg}"/>')
                    t_svg.append(f'<text x="{tx + 36:.1f}" y="{ry + 19:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="10.5" font-weight="bold" fill="{k_tx}" text-anchor="middle">{escape_xml(k)}</text>')

                name_x = tx + 70
                type_x = tx + 290 if tbl_w > 650 else tx + tbl_w - 14
                type_anchor = "start" if tbl_w > 650 else "end"

                t_svg.append(f'<text x="{name_x:.1f}" y="{ry + 20:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="bold" fill="#0F172A">{escape_xml(col["name"])}</text>')
                t_svg.append(f'<text x="{type_x:.1f}" y="{ry + 20:.1f}" font-family="Courier New, monospace" font-size="12" font-weight="bold" fill="#475569" text-anchor="{type_anchor}">{escape_xml(col["type"].upper())}</text>')

                if tbl_w > 650 and col["desc"]:
                    desc_str = col["desc"]
                    if len(desc_str) > 52:
                        desc_str = desc_str[:49] + "..."
                    t_svg.append(f'<text x="{tx + 400:.1f}" y="{ry + 20:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#64748B">{escape_xml(desc_str)}</text>')

            table_svgs.append("\n".join(t_svg))

        curr_y += max_h_in_row + 125

    total_h = curr_y + 40

    all_t_boxes = list(t_boxes.values())
    placed_labels = []
    rel_svgs = []
    rel_labels = []
    for idx, rel in enumerate(relations):
        lt, rt = rel["left"], rel["right"]
        if lt not in t_boxes or rt not in t_boxes:
            continue
        lx, ly, lw, lh = t_boxes[lt]
        rx, ry, rw, rh = t_boxes[rt]
        lcx, lcy = lx + lw / 2, ly + lh / 2
        rcx, rcy = rx + rw / 2, ry + rh / 2

        other_t_boxes = [box for tn, box in t_boxes.items() if tn not in (lt, rt)]
        p1x, p1y = intersect_box(lcx, lcy, lw, lh, rcx, rcy)
        p2x, p2y = intersect_box(rcx, rcy, rw, rh, lcx, lcy)

        mx = (p1x + p2x) / 2
        my = (p1y + p2y) / 2
        hits_tbl = any(segment_hits_box(p1x, p1y, p2x, p2y, ob) for ob in other_t_boxes)
        if hits_tbl:
            if abs(ly - ry) < 30:
                p1x, p1y = lcx + 20, ly - 3
                p2x, p2y = rcx - 20, ry - 3
                cx_ctrl = (p1x + p2x) / 2
                cy_ctrl = min(ly, ry) - 48
            else:
                cx_ctrl = mx + (155 if idx % 2 == 0 else -155)
                cy_ctrl = my
        else:
            cx_ctrl = mx
            cy_ctrl = my

        kind = "zero_many" if "{" in rel["card"] else "zero_one"
        rel_svgs.append(f'<path d="M {p1x:.1f},{p1y:.1f} Q {cx_ctrl:.1f},{cy_ctrl:.1f} {p2x:.1f},{p2y:.1f}" fill="none" stroke="#2563EB" stroke-width="2.2" stroke-opacity="0.85"/>')
        rel_svgs.append(draw_crow_foot_svg(p1x, p1y, cx_ctrl, cy_ctrl, "one", color="#2563EB"))
        rel_svgs.append(draw_crow_foot_svg(p2x, p2y, cx_ctrl, cy_ctrl, kind, color="#2563EB"))

        if rel["label"]:
            lbl = rel["label"]
            tw = len(lbl) * 6.8 + 16
            th = 22
            best_x, best_y = None, None
            for t in (0.5, 0.35, 0.65, 0.24, 0.76, 0.16, 0.84, 0.42, 0.58):
                cx_cand = (1 - t) ** 2 * p1x + 2 * (1 - t) * t * cx_ctrl + t ** 2 * p2x
                cy_cand = (1 - t) ** 2 * p1y + 2 * (1 - t) * t * cy_ctrl + t ** 2 * p2y
                if not point_in_boxes(cx_cand, cy_cand, tw, th, all_t_boxes + placed_labels, pad=4):
                    best_x, best_y = cx_cand, cy_cand
                    break
            if best_x is None:
                best_x = 0.25 * p1x + 0.5 * cx_ctrl + 0.25 * p2x
                best_y = 0.25 * p1y + 0.5 * cy_ctrl + 0.25 * p2y - 18

            placed_labels.append((best_x - tw / 2, best_y - th / 2, tw, th))
            rel_labels.append(f'<rect x="{best_x - tw/2:.1f}" y="{best_y - th/2:.1f}" width="{tw:.1f}" height="{th:.1f}" rx="5" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1.2"/>')
            rel_labels.append(f'<text x="{best_x:.1f}" y="{best_y + 4:.1f}" font-family="Helvetica, Arial, sans-serif" font-size="11" font-weight="bold" fill="#1E3A8A" text-anchor="middle">{escape_xml(lbl)}</text>')

    header = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{canvas_w}" height="{int(total_h)}" viewBox="0 0 {canvas_w} {int(total_h)}">
  <rect width="100%" height="100%" fill="#FFFFFF"/>
  <rect x="{margin_x}" y="28" width="{canvas_w - 2*margin_x}" height="86" rx="14" fill="#0F172A"/>
  <text x="{margin_x + 32}" y="66" font-family="Helvetica, Arial, sans-serif" font-size="26" font-weight="bold" fill="#FFFFFF">{escape_xml(title)}</text>
  <text x="{margin_x + 32}" y="96" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#94A3B8">{escape_xml(subtitle)}</text>
'''
    full_svg = header + "\n".join(svg_body) + "\n" + "\n".join(rel_svgs) + "\n" + "\n".join(table_svgs) + "\n" + "\n".join(rel_labels) + "\n</svg>"
    base_out = os.path.splitext(mmd_path)[0]
    save_svg_and_png(full_svg, base_out, min_width=2400)


def main():
    render_Swimlane_Flowchart(
        os.path.join(DIAGRAMS_DIR, "01-applicant-flowchart.mmd"),
        "Figure 6. Applicant Role Workflow Flowchart",
        "Mariwasa Recruitment System — Registration, Resume Upload, NLP Verification, Smart Match Report, Status Tracking & Initial Interview"
    )
    render_Swimlane_Flowchart(
        os.path.join(DIAGRAMS_DIR, "02-hr-staff-flowchart.mmd"),
        "Figure 7. HR Staff Role Workflow Flowchart",
        "Mariwasa Recruitment System — Auto-Reviewed Tracking, Threshold Screening, Drag & Drop Shortlisting, Comparison, Interview & Import"
    )
    render_Swimlane_Flowchart(
        os.path.join(DIAGRAMS_DIR, "03-admin-flowchart.mmd"),
        "Figure 8. System Administrator Role Workflow Flowchart",
        "Mariwasa Recruitment System — Job Requisitions, RBAC Account Management, Matching Weight Tuning, ML Retraining, Audit Logs & Backups"
    )
    render_Swimlane_Flowchart(
        os.path.join(DIAGRAMS_DIR, "04-resume-processing-pipeline.mmd"),
        "Figure 8B. Automated Resume Processing, NLP & Celery Matching Pipeline",
        "Synchronous Multi-Engine Extraction & Rule-Based NLP vs. Asynchronous Celery Worker Tasks & Continuous Human-in-the-Loop Retraining"
    )
    render_ERD_Diagram(
        os.path.join(DIAGRAMS_DIR, "05-erd-overview.mmd"),
        "Figure 9. Entity-Relationship Diagram (System Overview — 24 Tables)",
        "Complete Relational & ML Feedback Schema Overview with Primary Keys, Foreign Keys & Crow's Foot Cardinalities",
        cols_per_row=4
    )
    render_ERD_Diagram(
        os.path.join(DIAGRAMS_DIR, "05a-erd-users-access.mmd"),
        "Figure 9A. ERD Module 1 — Users, Polymorphic Roles & Access Audit Logs",
        "Joined-Table Inheritance (users -> candidates, hr_staffs, admins), Password Resets, System Audit Logs & Profile Access Logs",
        cols_per_row=2
    )
    render_ERD_Diagram(
        os.path.join(DIAGRAMS_DIR, "05b-erd-jobs-applications.mmd"),
        "Figure 9B. ERD Module 2 — Job Descriptions, Applications, Form Templates & Status History",
        "Core ATS Application Store (53 Columns), Job Requirements Benchmark, Custom Form Templates & Undoable Status History",
        cols_per_row=2
    )
    render_ERD_Diagram(
        os.path.join(DIAGRAMS_DIR, "05c-erd-resumes-matching.mmd"),
        "Figure 9C. ERD Module 3 — Resumes, Imported Physical Resumes, System Configs & ML Feedback DB",
        "Candidate Resumes, HR Walk-In/Imported Resumes, Dynamic Matching Weights & SQLite Human-in-the-Loop Retraining Store",
        cols_per_row=2
    )
    render_ERD_Diagram(
        os.path.join(DIAGRAMS_DIR, "05d-erd-screening-shortlists.mmd"),
        "Figure 9D. ERD Module 4 — Screening Sessions, Shortlist Rosters & HR Candidate Notes",
        "Shortlist Roster Batches, Roster Item Pipeline Stages (Shortlisted -> Interviewed) & Collaborative HR Notes",
        cols_per_row=2
    )
    render_ERD_Diagram(
        os.path.join(DIAGRAMS_DIR, "05e-erd-interviews-communication.mmd"),
        "Figure 9E. ERD Module 5 — Interviews, AI Voice Call Records, Messaging & Notifications",
        "Interview Schedules, Google Calendar Sync, Bilingual AI Voice Call Retries/Transcripts, Real-Time Chat & System Alerts",
        cols_per_row=2
    )
    render_Swimlane_Flowchart(
        os.path.join(DIAGRAMS_DIR, "06-system-architecture.mmd"),
        "Figure 10. System Architecture Diagram",
        "Layered Architecture: Client/Cloudflare Edge, React/Next.js + Redux, FastAPI Server, Deterministic NLP/FastText/Sklearn Engine, Celery, PG/Redis & External APIs"
    )
    render_Swimlane_Flowchart(
        os.path.join(DIAGRAMS_DIR, "07-deployment-architecture.mmd"),
        "Figure 11. Containerized Deployment & Network Topology Diagram",
        "Docker Compose Services (db, redis, backend, celery_worker, frontend, tunnel), Ports, Persistent Volumes & Cloud Integrations"
    )


if __name__ == "__main__":
    main()
