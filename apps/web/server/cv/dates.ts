/** Pattern for a month in front of a year, such as "Jul ", "Eylül " or "09/". */
export const monthBefore = "(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|oca|şub|nis|haz|tem|ağu|eyl|eki|kas|ara)\\p{L}{0,7}\\.?\\s*|\\d{1,2}[./-])?";

/** Words that say a job or a study goes on, in English and Turkish. */
export const presentWord = /present|current|ongoing|today|\bnow\b|h[aâ]len|h[aâ]l[aâ]|g[uü]n[uü]m[uü]z|devam|şu an/iu;
