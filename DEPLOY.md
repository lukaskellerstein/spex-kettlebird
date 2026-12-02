# Deploy Kettlebird to Kubernetes

For the owners. Nothing has been deployed yet: these are the steps for when you do it.

## Before you open the store to the public

- **Payment is fake.** The customer gets a test-mode page with Pay, Fail and Cancel. No money
  is taken, so anyone can "pay" for free.
- **Email is fake.** Nothing is sent. Each confirmation is only saved as a file.
- **Do not open the store to the public until both are replaced** with real ones. This needs
  a developer.
- **The legal pages are drafts** (privacy, terms, withdrawal). Fill in everything in
  [brackets] in `frontend/src/LegalPages.tsx` and have a lawyer check the text.

## What you need

- A Kubernetes cluster from a hosting company, with an **ingress controller** and **storage**
  for volume claims. Ask the company for both, and for how to connect `kubectl`.
- `kubectl` and Docker on your computer.
- A container **registry** that the cluster can read (the hosting company usually has one).
  If it is private, ask them how the cluster signs in to it.
- A host name, such as `shop.your-domain.cz`, pointing to the ingress, and an HTTPS
  certificate for it.

Run every command below in the folder of this repository. First check that `kubectl` points
at the right cluster: `kubectl config current-context`.

The store is **one copy only**, because its database (SQLite) allows one. Never raise
`replicas`. Each update therefore means a short outage.

## Deploy the first time

1. **Edit the three marked places** (`EDIT:`):
   - `k8s/kustomization.yaml`: your registry in `newName`, and the version in `newTag`.
   - `k8s/ingress.yaml`: your host name, twice. Add `ingressClassName` if the company says so.
   - `k8s/tools/data-pod.yaml`: the same image, as `registry/name:version`.
2. **Build the image and push it** (use your registry; `--platform` must match the cluster,
   which is usually `linux/amd64`):

       docker build --platform linux/amd64 -t registry.example.com/kettlebird:1 .
       docker push registry.example.com/kettlebird:1

3. **Set the secrets.** Copy the example, then fill in the two owners' emails and a long code
   (`openssl rand -hex 16`):

       cp k8s/secrets.env.example k8s/secrets.env
       # edit k8s/secrets.env
       kubectl create secret generic kettlebird-secrets --from-env-file=k8s/secrets.env

   `k8s/secrets.env` is never committed and never goes into the image. Keep it private.
   Without both values the store does not start.
4. **Add the certificate** (the company may do this for you, under the name `kettlebird-tls`):

       kubectl create secret tls kettlebird-tls --cert=certificate.pem --key=private-key.pem

5. **Start the store:**

       kubectl apply -k k8s
       kubectl rollout status deployment/kettlebird

6. Open `https://your-host-name/api/health`. It must answer
   `{"app":"ok","database":"ok"}`. Then each owner does the first setup at
   `https://your-host-name/office/setup` with their email, the code and a new password.

## When something is wrong

    kubectl get pods                       # is it Running and Ready (1/1)?
    kubectl logs deployment/kettlebird     # what it says
    kubectl describe pod -l app.kubernetes.io/name=kettlebird

`Missing required settings` in the log means the secret is incomplete. Kubernetes checks
`/api/health` itself: it sends no visitors to a store whose database does not work, and
restarts it if that goes on.

## Update the store

1. **Back up first** (below). A new version may change the database, and an older version
   cannot be relied on to read it.
2. Get the new code, then build and push it under a **new** version number (`:2`, `:3`, …).
3. Put that number in `newTag` in `k8s/kustomization.yaml` and in `k8s/tools/data-pod.yaml`.
4. Apply it. The old copy stops before the new one starts:

       kubectl apply -k k8s
       kubectl rollout status deployment/kettlebird

**Change shipping:** edit `k8s/settings.env`, then `kubectl apply -k k8s`.

**Change an owner or the setup code:** edit `k8s/secrets.env`, then

    kubectl delete secret kettlebird-secrets
    kubectl create secret generic kettlebird-secrets --from-env-file=k8s/secrets.env
    kubectl rollout restart deployment/kettlebird

## Back up the data

The data is the database (orders and owner accounts), the product photos and the saved
emails. Back up regularly. The store is down while you do it, so the database is copied whole.

    kubectl scale deployment/kettlebird --replicas=0
    kubectl wait --for=delete pod -l app.kubernetes.io/name=kettlebird --timeout=120s
    kubectl apply -f k8s/tools/data-pod.yaml
    kubectl wait --for=condition=Ready pod/kettlebird-data --timeout=120s
    kubectl exec kettlebird-data -- sh -c 'cd /data && tar --exclude=lost+found -cf - *' > "backup-$(date +%F-%H%M).tar"
    kubectl delete pod kettlebird-data
    kubectl scale deployment/kettlebird --replicas=1

Check the file: `tar -tf backup-….tar` must list `kettlebird.db` and `photos/`. It holds
customers' names and addresses: move it somewhere safe, not only on this computer.

## Restore a backup

This **replaces** the current data. Check the file with `tar -tf` first, and use its name:

    kubectl scale deployment/kettlebird --replicas=0
    kubectl wait --for=delete pod -l app.kubernetes.io/name=kettlebird --timeout=120s
    kubectl apply -f k8s/tools/data-pod.yaml
    kubectl wait --for=condition=Ready pod/kettlebird-data --timeout=120s
    kubectl exec kettlebird-data -- find /data -mindepth 1 -maxdepth 1 ! -name lost+found -exec rm -rf {} +
    kubectl exec -i kettlebird-data -- tar -C /data -xf - < backup-2026-12-02-1830.tar
    kubectl delete pod kettlebird-data
    kubectl scale deployment/kettlebird --replicas=1

If a step fails, do not start the store again until the restore has succeeded.

## Daily work

The back office works as in the [README](README.md). Commands for the server are:

    # an owner forgot their password
    kubectl exec -it deployment/kettlebird -- /app/venv/bin/python -m kettlebird.reset_password first.owner@example.com
    # read the saved confirmation emails
    kubectl exec deployment/kettlebird -- tar -C /data -cf - mail > mail-copy.tar

## Do not

- **Do not run `kubectl delete -k k8s`** unless you want to lose all data: it also deletes
  the storage. To only stop the store: `kubectl scale deployment/kettlebird --replicas=0`.
