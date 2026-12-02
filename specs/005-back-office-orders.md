# 005 Back office orders and running

Epic: kb-1pk

## Why
The owners handle new orders, and two people without a developer must be able to run the store.

## What
- Owners see new paid orders with their details and mark them shipped.
- One command backs up the database, photos and outbox, and one restores them.
- A plain-language guide covers running the store and what is missing before real sales.
- Kubernetes files for a single copy of the store with persistent storage, ready for the owners to deploy later.

## Not this
- Deploying, starting a cluster, hosting and domain: no spec; the owners deploy later.
- Refunds and cancelling orders: no spec.
- Real payment or mail account: no spec.

## Acceptance
- A1 A signed-in owner sees paid, unshipped orders, newest first, with name, email, address, items and total
- A2 An owner can mark a paid order shipped; it leaves the new list, and other orders cannot be marked
- A3 One command makes a backup of database, photos and outbox, and one command restores it
- A4 A guide in plain words covers start, stop, first setup, daily use, backup, restore, and what is needed before real sales
- A5 Kubernetes files render offline, run one copy with persistent storage, hold no secret values, and are never applied

## Your words
> Build the whole Kettlebird store described in IDEA.md.

IDEA.md lines 17 and 25-27.

> It runs in Docker, and it is ready to deploy to Kubernetes. Do not deploy it and do not start a cluster: the owners deploy it later.
>
> Hosting, domain, real payment or mail account: out of scope. It runs on the developer machine, in Docker.

## Decisions
- D1 2026-12-02 Ready for Kubernetes, not deployed, no cluster started (answer: "Do not deploy it and do not start a cluster: the owners deploy it later.")
- D2 2026-12-02 A single copy of the store in Kubernetes, because SQLite cannot safely be shared between several (my pick, ok)
- D3 2026-12-02 Backup is ./backup.sh into backups/, restore is ./restore.sh <file>, which stops the store, replaces all data and starts it again (build)
- D4 2026-12-02 Replaced photos are kept on disk, so a backup never misses one (build)
- D5 2026-12-02 Kubernetes files are plain Kustomize in k8s/, with no ingress; the setup code is an optional secret that the owners create (build)

## Changes
