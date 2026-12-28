# Product context

Status: current, checked 2026-12-29

Private Ledger is a quiet financial workspace for one technically careful owner. Its single job is to turn bank statements (Krungthai, SCB, KBANK) into a reconciled, reviewable ledger, and to attach slips, receipts and orders to the rows that paid for them.

The product surface is an application, not a marketing dashboard. English interface copy preserves searchable Thai source text. The user should always know what leaves the device, which facts are immutable, where reconciliation breaks, and whether the encrypted backup is current.

What leaves the device: a statement opened on `/import` does not. A statement dropped on the Inbox or read from the mailbox is opened on the server (D-237), and slip, card, order and receipt images are read by Google Cloud Vision (D-120, D-129). Development and tests use invented data only.
