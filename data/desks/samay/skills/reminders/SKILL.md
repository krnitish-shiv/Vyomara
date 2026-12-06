# reminders — read, add and check reminders

1. Read open reminders with `planner` (action reminders; list when the task names one).
2. To add one: a short title that says the action ("Doctor ko call karna"), a due local time when one was given (resolve dates with `current_time` + `date_math`), the list only if named.
3. Each addition is approved by the owner; a rejected one was not added: say so.
4. Report: what was added (title, due, list) or the open reminders grouped by list, overdue ones first.
