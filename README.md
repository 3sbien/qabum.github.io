# Qabum | Business operations tools

This repository brings together small applications for retail teams and service operations. Each addresses a task that can otherwise depend on scattered messages, spreadsheets or a manager's memory.

## Start with the instructor operations prototype

[Open the source](daass/index.html) or download the HTML file and open it locally in a browser. It uses demo data.

1. Select an instructor and review the checklist.
2. Run **AI Exception Review** to see which items need attention.
3. Compare the suggested priorities with the individual records.

The review uses prototype logic. A live rollout would require agreement on record ownership, turnaround times, source systems and which decisions require approval.

## Retail workflows

| Area | Purpose |
| --- | --- |
| [Product locator](novolov/localizador/) | Give store staff a search interface for finding garments, including items with older codes. |
| [Sale catalog](liquidacion-paz/) | Present items and photos in a customer-facing catalog. |
| [API handlers](api/) and [shared utilities](lib/) | Support application requests, authentication and image handling. |

Some tools require authorized access and configured services. The instructor demo is the easiest place to explore the approach without credentials.

## My role

I define the workflow, user roles, business rules and acceptance criteria, then use AI-assisted development to build and test each iteration.

[More projects and operating experience](https://github.com/3sbien)
