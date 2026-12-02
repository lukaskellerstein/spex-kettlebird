# 007 Ready for Kubernetes

Epic: kb-coe

## Why
The owners will deploy the store later, and two people without a developer must be able to run it.

## What
- Kubernetes files, settings and a guide are ready. Nothing is deployed and no cluster is started.

## Not this
- Deploying and starting a cluster: the owners do it later.
- More than one copy of the app: SQLite allows one.
- A real payment provider and real mail: see 003.

## Acceptance
- A1 Kustomize files describe the app, its service, ingress and persistent storage, and render and validate without a cluster.
- A2 The app runs as exactly one copy, and an update stops the old one before starting the new one.
- A3 Settings and secrets come from outside the image; the repo holds only example values, and the app refuses to start without the required secrets.
- A4 A health check reports whether the app and its database work, and Kubernetes uses it.
- A5 A guide explains how to deploy, update, back up and restore, and warns that payment and email are fake.

## Your words
> IDEA.md, lines 23-27.
>
> "It runs in Docker, and it is ready to deploy to Kubernetes. Do not deploy it and do not start a cluster: the owners deploy it later."

## Decisions
- D1 2026-12-02 Ready to deploy to Kubernetes; not deployed, no cluster started (answer 1)
- D2 2026-12-02 Plain manifests with Kustomize (my pick, ok)
- D3 2026-12-02 One copy of the app because of SQLite; updates mean a short outage (my pick, ok)
- D4 2026-12-02 Required secrets are `KETTLEBIRD_OWNER_EMAILS` and `KETTLEBIRD_SETUP_CODE`, everywhere the app starts, also in Docker on one computer (build)
- D5 2026-12-02 `GET /api/health` answers 200, or 503 when the database is missing, damaged, not writable or locked for 2 seconds (build)
- D6 2026-12-02 The files are in `k8s/`; the owners make the Secret `kettlebird-secrets` from a file that is not committed, and set the image name and host name. The ingress expects HTTPS with a certificate in `kettlebird-tls`; storage is 5 GiB (build)
- D7 2026-12-02 Backup and restore stop the app and use a helper pod on the same storage; a backup is one .tar file (build)

## Changes
