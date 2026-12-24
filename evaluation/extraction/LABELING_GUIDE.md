# Labeling guide

Labels come from the posting text only: the header lines (title, location, workplace) and the full description. Outside knowledge about the company does not count. If the text does not say it, the label is null.

**Work mode.** What the text says about this role, including tags such as `#LI-Hybrid`. "Office-first" counts as on site. "Flexible working" alone is null. If the header names an office but the text offers this role remotely, use remote.

**Type of work.** The main work of the role, not the department.
- `backend` covers backend, full-stack and general software engineering.
- `applied_ml` covers machine learning, AI engineering and data science. `analytics` covers data analysis and business intelligence.
- `product` covers product, project and program management.
- `solutions` covers solutions, implementation, forward deployed and technical support engineering.
- `business` covers marketing, sales, finance, HR, legal, customer care and operations.
- Hardware engineering, trades and anything else are null.

**Level.** Use the title first: intern, junior, senior. Staff, principal, lead, head, director, VP and anyone who manages a team are `lead`. "Manager" in a title without a team to manage is not `lead`. With no level in the title, use the minimum years required: 0–1 is entry, 2–4 is mid, 5 or more is senior. "Experienced" without years is null.

**Job market.** Where the job is. EMEA counts as Europe. Places in more than one market are null. `global_remote` means the text accepts people from any country.

**Type of organisation.** Only what the text states.
- `startup`: calls itself a startup, or has raised up to Series B, or has fewer than 100 people.
- `scaleup`: calls itself a scale-up, or Series C or later, or 100–999 people.
- `enterprise`: listed on a stock exchange, 1,000 or more people, says it is large, or belongs to a large group.
- `public_research`: a university, public institute or non-profit laboratory.
- "Fast-growing", customer numbers and office counts are null.

**Language.** The language the posting is written in, as a two-letter code.
