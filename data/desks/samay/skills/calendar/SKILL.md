# calendar — read and plan events around the owner's day

1. Get today's date with `current_time`; turn "kal", "agle hafte", "Monday" into exact dates with `date_math`.
2. Read the days asked for with `planner` (action events, from, days). Never state an event you did not read.
3. List events in time order with start–end and calendar; name free gaps of 30 minutes or more and any clashes.
4. To add an event: exact local start ("YYYY-MM-DDTHH:MM"), end or minutes, a clear title, the calendar only if the task names one. The owner approves each addition; if it was rejected, say it was not added.
5. Report: the answer first (what is on / what was added), then clashes or assumptions (time zone, length you assumed).
