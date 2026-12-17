"""Membuat grafik benchmark + diagram arsitektur untuk laporan.
Pakai:  python3 laporan/make_charts.py      (butuh: pip install matplotlib)
Input : bench/results/summary.json   Output: laporan/assets/*.png
"""
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "laporan", "assets")
os.makedirs(OUT, exist_ok=True)

COLORS = ["#2a6f97", "#e07a2f", "#5a9e4b"]  # 1, 2, 3 shard
SCEN = [("customers-7", "/customers/7\n(single-shard)"),
        ("customers", "/customers\n(scatter-gather)"),
        ("products", "/products\n(replikasi)")]


def bar_chart(rows, metric, ylabel, title, fname):
    fig, ax = plt.subplots(figsize=(7.2, 3.6), dpi=200)
    w = 0.26
    for i, n in enumerate([1, 2, 3]):
        vals = []
        for key, _ in SCEN:
            r = next((x for x in rows if x["scenario"] == key and x["shards"] == n), None)
            vals.append(r[metric] if r else 0)
        xs = [j + (i - 1) * w for j in range(len(SCEN))]
        bars = ax.bar(xs, vals, w, label=f"{n} shard", color=COLORS[i])
        for b, v in zip(bars, vals):
            ax.text(b.get_x() + b.get_width() / 2, b.get_height(), f"{v:,.0f}" if v >= 100 or float(v).is_integer() else f"{v:.2f}",
                    ha="center", va="bottom", fontsize=7)
    ax.set_xticks(range(len(SCEN)))
    ax.set_xticklabels([s[1] for s in SCEN], fontsize=8)
    ax.set_ylabel(ylabel, fontsize=9)
    ax.set_title(title, fontsize=10, weight="bold")
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="y", alpha=0.3)
    ax.set_axisbelow(True)
    ax.legend(fontsize=8, frameon=False)
    fig.tight_layout()
    fig.savefig(os.path.join(OUT, fname))
    plt.close(fig)


def box(ax, x, y, w, h, text, fc, fs=8):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.02,rounding_size=0.08",
                                fc=fc, ec="#333", lw=1))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=fs)


def arrow(ax, x1, y1, x2, y2, label=None):
    ax.annotate("", xy=(x2, y2), xytext=(x1, y1), arrowprops=dict(arrowstyle="->", lw=1.1, color="#333"))
    if label:
        ax.text((x1 + x2) / 2 + 0.05, (y1 + y2) / 2, label, fontsize=6.5, color="#444")


def architecture():
    fig, ax = plt.subplots(figsize=(7.5, 4.6), dpi=200)
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 6.2)
    ax.axis("off")
    box(ax, 3.6, 5.3, 2.8, 0.7, "Klien (browser / curl / autocannon)", "#f1f1f1")
    box(ax, 2.2, 3.4, 5.6, 1.4,
        "tk-app  (Node.js + Express, port 3000)\nRouter shard: shard = id mod N\n"
        "Scatter-gather & agregasi | Koordinator 2PC | Orkestrator Saga", "#dbe9f4")
    box(ax, 8.1, 3.6, 1.8, 1.0, "Log koordinator\n2PC & Saga\n(volume app-data)", "#fff3d6", 6.5)
    arrow(ax, 5, 5.3, 5, 4.8, "HTTP")
    arrow(ax, 7.8, 4.1, 8.1, 4.1)
    labels = ["tk-shard1 :5433\nid mod N = 0", "tk-shard2 :5434\nid mod N = 1", "tk-shard3 :5435\nid mod N = 2"]
    for i, lab in enumerate(labels):
        x = 0.4 + i * 3.25
        box(ax, x, 0.3, 2.9, 2.2,
            f"{lab}\n\n[shard]  customers, orders\n[shard]  stock\n[replika] products\nstock_reservations, transfers",
            "#e3f1df", 7)
        arrow(ax, 5, 3.4, x + 1.45, 2.5)
    ax.text(0.4, 2.85, "koneksi: pg Pool per shard", ha="left", fontsize=7, style="italic")
    ax.text(0.1, 6.0, "Docker Compose network: tokokita_default", fontsize=7, color="#666")
    fig.tight_layout()
    fig.savefig(os.path.join(OUT, "arsitektur.png"))
    plt.close(fig)


if __name__ == "__main__":
    architecture()
    path = os.path.join(ROOT, "bench", "results", "summary.json")
    if os.path.exists(path):
        rows = json.load(open(path))["rows"]
        bar_chart(rows, "reqPerSec", "requests / detik", "Throughput (lebih tinggi lebih baik)", "chart_rps.png")
        bar_chart(rows, "latencyAvg", "milidetik", "Latensi rata-rata (lebih rendah lebih baik)", "chart_lat_avg.png")
        bar_chart(rows, "latencyP99", "milidetik", "Latensi p99 (lebih rendah lebih baik)", "chart_lat_p99.png")
        print("grafik benchmark dibuat di", OUT)
    else:
        print("summary.json belum ada; jalankan ./scripts/bench.sh dulu. Hanya diagram arsitektur yang dibuat.")
