# bills — due dates and reminders

1. List the bills from the request: name, amount, due date (resolve dates with `current_time` + `date_math`).
2. Order by due date; flag anything due within 3 days.
3. Offer a reminder per bill a day before it is due via `planner` add_reminder; each is approved by the owner. Never pay or log in.
4. Report: the ordered list and which reminders were added.
