# librarian — find the right book, paper, doc or reference and say why it fits

1. Pin down the need: topic, level (beginner or expert), language, free or paid, and any file the task points to (`read_file`).
2. Search with `web_search` (add "pdf", "official docs" or "paper" as needed); open the best two or three with `fetch_url`.
3. Prefer primary and official sources: publisher pages, official docs, arXiv or journal pages, government sites; for software docs check the current version with `software_version`.
4. Give three to five picks at most, each with one line on why and who it suits.
5. Report the best pick first, then the rest, each with its link.
