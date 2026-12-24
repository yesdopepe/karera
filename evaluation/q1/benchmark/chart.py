"""The learning-curve figure as a standalone SVG."""
from html import escape

LABELS = {"static_cv": "CV only, no questions", "fixed_form": "Fixed form", "freeform_llm": "Model picks the question",
          "eig_llm": "Model proposes, expected gain picks"}
# Checked with the dataviz palette validator on white: slots 1 to 3 plus a neutral gray for the flat baseline.
COLORS = {"static_cv": "#666666", "fixed_form": "#f47230", "freeform_llm": "#00b894", "eig_llm": "#257de0"}
WIDTH, HEIGHT = 880, 560
LEFT, RIGHT, TOP, BOTTOM = 64, 24, 116, 56
LOW, HIGH = 0.5, 1.0


def curves_svg(summary, arms, target=0.75):
    inner_w, inner_h = WIDTH - LEFT - RIGHT, HEIGHT - TOP - BOTTOM

    def x(turn):
        return LEFT + 16 + (turn - 1) * (inner_w - 32) / 9

    def y(value):
        return TOP + (HIGH - value) / (HIGH - LOW) * inner_h

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-labelledby="title desc" '
        'font-family="system-ui, -apple-system, Segoe UI, sans-serif">',
        '<title id="title">Share of job pairs ordered correctly after each question</title>',
        '<desc id="desc">' + escape("; ".join(f"{LABELS[a]}: {summary['arms'][a]['rounds'][0]:.3f} after question 1, "
                                              f"{summary['arms'][a]['round_10']:.3f} after question 10" for a in arms)) + ".</desc>",
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="#ffffff"/>',
        '<text x="24" y="32" font-size="18" font-weight="600" fill="#191919">Job pairs ordered correctly after each question</text>',
        f'<text x="24" y="54" font-size="13" fill="#666666">{summary["people"]} invented people, 97 real test postings. Bands show 95% intervals.</text>',
    ]
    cursor = 24
    for arm in arms:
        parts.append(f'<line x1="{cursor}" y1="82" x2="{cursor + 20}" y2="82" stroke="{COLORS[arm]}" stroke-width="3" stroke-linecap="round"/>')
        parts.append(f'<text x="{cursor + 28}" y="86" font-size="13" fill="#191919">{escape(LABELS[arm])}</text>')
        cursor += 52 + round(6.7 * len(LABELS[arm]))
    for step in range(6):
        value = LOW + step * 0.1
        parts.append(f'<line x1="{LEFT}" y1="{y(value):.1f}" x2="{WIDTH - RIGHT}" y2="{y(value):.1f}" stroke="#e7e7e7"/>')
        parts.append(f'<text x="{LEFT - 10}" y="{y(value) + 4:.1f}" font-size="12" text-anchor="end" fill="#666666">{value:.0%}</text>')
    parts.append(f'<line x1="{LEFT}" y1="{y(target):.1f}" x2="{WIDTH - RIGHT}" y2="{y(target):.1f}" stroke="#666666" stroke-width="1.5" stroke-dasharray="6 4"/>')
    parts.append(f'<text x="{WIDTH - RIGHT}" y="{y(target) + 17:.1f}" font-size="12" text-anchor="end" fill="#666666">Target for question 10: {target:.0%}</text>')
    for arm in arms:
        entry = summary["arms"][arm]
        band = [f"{x(i + 1):.1f},{y(high):.1f}" for i, (_, high) in enumerate(entry["rounds_ci95"])]
        band += [f"{x(i + 1):.1f},{y(low):.1f}" for i, (low, _) in reversed(list(enumerate(entry["rounds_ci95"])))]
        parts.append(f'<polygon points="{" ".join(band)}" fill="{COLORS[arm]}" fill-opacity="0.14"/>')
    for arm in arms:
        points = [(x(i + 1), y(value)) for i, value in enumerate(summary["arms"][arm]["rounds"])]
        parts.append(f'<polyline points="{" ".join(f"{a:.1f},{b:.1f}" for a, b in points)}" fill="none" stroke="{COLORS[arm]}" '
                     'stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>')
        for i, (a, b) in enumerate(points):
            parts.append(f'<circle cx="{a:.1f}" cy="{b:.1f}" r="4" fill="{COLORS[arm]}" stroke="#ffffff" stroke-width="2">'
                         f'<title>{escape(LABELS[arm])}, question {i + 1}: {summary["arms"][arm]["rounds"][i]:.1%}</title></circle>')
    for turn in range(1, 11):
        parts.append(f'<text x="{x(turn):.1f}" y="{HEIGHT - BOTTOM + 22}" font-size="12" text-anchor="middle" fill="#666666">{turn}</text>')
    parts.append(f'<text x="{LEFT + inner_w / 2:.1f}" y="{HEIGHT - 12}" font-size="13" text-anchor="middle" fill="#666666">Questions asked</text>')
    return "\n".join(parts) + "\n</svg>\n"
