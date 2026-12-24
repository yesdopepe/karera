"""The five dimensions this benchmark was frozen with.

The product's own list may grow. This copy must not change, or the cached
model responses and the recorded results would no longer match.
"""

DIMENSIONS = ("work_mode", "task_family", "seniority", "location_market", "company_type")
DOMAINS = {
    "work_mode": ("remote", "hybrid", "on_site"),
    "task_family": ("data_engineering", "applied_ml", "backend", "analytics", "research"),
    "seniority": ("intern", "entry", "mid", "senior"),
    "location_market": ("turkiye", "europe", "global_remote"),
    "company_type": ("startup", "scaleup", "enterprise", "public_research"),
}
