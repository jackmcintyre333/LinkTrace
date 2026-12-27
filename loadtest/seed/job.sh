#!/usr/bin/env bash
# Run seed.py as a one-off Job in the cluster, with the api's own image and
# secrets, then print its log and delete the Job.
#
#   job.sh seed      create the loadtest accounts (password made on first run)
#   job.sh cleanup   delete the accounts and all their data; drop the password
#
# On the prod node (SSM session), kubectl is `sudo k3s kubectl`:
#   sudo KUBECTL="k3s kubectl" bash job.sh seed
# Env: NAMESPACE (default linktrace), ACCOUNTS, CONNECTIONS_PER_ACCOUNT.
set -euo pipefail

action=${1:?usage: job.sh seed|cleanup}
ns=${NAMESPACE:-linktrace}
k() { ${KUBECTL:-kubectl} -n "$ns" "$@"; }
here=$(cd "$(dirname "$0")" && pwd)

if [[ $action == seed ]] && ! k get secret loadtest >/dev/null 2>&1; then
  # The api rejects passwords without an uppercase letter, a lowercase letter,
  # a number and a special character (app/schemas/auth.py): the suffix makes
  # sure all four are there, whatever the random part holds.
  k create secret generic loadtest --from-literal=LOADTEST_PASSWORD="$(head -c 24 /dev/urandom | base64 | tr -d '/+=')-Aa1"
fi

# Same image and config/secrets as the running api, so the script matches the
# live schema and database, whatever the overlay names its Secret.
image=$(k get deploy api -o jsonpath='{.spec.template.spec.containers[0].image}')
env_from=$(k get deploy api -o jsonpath='{.spec.template.spec.containers[0].envFrom}')
security=$(k get deploy api -o jsonpath='{.spec.template.spec.containers[0].securityContext}')
security=${security:-'{}'}
k create configmap loadtest-seed --from-file=seed.py="$here/seed.py" --dry-run=client -o yaml | k apply -f -
k delete job "loadtest-$action" --ignore-not-found

k apply -f - <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: loadtest-$action
  labels: {app.kubernetes.io/name: loadtest-seed}
spec:
  backoffLimit: 0
  activeDeadlineSeconds: 900
  template:
    metadata:
      labels: {app.kubernetes.io/name: loadtest-seed}
    spec:
      restartPolicy: Never
      containers:
        - name: seed
          image: $image
          args: ["python", "/seed/seed.py", "$action"]
          env:
            - {name: RUN_MIGRATIONS, value: "false"}
            - {name: PYTHONPATH, value: /app}
            - {name: ACCOUNTS, value: "${ACCOUNTS:-50}"}
            - {name: CONNECTIONS_PER_ACCOUNT, value: "${CONNECTIONS_PER_ACCOUNT:-25}"}
            - name: LOADTEST_PASSWORD
              valueFrom: {secretKeyRef: {name: loadtest, key: LOADTEST_PASSWORD, optional: true}}
          envFrom: $env_from
          volumeMounts: [{name: seed, mountPath: /seed}]
          securityContext: $security
          resources:
            requests: {cpu: 50m, memory: 128Mi}
            limits: {memory: 256Mi}
      volumes: [{name: seed, configMap: {name: loadtest-seed}}]
EOF

# Wait for success or failure (kubectl wait can only watch one condition);
# give up early if the pod can't even start (missing secret, bad image).
for _ in $(seq 300); do
  status=$(k get job "loadtest-$action" -o jsonpath='{.status.succeeded}{.status.failed}')
  [[ -n $status ]] && break
  stuck=$(k get pods -l job-name="loadtest-$action" \
    -o jsonpath='{.items[*].status.containerStatuses[*].state.waiting.reason}')
  if [[ $stuck =~ (CreateContainerConfigError|ErrImagePull|ImagePullBackOff|InvalidImageName) ]]; then
    k describe pods -l job-name="loadtest-$action" | tail -5
    break
  fi
  sleep 3
done
k logs "job/loadtest-$action"
k delete job "loadtest-$action" --wait=false
k delete configmap loadtest-seed

if [[ $action == cleanup ]]; then
  k delete secret loadtest --ignore-not-found
else
  echo
  echo "k6 password:  ${KUBECTL:-kubectl} -n $ns get secret loadtest -o jsonpath='{.data.LOADTEST_PASSWORD}' | base64 -d"
fi
