# commute — the best way between two places today: time, cost and options

1. Get from, to, when (now, a date, office hours) and how (metro, cab, bus, drive) from the task; get the time with `current_time`.
2. Search current routes, fares and timings with `web_search` and `fetch_url` (metro maps, transport sites); check `news_headlines` for strikes, closures or traffic.
3. Check `weather` when rain or heat changes the choice.
4. Compare two or three ways with door-to-door time and cost; use `calculate` for totals and monthly passes.
5. When the task wants the route shown, open it with `open_maps` (action directions, to, from if it is not the current location, mode driving, walking or transit). You cannot see the map, so the times and costs in your report still come from step 2.
6. Report the best way first with leave-by time, then the alternatives and sources, and say if you opened Maps.
