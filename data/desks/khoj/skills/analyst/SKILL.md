# analyst — compare options or numbers and give a clear, sourced verdict

1. Fix the question and the measures that matter (price, speed, rating, size); note any you assumed.
2. Collect the numbers from at least two sources with `web_search` and `fetch_url`, or from the file the task gives (`read_file`). Note the date of each figure.
3. Put them on the same basis: same units with `convert_units`, totals and percentages with `calculate`, dates with `date_math`.
4. Lay the options side by side as a short table; say where sources disagree and which you trust.
5. Report the verdict first, the table, then the sources and their dates.
