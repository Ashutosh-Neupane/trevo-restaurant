# Trevo Restaurant: the manual

This is the one manual for Trevo. It explains what Trevo is, how to run a restaurant with it, how the money and the
kitchen work, how it is built inside, and how to keep the server healthy. It is written in plain words. When a word
is new, it is explained the first time, and again in the glossary (chapter 12).

Version this manual describes: **Trevo 3.0.0-beta.1** on **Frappe 16 and ERPNext 16**.

## How to read it

| You are... | Read these chapters |
|---|---|
| The owner, and you want to understand everything | Chapter 0 first, then all of them, in order. Chapters 1 to 7 are about the restaurant. Chapters 9 to 11 are about the machine. |
| A manager who sets things up | 1, 2, 3, 8, then 5 and 6 |
| A waiter, cashier or kitchen cook | 4 (your part only). The pictures are in `docs/training/Trevo-Training.pdf` |
| The person who looks after the server | 9, 10, 11, 12 |

## The chapters

0. [Start here: a guided tour](00-start-here.md): the whole system in plain words, one day step by step, the money rules, what is proven and what is not.
1. [The big picture](01-big-picture.md): what Trevo is made of, the three screens, how one order travels, how one day goes.
2. [People and roles](02-people-and-roles.md): the four roles, who can do what, branches, tills, PINs.
3. [Setting up](03-setting-up.md): everything to do once, in the right order, and what each step really does.
4. [Daily work](04-daily-work.md): opening the day, waiter, kitchen, cashier, manager, tables, cancel, refund, no internet.
5. [Money](05-money.md): VAT, payment first, bills, sessions, closing, offers, points, pay later, Fonepay, tax office.
5a. [The tax office app](05a-tax-office-compliance.md): what `trevo_compliance` does, how a bill reaches it, what is left before it can go live.
6. [Kitchen, stock and profit](06-kitchen-stock-profit.md): kitchen tickets, kitchen steps, recipes, stock, profit.
7. [Guests ordering on their phone](07-guest-ordering.md): the public menu, table QR ordering and its protections, tablets.
8. [Every Settings page and report](08-settings-and-reports.md): one entry for each page, what it changes.
9. [Under the hood](09-under-the-hood.md): the code, the data, the events, the security rules.
10. [Running the server](10-running-the-server.md): the containers, backup, restart, update, https, real restaurant setup.
11. [Testing and quality](11-testing-and-quality.md): how we prove it works, and how to run the proofs.
12. [Problems, questions and words](12-problems-and-glossary.md): what to do when something is wrong, and what the words mean.
13. [What is not built yet](13-not-built-yet.md): honest list of what is missing or waiting for someone else.
14. [A cafe, day by day](14-cafe-flow.md): the everyday cafe flow, dishes with no kitchen, clearing a table, Recall, Close day, cafe stock and accounting (cakes bought, coffee made), one PAN or one per cafe, Nepali phone numbers, kitchen on/off.

## Other documents that stay

| File | What it is |
|---|---|
| `README.md` (top of the repo) | A short tutorial of one restaurant day, and the list of what exists |
| `INSTALLATION.md` | The commands to install Trevo on a bench |
| `docs/GO_LIVE_CHECKLIST.md` | The real-world checks that tests cannot do (printer, phone, bank). Also a PDF. |
| `docs/TREVO_PHASE2_PLAN.md` | What we are working on now, and what waits |
| `docs/QA_PROCESS.md` | How to test safely on a throwaway copy |
| `docs/CODE_REVIEW.md` | Bugs found and fixed in review, and the rules behind the code |
| `docs/TREVO_FONEPAY_TESTING.md` | How to test Fonepay with the bank |
| `docs/TREVO_DESIGN_SYSTEM.md` | Colours, sizes and components for the screens |
| `docs/training/` | The staff training PDF with pictures, and the tools that rebuild it |
| `AGENTS.MD` | A map of the code for programmers and AI assistants |
| `e2e/README.md` | What the 80 browser tests check |

## One rule to remember

**Never test on the real site.** Make a throwaway copy, test there, delete the copy (chapter 11).
Before any restart or update of the real site, make a backup first (chapter 10).
